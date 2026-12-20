"""Tests for the conflict-voice MQTT bridge (pure mapping + API flow).

No broker, no paho, no network: a recording publisher captures what would be
published and the bridge's inbound handler is driven directly.
"""

import json
import os
import unittest

os.environ.update(LOCAL_DB=':memory:', DEV_CODES='1', ENVIRONMENT='test', JWT_SECRET='test')
for _k in ('DATABASE_URL', 'SMTP_HOST', 'DEEPSEEK_API_KEY', 'ZHIPU_API_KEY'):
    os.environ.pop(_k, None)

from starlette.testclient import TestClient

from app import doll_bridge
from app.accounts import identity, uid
from app.db import db, one, run
from app.doll_bridge import (
    DollMqttBridge,
    DollMqttSettings,
    NullPublisher,
    bridge_settings_from_env,
    build_bridge,
    cmd_payload,
    conflict_topic,
    parse_conflict_topic,
    resolve_slot,
    validate_event_payload,
    validate_state_payload,
)
from app.main import app, guest_events, handle_device_event, handle_device_state, user_events

base = '/api/v1/'


class RecordingPublisher:
    def __init__(self):
        self.published = []

    def publish(self, topic, payload, *, qos=1, retain=False):
        self.published.append((topic, payload, qos, retain))


class ExplodingPublisher:
    def publish(self, topic, payload, *, qos=1, retain=False):
        raise RuntimeError('broker down')


def valid_event(pair, slot='A', event_id=None):
    return {
        'eventId': event_id or f'cv-{pair}-{slot}-1700000000000-1',
        'pairId': pair,
        'slot': slot,
        'timestamp': 1700000000000,
        'stage': 'detected',
        'confidence': 0.72,
        'durationMs': 3200,
    }


