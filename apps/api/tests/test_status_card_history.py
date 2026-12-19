import os
import sqlite3
import subprocess
import sys
import tempfile
import threading
import unittest

os.environ.update(LOCAL_DB=':memory:', DEV_CODES='1', ENVIRONMENT='test',
                  JWT_SECRET='test-secret-for-status-cards')
for k in ('DATABASE_URL', 'SMTP_HOST', 'DEEPSEEK_API_KEY', 'ZHIPU_API_KEY'):
    os.environ.pop(k, None)
from starlette.testclient import TestClient

from app.accounts import now, uid
from app.db import db, rows, run
from app.jobs import sweep
from app.main import app

base = '/api/v1/'


class StatusCardHistory(unittest.TestCase):
    def setUp(self):
        run('delete from limits')
        db.commit()
        self.client = TestClient(app)
        self.a, self.b = self.signup(), self.signup()
        self.c = self.post('couples/join', self.b,
                           self.post('couples/invite', self.a))['couple_id']
        self.me = self.get('me', self.a)['user']['id']

    def post(self, path, user='', data=None, status=200):
        r = self.client.post(base + path, json=data or {},
                             headers={'Authorization': 'Bearer ' + user,
                                      'Idempotency-Key': uid()})
        self.assertEqual(r.status_code, status, r.text)
        return r.json()

    def get(self, path, user):
        r = self.client.get(base + path, headers={'Authorization': 'Bearer ' + user})
        self.assertEqual(r.status_code, 200, r.text)
        return r.json()

    def signup(self):
        email = uid() + '@demo.com'
        code = self.post('auth/register',
                         data={'email': email, 'password': 'password123'})['dev_code']
        return self.post('auth/verify', data={'email': email, 'code': code})['access_token']

    def history(self):
        return rows('select * from status_cards where user_id=? order by created_at,id',
                    self.me)

    def test_replace_keeps_history_and_one_active(self):
        self.post('status-cards', self.a, {'note': '第一张'})
        self.post('status-cards', self.a, {'note': '第二张'})
        active = self.get('status-cards', self.b)
        self.assertEqual([c['note'] for c in active], ['第二张'])
        self.assertEqual([c['note'] for c in self.history()], ['第一张', '第二张'])

    def test_expiry_sweep_keeps_history(self):
        self.post('status-cards', self.a, {'note': '会过期的卡'})
        run('update status_cards set expires_at=? where user_id=?', now() - 1, self.me)
        db.commit()
        sweep(0)
        self.assertEqual(self.get('status-cards', self.b), [])
        self.assertEqual([c['note'] for c in self.history()], ['会过期的卡'])

    def test_remove_keeps_history_but_leaves_active(self):
        self.post('status-cards', self.a, {'note': '取消我'})
        self.post('status-cards', self.a, {'remove': True})
        self.assertEqual(self.get('status-cards', self.b), [])
        hist = self.history()
        self.assertEqual([c['note'] for c in hist], ['取消我'])
        self.assertIsNotNone(hist[0]['removed_at'])

    def test_concurrent_publish_keeps_all_snapshots(self):
        notes = [f'并发{i}' for i in range(6)]
        errors = []

        def publish(note):
            try:
                client = TestClient(app)
                r = client.post(base + 'status-cards', json={'note': note},
                                headers={'Authorization': 'Bearer ' + self.a,
                                         'Idempotency-Key': uid()})
                if r.status_code != 200:
                    errors.append((note, r.status_code, r.text))
            except Exception as exc:  # noqa: BLE001 - collected and asserted below
                errors.append((note, repr(exc)))

        threads = [threading.Thread(target=publish, args=(n,)) for n in notes]
        for t in threads:
            t.start()
        for t in threads:
            t.join()
        self.assertEqual(errors, [])
        self.assertEqual(sorted(c['note'] for c in self.history()), sorted(notes))
        self.assertEqual(len(self.get('status-cards', self.b)), 1)


class SqliteMigration(unittest.TestCase):
    def test_old_sqlite_row_survives_upgrade(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = os.path.join(tmp, 'old.sqlite')
            conn = sqlite3.connect(path)
            conn.execute('CREATE TABLE users(id text primary key)')
            conn.execute('CREATE TABLE couples(id text primary key)')
            for stub in ('assistant_messages(id text,user_id text,created_at bigint)',
                         'messages(id text primary key,couple_id text,delivered_at bigint)',
                         'refresh_tokens(id text,user_id text,token_family_id text)',
                         'mamai_traces(id text,user_id text,expires_at bigint)',
                         'couple_members(couple_id text,user_id text)'):
                conn.execute(f'CREATE TABLE {stub}')
            conn.execute(
                'CREATE TABLE status_cards(couple_id text,user_id text primary key,'
                'note text,created_at bigint,expires_at bigint)')
            conn.execute("INSERT INTO status_cards VALUES('c1','u1','旧卡',100,200)")
            conn.commit()
            conn.close()
            env = dict(os.environ, LOCAL_DB=path)
            env.pop('DATABASE_URL', None)
            code = (
                "from app.db import rows;"
                "print(rows('select note,user_id from status_cards'));"
                "print([r['name'] for r in rows('pragma table_info(status_cards)')])"
            )
            out = subprocess.run([sys.executable, '-c', code], check=False, cwd='.',
                                 env=env, capture_output=True, text=True)
            self.assertEqual(out.returncode, 0, out.stderr)
            self.assertIn('旧卡', out.stdout)
            self.assertIn("'id'", out.stdout)
            self.assertIn("'removed_at'", out.stdout)


if __name__ == '__main__':
    unittest.main()
