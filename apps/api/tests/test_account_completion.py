import os
import unittest

os.environ.update(LOCAL_DB=':memory:', DEV_CODES='1', ENVIRONMENT='test', JWT_SECRET='test-secret')
for k in ('DATABASE_URL', 'SMTP_HOST', 'DEEPSEEK_API_KEY', 'ZHIPU_API_KEY'):
    os.environ.pop(k, None)
from starlette.testclient import TestClient

from app.accounts import uid
from app.db import db, run
from app.main import app

base = '/api/v1/'


class AccountCompletion(unittest.TestCase):
    def setUp(self):
        run('delete from limits')
        db.commit()
        self.client = TestClient(app)

    def post(self, path, user='', data=None, status=200):
        r = self.client.post(base + path, json=data or {},
                             headers={'Authorization': 'Bearer ' + user})
        self.assertEqual(r.status_code, status, r.text)
        return r.json()

    def get(self, path, user):
        r = self.client.get(base + path, headers={'Authorization': 'Bearer ' + user})
        self.assertEqual(r.status_code, 200, r.text)
        return r.json()

    def signup(self, password='password-1', nickname=''):
        email = uid() + '@demo.com'
        code = self.post('auth/register',
                         data=dict(email=email, password=password, nickname=nickname))['dev_code']
        tokens = self.post('auth/verify', data=dict(email=email, code=code))
        return email, tokens

    def test_reregister_unverified_updates_password_and_nickname(self):
        email = uid() + '@demo.com'
        self.post('auth/register', data=dict(email=email, password='first-password', nickname='旧名'))
        run('delete from limits')
        db.commit()
        code = self.post('auth/register',
                         data=dict(email=email, password='second-password', nickname='新名'))['dev_code']
        self.post('auth/verify', data=dict(email=email, code=code))
        # The password typed on the second registration must be the live one.
        self.post('auth/login', data=dict(email=email, password='first-password'), status=401)
        tokens = self.post('auth/login', data=dict(email=email, password='second-password'))
        me = self.get('me', tokens['access_token'])
        self.assertEqual(me['user']['nickname'], '新名')

    def test_change_password_requires_current_and_revokes_old_session(self):
        email, tokens = self.signup()
        access = tokens['access_token']
        self.post('me/password', access,
                  dict(current_password='wrong-password', new_password='new-password'), status=403)
        fresh = self.post('me/password', access,
                          dict(current_password='password-1', new_password='new-password'))
        # Old access token (old version/family) no longer works; new session does.
        r = self.client.get(base + 'me', headers={'Authorization': 'Bearer ' + access})
        self.assertEqual(r.status_code, 401)
        self.get('me', fresh['access_token'])
        self.post('auth/login', data=dict(email=email, password='password-1'), status=401)
        self.post('auth/login', data=dict(email=email, password='new-password'))

    def test_gender_round_trip_and_validation(self):
        _, tokens = self.signup()
        access = tokens['access_token']
        me = self.post('me', access, dict(gender='female'))
        self.assertEqual(me['user']['gender'], 'female')
        me = self.post('me', access, dict(gender=None))
        self.assertIsNone(me['user']['gender'])
        self.post('me', access, dict(gender='bogus'), status=422)

    def test_active_invite_query(self):
        _, tokens = self.signup()
        access = tokens['access_token']
        self.assertEqual(self.post('couples/invite/active', access),
                         {'active': False, 'expires_at': None})
        invite = self.post('couples/invite', access)
        self.assertIn('expires_at', invite)
        active = self.post('couples/invite/active', access)
        self.assertTrue(active['active'])
        self.assertEqual(active['expires_at'], invite['expires_at'])


if __name__ == '__main__':
    unittest.main()