class BridgeMappingTests(unittest.TestCase):
    def test_resolve_slot_accepts_common_labels(self):
        self.assertEqual(resolve_slot('A'), 'A')
        self.assertEqual(resolve_slot('b'), 'B')
        self.assertEqual(resolve_slot('doll-a'), 'A')
        self.assertEqual(resolve_slot('conflict-node-b'), 'B')
        self.assertEqual(resolve_slot('玩偶B'), 'B')
        self.assertEqual(resolve_slot('  A  '), 'A')

    def test_resolve_slot_rejects_missing_or_unknown(self):
        for value in (None, '', 'living room', 'C', 'conflict-node-c'):
            self.assertIsNone(resolve_slot(value))

    def test_topic_layout_matches_firmware(self):
        self.assertEqual(conflict_topic('pair-abc', 'A', 'event'),
                         'pet/pair-abc/A/conflict/event')
        self.assertEqual(conflict_topic('pair-abc', 'B', 'cmd'),
                         'pet/pair-abc/B/conflict/cmd')
        self.assertEqual(conflict_topic('pair-abc', 'A', 'state'),
                         'pet/pair-abc/A/conflict/state')
        with self.assertRaises(ValueError):
            conflict_topic('pair-abc', 'A', 'bogus')

    def test_parse_conflict_topic(self):
        self.assertEqual(parse_conflict_topic('pet/pair-abc/B/conflict/state'),
                         ('pair-abc', 'B', 'state'))
        for bad in ('pet/pair-abc/B/presence', 'pet/pair-abc/C/conflict/event',
                    'pet/pair-abc/B/conflict/bogus', 'doll/pair-abc/B/conflict/event'):
            self.assertIsNone(parse_conflict_topic(bad))

    def test_cmd_payload_matches_firmware_parser(self):
        self.assertEqual(json.loads(cmd_payload('breathing', True)),
                         {'cmd': 'breathing', 'active': True})
        self.assertEqual(json.loads(cmd_payload('recording', False)),
                         {'cmd': 'recording', 'active': False})
        with self.assertRaises(ValueError):
            cmd_payload('dnd', True)
        with self.assertRaises(ValueError):
            cmd_payload('breathing', 1)

    def test_event_validation_accepts_metadata_only(self):
        event = valid_event('pair-abc')
        self.assertEqual(validate_event_payload(event), event)

    def test_event_validation_rejects_audio_and_bad_fields(self):
        event = valid_event('pair-abc')
        for extra in ('audio', 'pcm', 'transcript', 'media'):
            with self.assertRaises(ValueError):
                validate_event_payload({**event, extra: 'x'})
        with self.assertRaises(ValueError):
            validate_event_payload({k: v for k, v in event.items() if k != 'eventId'})
        with self.assertRaises(ValueError):
            validate_event_payload({**event, 'confidence': 1.5})
        with self.assertRaises(ValueError):
            validate_event_payload({**event, 'stage': 'resolved'})
        with self.assertRaises(ValueError):
            validate_event_payload({**event, 'slot': 'C'})
        with self.assertRaises(ValueError):
            validate_event_payload({**event, 'timestamp': True})

    def test_state_validation(self):
        self.assertEqual(validate_state_payload({'status': 'online', 'breathing': True}),
                         {'status': 'online', 'breathing': True})
        with self.assertRaises(ValueError):
            validate_state_payload({'status': 'offline', 'breathing': True})
        with self.assertRaises(ValueError):
            validate_state_payload({'status': 'online', 'breathing': 1})
        with self.assertRaises(ValueError):
            validate_state_payload({'status': 'online', 'breathing': False, 'extra': 1})

    def test_disabled_bridge_publishes_nothing(self):
        publisher = RecordingPublisher()
        bridge = DollMqttBridge(DollMqttSettings(enabled=False, host='broker.local'), publisher)
        self.assertEqual(bridge.publish_breathing('pair-abc', ['A', 'B'], True), [])
        self.assertEqual(bridge.publish_recording('pair-abc', 'A', True), [])
        self.assertEqual(publisher.published, [])

    def test_enabled_bridge_publishes_breathing_to_all_slots(self):
        publisher = RecordingPublisher()
        bridge = DollMqttBridge(DollMqttSettings(enabled=True, host='broker.local'), publisher)
        topics = bridge.publish_breathing('pair-abc', ['A', 'B'], True)
        self.assertEqual(sorted(topics), [
            'pet/pair-abc/A/conflict/cmd',
            'pet/pair-abc/B/conflict/cmd',
        ])
        self.assertEqual(len(publisher.published), 2)
        for topic, payload, qos, retain in publisher.published:
            self.assertEqual(json.loads(payload), {'cmd': 'breathing', 'active': True})
            self.assertEqual((qos, retain), (1, False))

    def test_recording_targets_only_given_slot(self):
        publisher = RecordingPublisher()
        bridge = DollMqttBridge(DollMqttSettings(enabled=True, host='broker.local'), publisher)
        topics = bridge.publish_recording('pair-abc', 'B', False)
        self.assertEqual(topics, ['pet/pair-abc/B/conflict/cmd'])
        self.assertEqual(json.loads(publisher.published[0][1]),
                         {'cmd': 'recording', 'active': False})

    def test_publish_failure_is_swallowed(self):
        bridge = DollMqttBridge(DollMqttSettings(enabled=True, host='broker.local'),
                                ExplodingPublisher())
        self.assertEqual(bridge.publish_breathing('pair-abc', ['A'], True), [])

    def test_enabled_bridge_with_null_publisher_is_degraded_not_published(self):
        bridge = DollMqttBridge(DollMqttSettings(enabled=True, host='broker.local'),
                                NullPublisher())
        self.assertEqual(bridge.publish_breathing('pair-abc', ['A'], True), [])
        self.assertTrue(bridge.degraded)
        fields = bridge.degraded_fields()
        self.assertTrue(fields['degraded'])
        self.assertTrue(fields['reason'])

    def test_publish_nonzero_rc_is_not_reported_published(self):
        class RcPublisher:
            def publish(self, topic, payload, *, qos=1, retain=False):
                return type('Info', (), {'rc': 4})()
        bridge = DollMqttBridge(DollMqttSettings(enabled=True, host='broker.local'),
                                RcPublisher())
        self.assertEqual(bridge.publish_recording('pair-abc', 'A', True), [])
        self.assertTrue(bridge.degraded)

    def test_disconnected_publisher_is_not_reported_published(self):
        class OfflinePublisher(RecordingPublisher):
            def is_connected(self):
                return False
        publisher = OfflinePublisher()
        bridge = DollMqttBridge(DollMqttSettings(enabled=True, host='broker.local'),
                                publisher)
        self.assertEqual(bridge.publish_breathing('pair-abc', ['A'], True), [])
        self.assertEqual(publisher.published, [])
        self.assertTrue(bridge.degraded)

    def test_build_bridge_init_failure_is_degraded(self):
        original = doll_bridge.create_paho_publisher
        def boom(settings, bridge):
            raise ImportError('No module named paho')
        doll_bridge.create_paho_publisher = boom
        try:
            bridge = build_bridge(DollMqttSettings(enabled=True, host='broker.local'))
        finally:
            doll_bridge.create_paho_publisher = original
        self.assertTrue(bridge.enabled)
        self.assertTrue(bridge.degraded)
        self.assertEqual(bridge.publish_breathing('pair-abc', ['A'], True), [])

    def test_settings_from_env_bad_numbers_fall_back(self):
        settings = bridge_settings_from_env({
            'TIMEMATE_DOLL_MQTT_ENABLED': '1',
            'TIMEMATE_DOLL_MQTT_HOST': 'broker.local',
            'TIMEMATE_DOLL_MQTT_PORT': 'not-a-port',
            'TIMEMATE_DOLL_MQTT_KEEPALIVE': 'soon',
        })
        self.assertEqual(settings.port, 1883)
        self.assertEqual(settings.keepalive, 60)
        out_of_range = bridge_settings_from_env({
            'TIMEMATE_DOLL_MQTT_PORT': '99999',
            'TIMEMATE_DOLL_MQTT_KEEPALIVE': '-5',
        })
        self.assertEqual(out_of_range.port, 1883)
        self.assertEqual(out_of_range.keepalive, 60)

    def test_handle_message_dispatches_and_rejects_malformed(self):
        events, states = [], []
        bridge = DollMqttBridge(
            DollMqttSettings(enabled=True, host='broker.local'),
            NullPublisher(),
            on_event=lambda pair, slot, event: events.append((pair, slot, event)),
            on_state=lambda pair, slot, state: states.append((pair, slot, state)),
        )
        event = valid_event('pair-abc')
        self.assertTrue(bridge.handle_message(
            'pet/pair-abc/A/conflict/event', json.dumps(event)))
        self.assertEqual(len(events), 1)
        self.assertEqual(events[0][:2], ('pair-abc', 'A'))
        self.assertTrue(bridge.handle_message(
            'pet/pair-abc/A/conflict/state',
            json.dumps({'status': 'online', 'breathing': True})))
        self.assertEqual(len(states), 1)
        # identifiers must agree with the topic
        self.assertFalse(bridge.handle_message(
            'pet/pair-abc/A/conflict/event', json.dumps(valid_event('pair-abc', slot='B'))))
        # audio field rejected
        self.assertFalse(bridge.handle_message(
            'pet/pair-abc/A/conflict/event', json.dumps({**event, 'audio': 'pcm'})))
        # unknown topic ignored
        self.assertFalse(bridge.handle_message('pet/pair-abc/A/presence', '{}'))
        self.assertEqual(len(events), 1)

    def test_settings_from_env(self):
        settings = bridge_settings_from_env({
            'TIMEMATE_DOLL_MQTT_ENABLED': '1',
            'TIMEMATE_DOLL_MQTT_HOST': 'broker.local',
            'TIMEMATE_DOLL_MQTT_PORT': '8883',
            'TIMEMATE_DOLL_MQTT_TLS': 'true',
            'TIMEMATE_DOLL_MQTT_USERNAME': 'u',
            'TIMEMATE_DOLL_MQTT_PASSWORD': 'p',
        })
        self.assertTrue(settings.enabled)
        self.assertEqual(settings.host, 'broker.local')
        self.assertEqual(settings.port, 8883)
        self.assertTrue(settings.tls_enabled)
        self.assertEqual((settings.username, settings.password), ('u', 'p'))
        disabled = build_bridge(DollMqttSettings())
        self.assertFalse(disabled.enabled)


