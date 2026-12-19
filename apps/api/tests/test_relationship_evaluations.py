import unittest

from tests import _bootstrap  # noqa: F401  (test env, before app imports)

from starlette.testclient import TestClient

from app.accounts import now, uid
from app.db import db, run
from app.main import app

base = '/api/v1/'


class RelationshipEvaluationsApiTests(unittest.TestCase):
    """F3 (#61): stage evaluations get a real read endpoint.

    Only rows belonging to the caller's own couple are visible; unpaired
    users and couples without evaluations honestly get an empty list.
    No numeric scores are exposed (ADR-0005).
    """

    def setUp(self):
        run('delete from limits')
        db.commit()
        self.client = TestClient(app)
        self.a, self.b, self.c = self.signup(), self.signup(), self.signup()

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

    def pair(self, x, y):
        invite = self.post('couples/invite', x)
        self.post('couples/join', y, invite)
        return self.get('me', x)['relationship']['couple_id']

    def insert_eval(self, couple_id, state='warning', summary='节奏偏快。',
                    window_start=None, window_end=None, expires=None):
        eval_id = uid()
        t = now()
        run(
            """insert into relationship_evaluations
               (id,couple_id,state,confidence,signals,rolling_summary,
                should_notify,window_start_at,window_end_at,expires_at)
               values(?,?,?,0.8,'{}',?,0,?,?,?)""",
            eval_id, couple_id, state, summary,
            window_start if window_start is not None else t - 7 * 86400,
            window_end if window_end is not None else t,
            expires if expires is not None else t + 30 * 86400,
        )
        db.commit()
        return eval_id

    def test_unpaired_and_no_data_are_honestly_empty(self):
        self.assertEqual(self.get('relationship-evaluations', self.a), [])
        self.pair(self.a, self.b)
        self.assertEqual(self.get('relationship-evaluations', self.a), [])
        self.assertEqual(self.get('relationship-evaluations', self.b), [])

    def test_only_own_couple_rows_newest_first_without_scores(self):
        couple_id = self.pair(self.a, self.b)
        older = self.insert_eval(couple_id, state='normal', summary='平稳。',
                                 window_end=now() - 86400)
        newer = self.insert_eval(couple_id, state='conflict', summary=None)
        # Another couple's row and an expired row must never surface.
        other_couple = self.pair(self.c, self.signup())
        self.insert_eval(other_couple, state='high_risk')
        self.insert_eval(couple_id, state='warning', expires=now() - 1)

        items = self.get('relationship-evaluations', self.a)
        self.assertEqual([i['id'] for i in items], [newer, older])
        self.assertEqual(items[0]['state'], 'conflict')
        self.assertIsNone(items[0]['summary'])
        self.assertEqual(items[1]['summary'], '平稳。')
        for item in items:
            self.assertNotIn('confidence', item)
            self.assertNotIn('signals', item)
            self.assertIn('window_start_at', item)
            self.assertIn('window_end_at', item)
        # Partner sees the same couple-scoped list.
        self.assertEqual(
            [i['id'] for i in self.get('relationship-evaluations', self.b)],
            [newer, older],
        )

    def test_unauthenticated_is_rejected(self):
        self.get('relationship-evaluations', '', status=401)


if __name__ == '__main__':
    unittest.main()
