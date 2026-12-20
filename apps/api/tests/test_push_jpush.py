import json
import os
import unittest

from tests import _bootstrap  # noqa: F401

from starlette.testclient import TestClient

from app import push
from app.accounts import uid
from app.db import db, one, run
from app.main import app

base = '/api/v1/'


class PushFlow(unittest.TestCase):
    def setUp(self):
        run('delete from limits')
        run('delete from push_devices')
        db.commit()
        self.client = TestClient(app)
        self.a, self.b = self.signup(), self.signup()
        self.c = self.post('couples/join', self.b, self.post('couples/invite', self.a))['couple_id']
        self.sent = []
        self.old_transport = push.transport
        push.transport = lambda url, body, headers: self.sent.append(
            (url, json.loads(body), headers)) or 200
        os.environ['JPUSH_APP_KEY'] = 'test-app-key'
        os.environ['JPUSH_MASTER_SECRET'] = 'test-master-secret'

    def tearDown(self):
        push.transport = self.old_transport
        os.environ.pop('JPUSH_APP_KEY', None)
        os.environ.pop('JPUSH_MASTER_SECRET', None)

    def post(self, path, user='', data=None, status=200):
        r = self.client.post(base + path, json=data or {},
                             headers={'Authorization': 'Bearer ' + user,
                                      'Idempotency-Key': uid()})
        self.assertEqual(r.status_code, status, r.text)
        return r.json()

    def signup(self):
        email = uid() + '@demo.com'
        code = self.post('auth/register', data=dict(email=email, password='password123'))['dev_code']
        return self.post('auth/verify', data=dict(email=email, code=code))['access_token']

    def user_id(self, token):
        from app.accounts import identity
        return identity({'authorization': 'Bearer ' + token})

    def register(self, user, rid='rid-b'):
        return self.post('push/devices', user, dict(registration_id=rid, platform='android'))

    def test_register_transfer_unregister(self):
        self.register(self.b)
        row = one('select * from push_devices where registration_id=?', 'rid-b')
        self.assertEqual(row['user_id'], self.user_id(self.b))
        self.assertEqual(row['enabled'], 1)
        # Same phone logging into another account takes ownership.
        self.register(self.a)
        row = one('select * from push_devices where registration_id=?', 'rid-b')
        self.assertEqual(row['user_id'], self.user_id(self.a))
        # Non-owner cannot unregister.
        self.post('push/devices/unregister', self.b, dict(registration_id='rid-b'))
        self.assertIsNotNone(one('select * from push_devices where registration_id=?', 'rid-b'))
        self.post('push/devices/unregister', self.a, dict(registration_id='rid-b'))
        self.assertIsNone(one('select * from push_devices where registration_id=?', 'rid-b'))

    def test_chat_push_no_body_and_suppression(self):
        self.register(self.b)
        self.post('messages', self.a, dict(content='secret text'))
        self.assertEqual(len(self.sent), 1)
        url, payload, headers = self.sent[0]
        self.assertTrue(url.endswith('/v3/push'))
        self.assertEqual(payload['audience']['registration_id'], ['rid-b'])
        self.assertNotIn('secret text', json.dumps(payload, ensure_ascii=False))
        self.assertEqual(payload['notification']['android']['extras']['kind'], 'chat')
        self.assertTrue(headers['Authorization'].startswith('Basic '))
        # Partner online over WS: suppressed.
        self.sent.clear()
        push.dispatch_events(
            [(self.c, 'message.new', dict(sender_id=self.user_id(self.a),
                                           message_type='text', couple_id=self.c))],
            online=lambda c, u: True)
        self.assertEqual(self.sent, [])
        # Partner in 守夜 (dnd): suppressed.
        self.post('doll/light', self.b, dict(state='night', dnd_enabled=True))
        self.sent.clear()
        self.post('messages', self.a, dict(content='again'))
        self.assertEqual(self.sent, [])

    def test_capsule_status_miss_kinds(self):
        self.register(self.b)
        self.post('messages', self.a, dict(content='for you', message_type='capsule'))
        self.post('status-cards', self.a, dict(note='at home'))
        self.post('doll/light', self.a, dict(state='miss'))
        kinds = [p[1]['notification']['android']['extras']['kind'] for p in self.sent]
        self.assertEqual(kinds, ['capsule', 'status', 'miss'])
        for _, payload, _ in self.sent:
            self.assertNotIn('for you', json.dumps(payload, ensure_ascii=False))
            self.assertNotIn('at home', json.dumps(payload, ensure_ascii=False))

    def test_review_archive_light_kinds(self):
        self.register(self.b)
        a_id = self.user_id(self.a)
        push.dispatch_events([
            (self.c, 'review.share_invited', dict(user_id=a_id, review_id='r1')),
            (self.c, 'relationship.archive_updated', dict(user_id=a_id)),
            (self.c, 'relationship.conflict_prompt', dict(user_id=a_id, state='conflict')),
        ])
        kinds = [p[1]['notification']['android']['extras']['kind'] for p in self.sent]
        self.assertEqual(kinds, ['review', 'archive', 'archive'])
        bodies = [p[1]['notification']['android']['alert'] for p in self.sent]
        # Lock-screen copy stays neutral: no conflict wording leaks.
        for body in bodies:
            self.assertNotIn('矛盾', body)
            self.assertNotIn('冲突', body)
        self.assertEqual(bodies[0], '麦麦有一条新提醒')
        # Light state change pushes with the state name; same state again does not.
        self.sent.clear()
        self.post('doll/light', self.a, dict(state='home'))
        self.post('doll/light', self.a, dict(state='home'))
        # Simulate the 60s light-push cooldown expiring.
        run("delete from limits where bucket like 'push-light:%'")
        db.commit()
        self.post('doll/light', self.a, dict(state='out'))
        kinds = [p[1]['notification']['android']['extras']['kind'] for p in self.sent]
        self.assertEqual(kinds, ['light', 'light'])
        bodies = [p[1]['notification']['android']['alert'] for p in self.sent]
        self.assertIn('在家', bodies[0])
        self.assertIn('出门', bodies[1])

    def seed_limit(self, bucket, count):
        from app.accounts import now
        for _ in range(count):
            run('insert into limits values(?,?)', bucket, now())
        db.commit()

    def test_core_write_rate_limits(self):
        a_id = self.user_id(self.a)
        self.seed_limit('messages:' + a_id, 600)
        self.post('messages', self.a, dict(content='spam'), status=429)
        self.seed_limit('status-cards:' + a_id, 30)
        self.post('status-cards', self.a, dict(note='spam'), status=429)
        self.seed_limit('doll-light:' + a_id, 180)
        self.post('doll/light', self.a, dict(state='home'), status=429)
        self.seed_limit('relay:' + a_id, 30)
        self.post('mamai/bilateral-relay', self.a,
                  dict(content='我想好好说'), status=429)

    def test_miss_and_light_push_cooldown(self):
        self.register(self.b)
        self.post('doll/light', self.a, dict(state='miss'))
        self.post('doll/light', self.a, dict(state='miss'))
        kinds = [p[1]['notification']['android']['extras']['kind']
                 for p in self.sent]
        self.assertEqual(kinds, ['miss'])
        self.sent.clear()
        self.post('doll/light', self.a, dict(state='home'))
        self.post('doll/light', self.a, dict(state='out'))
        kinds = [p[1]['notification']['android']['extras']['kind']
                 for p in self.sent]
        self.assertEqual(kinds, ['light'])

    def test_dnd_state_suppresses_without_flag(self):
        self.register(self.b)
        for state in ('dnd', 'night'):
            self.post('doll/light', self.b, dict(state=state))
            self.sent.clear()
            self.post('messages', self.a, dict(content='are you awake'))
            self.assertEqual(self.sent, [], state)

    def test_unconfigured_is_silent_noop(self):
        self.register(self.b)
        os.environ.pop('JPUSH_APP_KEY')
        os.environ.pop('JPUSH_MASTER_SECRET')
        self.post('messages', self.a, dict(content='hi'))
        self.assertEqual(self.sent, [])


if __name__ == '__main__':
    unittest.main()