class DollBridgeFlow(unittest.TestCase):
    def setUp(self):
        run('delete from limits')
        run('delete from device_tentative_alerts')
        run('delete from doll_bindings')
        db.commit()
        user_events.clear()
        self.client = TestClient(app)
        self.a, self.b = self.signup(), self.signup()
        self.c = self.post('couples/join', self.b,
                           self.post('couples/invite', self.a))['couple_id']
        self.a_id = identity({'authorization': 'Bearer ' + self.a})
        self.b_id = identity({'authorization': 'Bearer ' + self.b})
        self.publisher = RecordingPublisher()
        self.bridge = DollMqttBridge(
            DollMqttSettings(enabled=True, host='broker.local'),
            self.publisher,
            on_event=handle_device_event,
            on_state=handle_device_state,
        )
        doll_bridge.set_default_bridge(self.bridge)

    def tearDown(self):
        doll_bridge.set_default_bridge(None)

    def post(self, path, user='', data=None, status=200, key=None):
        r = self.client.post(base + path, json=data or {},
                             headers={'Authorization': 'Bearer ' + user,
                                      'Idempotency-Key': key or uid()})
        self.assertEqual(r.status_code, status, r.text)
        return r.json()

    def get(self, path, user, status=200):
        r = self.client.get(base + path, headers={'Authorization': 'Bearer ' + user})
        self.assertEqual(r.status_code, status, r.text)
        return r.json()

    def signup(self):
        email = uid() + '@demo.com'
        code = self.post('auth/register', data=dict(email=email, password='testonly1'))['dev_code']
        return self.post('auth/verify', data=dict(email=email, code=code))['access_token']

    def bind(self, user, slot, device_id=None):
        return self.post('doll/bind', user,
                         dict(device_id=device_id or f'conflict-node-{slot.lower()}',
                              device_label=slot))['binding']

    def test_bind_requires_resolvable_slot(self):
        self.post('doll/bind', self.a, dict(device_id='node-1', device_label='living room'), 400)
        self.post('doll/bind', self.a, dict(device_id='bad id!', device_label='A'), 400)
        binding = self.bind(self.a, 'A')
        self.assertEqual((binding['slot'], binding['online'], binding['breathing']), ('A', 0, 0))
        self.assertEqual(self.get('doll/device', self.a)['binding']['device_id'],
                         'conflict-node-a')
        self.assertIsNone(self.get('doll/device', self.b)['binding'])

    def test_rebinding_replaces_previous_slot_holder(self):
        self.bind(self.a, 'A')
        self.bind(self.b, 'A')
        self.assertIsNone(self.get('doll/device', self.a)['binding'])
        self.assertEqual(self.get('doll/device', self.b)['binding']['slot'], 'A')

    def test_breathing_publishes_to_both_slots(self):
        self.bind(self.a, 'A')
        self.bind(self.b, 'B')
        res = self.post('doll/breathing', self.a, dict(active=True))
        self.assertEqual(sorted(res['published']), [
            f'pet/{self.c}/A/conflict/cmd',
            f'pet/{self.c}/B/conflict/cmd',
        ])
        for _, payload, qos, retain in self.publisher.published:
            self.assertEqual(json.loads(payload), {'cmd': 'breathing', 'active': True})
            self.assertEqual((qos, retain), (1, False))
        self.post('doll/breathing', self.a, dict(active='true'), 400)

    def test_recording_targets_only_own_slot(self):
        self.bind(self.a, 'A')
        self.bind(self.b, 'B')
        res = self.post('doll/recording', self.a, dict(active=True))
        self.assertEqual(res['published'], [f'pet/{self.c}/A/conflict/cmd'])
        self.assertEqual(json.loads(self.publisher.published[0][1]),
                         {'cmd': 'recording', 'active': True})
        self.post('doll/recording', self.a, dict(active=False))
        self.assertEqual(json.loads(self.publisher.published[1][1]),
                         {'cmd': 'recording', 'active': False})

    def test_recording_requires_binding(self):
        self.post('doll/recording', self.a, dict(active=True), 409)

    def test_inbound_event_is_owner_only_and_deduped(self):
        self.bind(self.a, 'A')
        self.bind(self.b, 'B')
        event = valid_event(self.c, slot='A')
        topic = f'pet/{self.c}/A/conflict/event'
        self.assertTrue(self.bridge.handle_message(topic, json.dumps(event)))
        alerts = self.get('doll/conflict-alerts', self.a)
        self.assertEqual(len(alerts), 1)
        self.assertEqual(alerts[0]['event_id'], event['eventId'])
        self.assertEqual(alerts[0]['duration_ms'], 3200)
        # partner never sees the owner's acoustic alert
        self.assertEqual(self.get('doll/conflict-alerts', self.b), [])
        self.assertNotIn(self.b_id, user_events)
        self.assertEqual([e['type'] for e in user_events[self.a_id]], ['device.tentative_alert'])
        # duplicate eventId is ignored
        self.assertTrue(self.bridge.handle_message(topic, json.dumps(event)))
        self.assertEqual(len(self.get('doll/conflict-alerts', self.a)), 1)
        # payload carrying audio is rejected and not stored
        self.assertFalse(self.bridge.handle_message(topic, json.dumps({**event, 'audio': 'x'})))
        self.assertEqual(len(self.get('doll/conflict-alerts', self.a)), 1)

    def test_alert_dismiss_is_owner_only(self):
        self.bind(self.a, 'A')
        event = valid_event(self.c, slot='A')
        self.bridge.handle_message(f'pet/{self.c}/A/conflict/event', json.dumps(event))
        alert_id = self.get('doll/conflict-alerts', self.a)[0]['id']
        self.post(f'doll/conflict-alerts/{alert_id}/dismiss', self.b, status=404)
        self.post(f'doll/conflict-alerts/{alert_id}/dismiss', self.a)
        self.assertEqual(self.get('doll/conflict-alerts', self.a), [])

    def test_unbound_device_event_is_dropped(self):
        self.bind(self.a, 'A')
        event = valid_event(self.c, slot='B')
        self.bridge.handle_message(f'pet/{self.c}/B/conflict/event', json.dumps(event))
        self.assertEqual(self.get('doll/conflict-alerts', self.a), [])
        self.assertEqual(self.get('doll/conflict-alerts', self.b), [])

    def test_state_updates_binding_and_emits_owner_event(self):
        self.bind(self.a, 'A')
        self.bridge.handle_message(
            f'pet/{self.c}/A/conflict/state',
            json.dumps({'status': 'online', 'breathing': True}))
        binding = one('select * from doll_bindings where user_id=?', self.a_id)
        self.assertEqual((binding['online'], binding['breathing']), (1, 1))
        self.assertIsNotNone(binding['last_seen_at'])
        self.assertEqual([e['type'] for e in user_events[self.a_id]], ['device.state'])
        self.assertEqual(user_events[self.a_id][-1]['data']['breathing'], True)
        # offline with breathing true is invalid and leaves state untouched
        self.assertFalse(self.bridge.handle_message(
            f'pet/{self.c}/A/conflict/state',
            json.dumps({'status': 'offline', 'breathing': True})))
        self.assertEqual(one('select online from doll_bindings where user_id=?', self.a_id)['online'], 1)
        self.bridge.handle_message(
            f'pet/{self.c}/A/conflict/state',
            json.dumps({'status': 'offline', 'breathing': False}))
        binding = one('select * from doll_bindings where user_id=?', self.a_id)
        self.assertEqual((binding['online'], binding['breathing']), (0, 0))

    def test_user_live_channel_delivers_owner_events_only(self):
        self.bind(self.a, 'A')
        event = valid_event(self.c, slot='A')
        self.bridge.handle_message(f'pet/{self.c}/A/conflict/event', json.dumps(event))
        with self.client.websocket_connect(
                base + 'users/live/' + self.a_id + '?since_seq=0',
                headers={'Authorization': 'Bearer ' + self.a}) as ws:
            item = ws.receive_json()
            self.assertEqual(item['type'], 'device.tentative_alert')
            self.assertEqual(item['data']['event_id'], event['eventId'])
        with self.assertRaises(Exception):
            with self.client.websocket_connect(
                    base + 'users/live/' + self.a_id,
                    headers={'Authorization': 'Bearer ' + self.b}) as ws:
                ws.receive_json()

    def test_guest_debug_is_disabled_by_default(self):
        self.bind(self.a, 'A')
        self.get('doll/guest/device', '', status=404)

    def test_guest_debug_controls_and_observes_bound_node_without_login(self):
        os.environ['DOLL_GUEST_DEBUG'] = '1'
        guest_events.clear()
        try:
            self.bind(self.a, 'A')
            binding = self.get('doll/guest/device', '')['binding']
            self.assertEqual((binding['slot'], binding['device_id']), ('A', 'conflict-node-a'))

            res = self.client.post(base + 'doll/guest/breathing', json={'active': True})
            self.assertEqual(res.status_code, 200, res.text)
            self.assertEqual(res.json()['published'], [f'pet/{self.c}/A/conflict/cmd'])
            self.assertEqual(json.loads(self.publisher.published[-1][1]),
                             {'cmd': 'breathing', 'active': True})

            res = self.client.post(base + 'doll/guest/recording', json={'active': True})
            self.assertEqual(res.status_code, 200, res.text)
            self.assertEqual(json.loads(self.publisher.published[-1][1]),
                             {'cmd': 'recording', 'active': True})

            self.bridge.handle_message(
                f'pet/{self.c}/A/conflict/state',
                json.dumps({'status': 'online', 'breathing': True}))
            self.bridge.handle_message(
                f'pet/{self.c}/A/conflict/event', json.dumps(valid_event(self.c, slot='A')))

            alerts = self.get('doll/guest/conflict-alerts', '')
            self.assertEqual(len(alerts), 1)
            with self.client.websocket_connect(base + 'doll/guest/live?since_seq=0') as ws:
                types = [ws.receive_json()['type'] for _ in range(2)]
            self.assertEqual(types, ['device.state', 'device.tentative_alert'])

            self.post(f'doll/guest/conflict-alerts/{alerts[0]["id"]}/dismiss', data={})
            self.assertEqual(self.get('doll/guest/conflict-alerts', ''), [])
        finally:
            os.environ.pop('DOLL_GUEST_DEBUG', None)
            guest_events.clear()


if __name__ == '__main__':
    unittest.main()
