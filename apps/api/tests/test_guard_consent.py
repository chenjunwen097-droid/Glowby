import os
import unittest

os.environ.update(LOCAL_DB=':memory:', DEV_CODES='1', ENVIRONMENT='test',
                  JWT_SECRET='test-secret-for-guard-consent')
for k in ('DATABASE_URL', 'SMTP_HOST', 'DEEPSEEK_API_KEY', 'ZHIPU_API_KEY'):
    os.environ.pop(k, None)

from starlette.testclient import TestClient

from app.accounts import uid
from app.db import db, run
from app.main import app

base = '/api/v1/'


class GuardConsentApiTests(unittest.TestCase):
    """AUDIT-02 (#61): the guard switch must reflect real server consent.

    The client derives guard status from both sides' consent timestamps, so
    the relationship payload must carry the partner's consent too — without
    it the guard can never show as active even after both sides opt in.
    """

    def setUp(self):
        run('delete from limits')
        db.commit()
        self.client = TestClient(app)
        self.a, self.b = self.signup(), self.signup()
        invite = self.post('couples/invite', self.a)
        self.post('couples/join', self.b, invite)

    def post(self, path, token='', data=None, status=200):
        r = self.client.post(
            base + path,
            json=data or {},
            headers={'Authorization': 'Bearer ' + token},
        )
        self.assertEqual(r.status_code, status, r.text)
        return r.json()

    def get(self, path, token, status=200):
        r = self.client.get(base + path, headers={'Authorization': 'Bearer ' + token})
        self.assertEqual(r.status_code, status, r.text)
        return r.json()

    def signup(self):
        email = uid() + '@demo.com'
        code = self.post('auth/register', data={'email': email, 'password': 'password123'})['dev_code']
        return self.post('auth/verify', data={'email': email, 'code': code})['access_token']

    def relationship(self, token):
        return self.get('me', token)['relationship']

    def test_partner_consent_is_visible_to_both_sides(self):
        rel_a = self.relationship(self.a)
        self.assertIsNone(rel_a['monitoring_consent_at'])
        self.assertIsNone(rel_a['partner_monitoring_consent_at'])

        # A opts in: A's own timestamp appears, partner still pending.
        rel_a = self.post('couples/consent', self.a, {'enabled': True})
        self.assertIsNotNone(rel_a['monitoring_consent_at'])
        self.assertIsNone(rel_a['partner_monitoring_consent_at'])
        # B sees A's consent as the partner side.
        rel_b = self.relationship(self.b)
        self.assertIsNone(rel_b['monitoring_consent_at'])
        self.assertEqual(rel_b['partner_monitoring_consent_at'],
                         rel_a['monitoring_consent_at'])

        # B opts in: both sides now see mutual consent (guard active).
        self.post('couples/consent', self.b, {'enabled': True})
        rel_a = self.relationship(self.a)
        self.assertIsNotNone(rel_a['monitoring_consent_at'])
        self.assertIsNotNone(rel_a['partner_monitoring_consent_at'])

        # B opts out: A immediately sees the partner side cleared.
        self.post('couples/consent', self.b, {'enabled': False})
        rel_a = self.relationship(self.a)
        self.assertIsNotNone(rel_a['monitoring_consent_at'])
        self.assertIsNone(rel_a['partner_monitoring_consent_at'])


if __name__ == '__main__':
    unittest.main()
