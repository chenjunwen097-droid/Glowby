import unittest

from tests import _bootstrap  # noqa: F401  (test env, before app imports)

from starlette.testclient import TestClient

from app.accounts import now, uid
from app.db import db, rows, run
from app.main import app

base = '/api/v1/'


class PreferencesApiTests(unittest.TestCase):
    """AUDIT-02 (#61): personal communication preferences get real CRUD.

    Preferences are private per-user data (user_private_memories); they must
    work for a signed-in user who has not paired yet, and never leak across
    accounts.
    """

    def setUp(self):
        run('delete from limits')
        db.commit()
        self.client = TestClient(app)
        self.a = self.signup()
        self.b = self.signup()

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

    def test_fresh_account_sees_empty_list_not_seed(self):
        self.assertEqual(self.get('me/preferences', self.a), [])

    def test_create_list_update_delete_clear_round_trip(self):
        created = self.post('me/preferences', self.a, {
            'category': 'soothing_style',
            'summary': '一句轻声的确认就能让我平静下来。',
        })
        self.assertEqual(created['category'], 'soothing_style')
        self.assertEqual(created['summary'], '一句轻声的确认就能让我平静下来。')
        # 60-day TTL, matching the client contract.
        self.assertGreater(created['expires_at'], now() + 59 * 86400)
        self.assertLessEqual(created['expires_at'], now() + 60 * 86400)

        items = self.get('me/preferences', self.a)
        self.assertEqual([i['id'] for i in items], [created['id']])

        updated = self.post(f"me/preferences/{created['id']}", self.a, {
            'category': 'communication_preference',
            'summary': '先听我把感受说完。',
        })
        self.assertEqual(updated['category'], 'communication_preference')
        self.assertEqual(updated['summary'], '先听我把感受说完。')
        self.assertEqual(self.get('me/preferences', self.a)[0]['summary'], '先听我把感受说完。')

        self.post(f"me/preferences/{created['id']}/delete", self.a)
        self.assertEqual(self.get('me/preferences', self.a), [])

        self.post('me/preferences', self.a, {'category': 'emotional_trigger', 'summary': '久等无回音。'})
        self.post('me/preferences', self.a, {'category': 'soothing_style', 'summary': '先抱一下。'})
        cleared = self.post('me/preferences/clear', self.a)
        self.assertEqual(cleared['cleared'], 2)
        self.assertEqual(self.get('me/preferences', self.a), [])

    def test_preferences_are_private_per_account(self):
        created = self.post('me/preferences', self.a, {
            'category': 'soothing_style', 'summary': '只属于 A 的偏好。',
        })
        self.assertEqual(self.get('me/preferences', self.b), [])
        # Another account cannot update or delete it.
        self.post(f"me/preferences/{created['id']}", self.b,
                  {'category': 'soothing_style', 'summary': '篡改'}, status=404)
        self.post(f"me/preferences/{created['id']}/delete", self.b, status=404)
        self.assertEqual(len(self.get('me/preferences', self.a)), 1)

    def test_validation_and_caps(self):
        self.post('me/preferences', self.a,
                  {'category': 'nope', 'summary': 'x'}, status=422)
        self.post('me/preferences', self.a,
                  {'category': 'soothing_style', 'summary': '   '}, status=422)
        self.post('me/preferences', self.a,
                  {'category': 'soothing_style', 'summary': '字' * 241}, status=422)
        self.post('me/preferences', self.a,
                  {'category': 'soothing_style', 'summary': '重复内容。'})
        self.post('me/preferences', self.a,
                  {'category': 'communication_preference', 'summary': '重复内容。'}, status=409)
        for i in range(14):
            self.post('me/preferences', self.a,
                      {'category': 'soothing_style', 'summary': f'偏好 {i}'})
        # 15 live items is the cap; the 16th is refused honestly.
        self.post('me/preferences', self.a,
                  {'category': 'soothing_style', 'summary': '第十六条'}, status=409)

    def test_auto_extracted_memories_are_outside_preference_boundary(self):
        # F4② (#61): jobs.sweep auto-extracts into the same table with
        # confidence 0.5 (manual rows are 1.0), even under a manual
        # category. Preference list/update/delete/clear must only ever
        # touch manual rows and never delete auto-extracted memory.
        me = self.get('me', self.a)['user']
        auto_id, other_id = uid(), uid()
        run('insert into user_private_memories values(?,?,?,?,0.5,?)',
            auto_id, me['id'], 'communication_preference',
            '我希望沟通时先听我说完。', now() + 86400)
        run('insert into user_private_memories values(?,?,?,?,0.5,?)',
            other_id, me['id'], 'auto_memory', '自动抽取的其他记忆。', now() + 86400)
        manual = self.post('me/preferences', self.a, {
            'category': 'soothing_style', 'summary': '手动偏好。',
        })
        self.assertEqual([i['id'] for i in self.get('me/preferences', self.a)],
                         [manual['id']])
        # Auto rows are not addressable through the preference endpoints.
        self.post(f'me/preferences/{auto_id}', self.a,
                  {'category': 'soothing_style', 'summary': '篡改'}, status=404)
        self.post(f'me/preferences/{auto_id}/delete', self.a, status=404)
        cleared = self.post('me/preferences/clear', self.a)
        self.assertEqual(cleared['cleared'], 1)
        self.assertEqual(self.get('me/preferences', self.a), [])
        remaining = {r['id'] for r in rows(
            'select id from user_private_memories where user_id=?', me['id'])}
        self.assertEqual(remaining, {auto_id, other_id})

    def test_expired_preferences_are_not_listed(self):
        created = self.post('me/preferences', self.a,
                            {'category': 'soothing_style', 'summary': '会过期的偏好。'})
        run('update user_private_memories set expires_at=? where id=?', now() - 1, created['id'])
        db.commit()
        self.assertEqual(self.get('me/preferences', self.a), [])


if __name__ == '__main__':
    unittest.main()
