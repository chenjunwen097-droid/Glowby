"""AUDIT-03 (#62) contract pack: capsule/status-card fields, room payloads,
relationship partner profile. Backend stays snake_case + unix seconds;
the mobile conversion layer maps these to camelCase."""
import os
import re
import unittest
from pathlib import Path
from unittest.mock import patch

from tests import _bootstrap  # noqa: F401  (test env, before app imports)
from starlette.testclient import TestClient

from app import media
from app.accounts import now, uid
from app.db import db, run
from app.main import app, broadcast_presence, events, presence

base = '/api/v1/'


class FakeS3:
    def generate_presigned_url(self, op, Params, ExpiresIn):
        return 'https://media.example.test/' + Params['Key']


class Audit62Contracts(unittest.TestCase):
    def setUp(self):
        run('delete from limits')
        db.commit()
        self.client = TestClient(app)
        self.a = self.signup('小明')
        self.b = self.signup('小红')
        self.c = self.post('couples/join', self.b,
                           self.post('couples/invite', self.a))['couple_id']
        self.me = self.get('me', self.a)['user']['id']
        self.partner = self.get('me', self.b)['user']['id']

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

    def signup(self, nickname):
        email = uid() + '@demo.com'
        code = self.post('auth/register',
                         data=dict(email=email, password='password123',
                                   nickname=nickname))['dev_code']
        return self.post('auth/verify', data=dict(email=email, code=code))['access_token']

    def verified_upload(self, user_id, kind, ext):
        key = f'{self.c}/{user_id}/{kind}/{uid()}.{ext}'
        run('insert into uploads values(?,?,?,?,?,1)', key, user_id, self.c, 100, now() + 300)
        db.commit()
        return key

    def test_pure_voice_capsule_stores_and_reads_metadata(self):
        audio = self.verified_upload(self.me, 'capsule', 'm4a')
        m = self.post('messages', self.a, dict(
            message_type='capsule', content='', emotion='missing',
            audio_object_key=audio, audio_duration_sec=12,
            transcript='想你了'))
        # create response keeps the sealed whitelist (+emotion/has_voice);
        # sender reads own capsule in full via the message list
        self.assertEqual(m['capsule_emotion'], 'missing')
        self.assertTrue(m['has_voice'])
        self.assertNotIn('capsule_transcript', m)
        mine = self.get('messages', self.a)[0]
        self.assertEqual(mine['capsule_audio_object_key'], audio)
        self.assertEqual(mine['capsule_audio_duration_sec'], 12)
        self.assertEqual(mine['capsule_transcript'], '想你了')
        # recipient pre-open: emotion + has_voice only, body/audio/transcript stripped
        sealed = self.get('messages', self.b)[0]
        self.assertEqual(sealed['capsule_emotion'], 'missing')
        self.assertTrue(sealed['has_voice'])
        for field in ('content', 'capsule_audio_object_key',
                      'capsule_audio_duration_sec', 'capsule_transcript'):
            self.assertNotIn(field, sealed)
        # after open everything is readable
        self.post(f"messages/{m['id']}/open", self.b)
        opened = self.get('messages', self.b)[0]
        self.assertEqual(opened['capsule_transcript'], '想你了')
        self.assertEqual(opened['capsule_audio_object_key'], audio)
        self.assertEqual(self.get('common-memories', self.b)[0]['capsule_emotion'],
                         'missing')

    def test_capsule_validation(self):
        # neither text nor voice -> 400
        self.post('messages', self.a, dict(message_type='capsule', content=''), 400)
        self.post('messages', self.a, dict(message_type='capsule'), 400)
        # unknown emotion -> 400
        self.post('messages', self.a, dict(message_type='capsule', content='hi',
                                           emotion='nope'), 400)
        # audio key must be own capsule upload (upload check rejects first: 422)
        self.post('messages', self.a, dict(
            message_type='capsule', content='',
            audio_object_key=f'{self.c}/{self.partner}/capsule/{uid()}.m4a'), 422)
        # capsule fields on a text message are rejected, not silently dropped
        self.post('messages', self.a, dict(content='hi', emotion='joy'), 400)

    def test_pending_capsules_query_for_sender_only(self):
        m = self.post('messages', self.a, dict(
            message_type='capsule', content='三天后见', emotion='expecting',
            scheduled_deliver_at=now() + 3600))
        pending = self.get('capsules/pending', self.a)
        self.assertEqual([p['id'] for p in pending], [m['id']])
        self.assertEqual(pending[0]['content'], '三天后见')
        self.assertEqual(pending[0]['capsule_emotion'], 'expecting')
        self.assertEqual(self.get('capsules/pending', self.b), [])
        self.assertEqual(self.get('messages', self.b), [])

    def test_media_presign_recognizes_capsule_kind_and_download_gate(self):
        with patch.dict(os.environ, S3_PUBLIC_ENDPOINT='https://media.example.test'), \
                patch.object(media, 'client', lambda public=False: FakeS3()):
            up = self.post('media/presign', self.a, dict(
                kind='capsule', filename='voice.m4a', size=100, duration=9))
            self.assertRegex(up['object_key'],
                             rf'^{self.c}/{self.me}/capsule/[a-f0-9]{{32}}\.m4a$')
            self.assertIn('url', up)
            audio = self.verified_upload(self.me, 'capsule', 'm4a')
            m = self.post('messages', self.a, dict(
                message_type='capsule', content='', audio_object_key=audio,
                audio_duration_sec=9))
            # recipient cannot presign the sealed original voice
            self.post('media/presign', self.b, dict(message_id=m['id']), 404)
            # sender can; recipient can after opening
            self.assertIn(audio, self.post('media/presign', self.a,
                                           dict(message_id=m['id']))['url'])
            self.post(f"messages/{m['id']}/open", self.b)
            self.assertIn(audio, self.post('media/presign', self.b,
                                           dict(message_id=m['id']))['url'])

    def test_status_card_emotion_and_photo_round_trip(self):
        photo = self.verified_upload(self.me, 'image', 'jpg')
        card = self.post('status-cards', self.a, dict(
            note='在窗边', emotion='cozy', photo_object_key=photo))
        self.assertEqual(card['emotion'], 'cozy')
        self.assertEqual(card['photo_object_key'], photo)
        active = self.get('status-cards', self.b)
        self.assertEqual(active[0]['emotion'], 'cozy')
        self.assertEqual(active[0]['photo_object_key'], photo)
        event = events[self.c, False][-1]
        self.assertEqual(event['type'], 'relationship.state_card')
        self.assertEqual(event['data']['emotion'], 'cozy')
        self.assertEqual(event['data']['photo_object_key'], photo)
        with patch.object(media, 'client', lambda public=False: FakeS3()):
            url = self.post('media/presign', self.b,
                            dict(status_card_id=card['id']))['url']
            self.assertIn(photo, url)
        # invalid emotion / foreign photo key rejected
        self.post('status-cards', self.a, dict(note='x', emotion='nope'), 400)
        self.post('status-cards', self.a, dict(
            note='x', photo_object_key=f'{self.c}/{self.partner}/image/{uid()}.jpg'), 422)

    def test_room_payloads_match_frontend_fields(self):
        lamp = self.post('room/lamp', self.a)
        self.assertEqual(lamp['by_user_id'], self.me)
        self.assertEqual(lamp['lamp_lit_by_user_id'], self.me)
        self.assertIsInstance(lamp['at'], int)
        self.assertEqual(lamp['at'], lamp['lamp_lit_at'])
        photo = self.verified_upload(self.me, 'image', 'jpg')
        added = self.post('room/prints', self.a, dict(
            wall_slot_index=3, photo_object_key=photo, note='窗边'))
        self.assertEqual(added['wall_slot_index'], 3)
        self.assertEqual(added['photo_object_key'], photo)
        print_dto = added['print']
        self.assertEqual(print_dto['slot_index'], 3)
        self.assertEqual(print_dto['photo_object_key'], photo)
        self.assertEqual(print_dto['author_id'], self.me)
        self.assertEqual(print_dto['note'], '窗边')
        self.assertEqual(print_dto['source_type'], 'upload')
        removed = self.post('room/prints', self.a,
                            dict(wall_slot_index=3, remove=True))
        self.assertEqual(removed['slot_index'], 3)
        self.assertEqual(removed['wall_slot_index'], 3)
        # copresence: frontend reads partnerInRoom (partner_in_room pre-conversion)
        for token in (self.a, self.b):
            self.post('me', token, dict(room_copresence_enabled=True))
        presence[self.c, self.me] += 1
        presence[self.c, self.partner] += 1
        try:
            broadcast_presence(self.c)
        finally:
            presence[self.c, self.me] -= 1
            presence[self.c, self.partner] -= 1
        payload = events[self.c, True][-1]['data']
        self.assertTrue(payload['partner_in_room'])
        self.assertTrue(payload['together'])

    def test_relationship_carries_partner_profile(self):
        rel = self.get('me', self.a)['relationship']
        self.assertEqual(rel['partner']['id'], self.partner)
        self.assertEqual(rel['partner']['nickname'], '小红')
        self.assertIn('avatar_key', rel['partner'])
        rel_b = self.get('me', self.b)['relationship']
        self.assertEqual(rel_b['partner']['nickname'], '小明')

    def test_alembic_single_head(self):
        versions = Path(__file__).resolve().parents[1] / 'alembic' / 'versions'
        revisions, downs = {}, set()
        paths = list(versions.glob('*.py'))
        for path in paths:
            text = path.read_text()
            rev = re.search(r'^revision\s*=\s*["\'](\w+)', text, re.M).group(1)
            down = re.search(r'^down_revision\s*=\s*(?:["\'](\w+)["\']|None)',
                             text, re.M).group(1)
            revisions[rev] = down
            if down:
                downs.add(down)
        # No two migration files may share a revision id (0004 once did:
        # audit62 contract fields and the doll bridge shadowed each other).
        self.assertEqual(len(revisions), len(paths), revisions)
        heads = set(revisions) - downs
        self.assertEqual(len(heads), 1, revisions)
        head = heads.pop()
        self.assertEqual(head, '0006')
        self.assertEqual(revisions[head], '0005')

    def test_0006_creates_review_tables_idempotently(self):
        # The five conflict-review tables were appended to schema.sql/0002.sql
        # after production had already passed 0002, so existing databases
        # never got them and GET /reviews 503s. 0006 must create them with
        # IF NOT EXISTS so fresh databases (0001 replays schema.sql) also pass.
        versions = Path(__file__).resolve().parents[1] / 'alembic' / 'versions'
        migration = next(versions.glob('0006_*.py')).read_text()
        for table in ('conflict_reviews', 'conflict_review_points',
                      'conflict_review_shares', 'conflict_review_feedbacks',
                      'conflict_review_deletions'):
            self.assertIn(f'CREATE TABLE IF NOT EXISTS {table}', migration)
        for index in ('ix_conflict_reviews_couple_owner',
                      'ix_conflict_review_points_review'):
            self.assertIn(f'CREATE INDEX IF NOT EXISTS {index}', migration)


if __name__ == '__main__':
    unittest.main()
