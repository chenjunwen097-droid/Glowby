import unittest

from tests import _bootstrap  # noqa: F401  (test env, before app imports)

from starlette.testclient import TestClient

from app.accounts import now, uid
from app.db import db, run
from app.main import app

base = '/api/v1/'


class ConflictReviewsApiTests(unittest.TestCase):
    def setUp(self):
        run('delete from limits')
        db.commit()
        self.client = TestClient(app)
        self.a, self.b = self.signup(), self.signup()
        invite = self.post('couples/invite', self.a)
        self.c = self.post('couples/join', self.b, invite)['couple_id']
        self.uid_a = self.get('me', self.a)['user']['id']
        self.uid_b = self.get('me', self.b)['user']['id']

    def post(self, path, token='', data=None, status=200, key=None):
        r = self.client.post(
            base + path,
            json=data or {},
            headers={
                'Authorization': 'Bearer ' + token,
                'Idempotency-Key': key or uid(),
            },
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

    def enable_guard_both(self):
        self.post('couples/consent', self.a, {'enabled': True})
        self.post('couples/consent', self.b, {'enabled': True})

    def seed_conversation(self, texts, base_ts=None, message_type='text'):
        ts = base_ts if base_ts is not None else now() + 5
        for idx, (sender_id, text) in enumerate(texts):
            run(
                """insert into messages(id,couple_id,sender_id,content,message_type,
                   metadata_json,idempotency_key,created_at,scheduled_deliver_at,delivered_at)
                   values(?,?,?,?,?,'{"source":"chat"}',?,?,null,?)""",
                f'{idx:06d}' + uid(),
                self.c,
                sender_id,
                text,
                message_type,
                uid(),
                ts + idx * 120,
                ts + idx * 120,
            )
        db.commit()

    def test_requires_mutual_guard_consent(self):
        self.post('reviews/generate', self.a, {'trigger_source': 'manual'}, status=403)
        self.post('couples/consent', self.a, {'enabled': True})
        self.post('reviews/generate', self.a, {'trigger_source': 'manual'}, status=403)

    def test_insufficient_evidence_and_no_pre_consent_backfill(self):
        self.seed_conversation(
            [
                (self.uid_a, '以前的消息总是让人有点烦躁'),
                (self.uid_b, '以前的消息我也在慢慢消化'),
            ]
            * 5,
            base_ts=now() - 600,
        )
        self.enable_guard_both()
        rev = self.post('reviews/generate', self.a, {'trigger_source': 'manual'})
        self.assertFalse(rev['sufficient_evidence'])
        self.assertGreater(len(rev['evidence_gap_reasons']), 0)
        self.assertIsNone(rev['effectiveness'])
        self.assertEqual(rev['series']['combined'], [])
        self.assertIsNone(rev['series']['my_perspective'])
        self.assertIsNone(rev['series']['partner_perspective'])

    def test_voice_object_keys_and_safety_messages_are_excluded(self):
        self.enable_guard_both()
        t0 = now() + 5
        # Safety-flagged messages from A.
        self.seed_conversation(
            [
                (self.uid_a, '我真的不想活了，非常痛苦'),
                (self.uid_b, '你别这样说，我在听着呢'),
            ]
            * 5,
            base_ts=t0,
        )
        # Voice object keys must not be counted as text transcript content.
        self.seed_conversation(
            [(self.uid_a, f'{self.c}/{self.uid_a}/voice/0123456789abcdef0123456789abcdef.m4a')] * 6,
            base_ts=t0 + 1000,
            message_type='voice',
        )
        rev = self.post('reviews/generate', self.a, {'trigger_source': 'guard_prompt'})
        self.assertFalse(rev['sufficient_evidence'])
        self.assertEqual(rev['evidence_counts']['my_count'], 0)

    def test_sufficient_review_band_mode_share_feedback_archive_and_delete(self):
        self.enable_guard_both()
        self.seed_conversation(
            [
                (self.uid_a, '今天晚上有点忙，刚看到你发的消息'),
                (self.uid_b, '没关系，我就是有点期待早点聊聊天'),
                (self.uid_a, '刚才觉得你总是忽略我的感受，有点生气'),
                (self.uid_b, '听到你这么说我有点委屈，其实我从不觉得无所谓'),
                (self.uid_a, '我们都先停一下吧，我怕语气太急了'),
                (self.uid_b, '好，谢谢你愿意慢慢说，我在听你的感受'),
                (self.uid_a, '抱歉刚才太着急了，我想确认我们还在同一边'),
                (self.uid_b, '没关系，我理解你，我们一起温柔收尾'),
                (self.uid_a, '嗯嗯，感觉现在平静很多了，谢谢你'),
                (self.uid_b, '我也觉得舒服多了，今晚好好休息'),
            ],
            base_ts=now() + 5,
        )
        idem = uid()
        rev = self.post('reviews/generate', self.a, {'trigger_source': 'doll_tap_pause'}, key=idem)
        rev_replay = self.post('reviews/generate', self.a, {'trigger_source': 'doll_tap_pause'}, key=idem)
        self.assertEqual(rev['id'], rev_replay['id'])

        # Strict ADR-0005 band mode: no degree/score fields anywhere.
        self.assertTrue(rev['sufficient_evidence'])
        self.assertEqual(rev['tension_mode'], 'band')
        self.assertNotIn('cooldown_delta_deg', rev['effectiveness'])
        for pt in rev['series']['combined']:
            self.assertNotIn('tension_deg', pt)
            self.assertIn(pt['band'], ('calm', 'fluctuating', 'heated'))

        # Dual series gated before mutual share acceptance.
        self.assertIsNone(rev['series']['my_perspective'])
        self.assertIsNone(rev['series']['partner_perspective'])
        self.get(f"reviews/{rev['id']}", self.b, status=403)
        self.post(f"reviews/{rev['id']}/archive", self.a, {'target': 'memory'}, status=403)

        # Idempotent private capsule archive works before sharing.
        cap_key = uid()
        cap1 = self.post(f"reviews/{rev['id']}/archive", self.a, {'target': 'capsule'}, key=cap_key)
        cap2 = self.post(f"reviews/{rev['id']}/archive", self.a, {'target': 'capsule'}, key=cap_key)
        self.assertEqual(cap1['archived_memory_id'], cap2['archived_memory_id'])

        # Invite -> partner pending (still no dual series) -> accept -> both unlock dual series.
        inv = self.post(f"reviews/{rev['id']}/share", self.a, {'action': 'invite'})
        self.assertEqual(inv['share']['status'], 'pending')
        partner_pending = self.get(f"reviews/{rev['id']}", self.b)
        self.assertIsNone(partner_pending['series']['partner_perspective'])

        # Owner cannot self-accept; invitee cannot revoke.
        self.post(f"reviews/{rev['id']}/share", self.a, {'action': 'accept'}, status=409)
        self.post(f"reviews/{rev['id']}/share", self.b, {'action': 'revoke'}, status=403)
        accepted = self.post(f"reviews/{rev['id']}/share", self.b, {'action': 'accept'})
        self.assertEqual(accepted['visibility'], 'shared')
        self.assertTrue(accepted['share']['can_view_dual_series'])

        dual_a = self.get(f"reviews/{rev['id']}", self.a)
        dual_b = self.get(f"reviews/{rev['id']}", self.b)
        self.assertIsNotNone(dual_a['series']['my_perspective'])
        self.assertIsNotNone(dual_a['series']['partner_perspective'])
        self.assertIsNotNone(dual_b['series']['my_perspective'])
        self.assertIsNotNone(dual_b['series']['partner_perspective'])
        # Perspectives are labeled generic suggestions, never the owner's
        # private feelings presented as analysis.
        self.assertIn('通用建议', dual_a['review_card']['my_perspective']['feeling'])
        self.assertIn('通用建议', dual_b['review_card']['my_perspective']['feeling'])

        # Common memory archive allowed once shared.
        self.post(f"reviews/{rev['id']}/archive", self.a, {'target': 'memory'})

        # Subjective feedback is idempotent upsert.
        self.post(f"reviews/{rev['id']}/feedback", self.a, {'rating': 'neutral'})
        self.post(f"reviews/{rev['id']}/feedback", self.a, {'rating': 'helpful'})
        self.assertEqual(self.get(f"reviews/{rev['id']}", self.a)['my_feedback'], 'helpful')

        # Deleting a shared review hides ONLY for deleting user; partner's accepted copy stays readable!
        del_res = self.post(f"reviews/{rev['id']}/delete", self.a)
        self.assertTrue(del_res['deleted'])
        self.assertEqual(del_res['mode'], 'hidden')
        self.get(f"reviews/{rev['id']}", self.a, status=404)
        partner_after_del = self.get(f"reviews/{rev['id']}", self.b)
        self.assertTrue(partner_after_del['share']['can_view_dual_series'])

    def seed_sufficient_and_generate(self, trigger='manual'):
        self.enable_guard_both()
        self.seed_conversation(
            [
                (self.uid_a, '今天晚上有点忙，刚看到你发的消息'),
                (self.uid_b, '没关系，我就是有点期待早点聊聊天'),
                (self.uid_a, '刚才觉得你总是忽略我的感受，有点生气'),
                (self.uid_b, '听到你这么说我有点委屈，其实我从不觉得无所谓'),
                (self.uid_a, '我们都先停一下吧，我怕语气太急了'),
                (self.uid_b, '好，谢谢你愿意慢慢说，我在听你的感受'),
                (self.uid_a, '抱歉刚才太着急了，我想确认我们还在同一边'),
                (self.uid_b, '没关系，我理解你，我们一起温柔收尾'),
                (self.uid_a, '嗯嗯，感觉现在平静很多了，谢谢你'),
                (self.uid_b, '我也觉得舒服多了，今晚好好休息'),
            ],
            base_ts=now() + 5,
        )
        rev = self.post('reviews/generate', self.a, {'trigger_source': trigger})
        self.assertTrue(rev['sufficient_evidence'])
        return rev

    def test_pending_invitee_sees_only_invite_metadata(self):
        rev = self.seed_sufficient_and_generate()
        self.post(f"reviews/{rev['id']}/share", self.a, {'action': 'invite'})

        pending = self.get(f"reviews/{rev['id']}", self.b)
        self.assertEqual(pending['share']['status'], 'pending')
        self.assertEqual(pending['series']['combined'], [])
        self.assertIsNone(pending['effectiveness'])
        self.assertIsNone(pending['review_card'])
        self.assertNotIn(rev['summary_text'], pending['summary_text'])
        self.assertEqual(pending['evidence_counts'], {})

        listed = [r for r in self.get('reviews', self.b) if r['id'] == rev['id']]
        self.assertEqual(len(listed), 1)
        self.assertIsNone(listed[0]['review_card'])
        self.assertIsNone(listed[0]['effectiveness'])

        # Actions are also gated until acceptance.
        self.post(f"reviews/{rev['id']}/feedback", self.b, {'rating': 'helpful'}, status=403)
        self.post(f"reviews/{rev['id']}/archive", self.b, {'target': 'capsule'}, status=403)
        self.post(f"reviews/{rev['id']}/delete", self.b, status=403)

        # Decline closes the door entirely.
        self.post(f"reviews/{rev['id']}/share", self.b, {'action': 'decline'})
        self.get(f"reviews/{rev['id']}", self.b, status=403)
        self.assertEqual([r for r in self.get('reviews', self.b) if r['id'] == rev['id']], [])

    def test_no_template_fabricated_guidance_or_perspectives(self):
        rev = self.seed_sufficient_and_generate(trigger='guard_prompt')
        eff = rev['effectiveness']
        self.assertEqual(eff['guidance_offered_count'], 0)
        self.assertEqual(eff['guidance_accepted_count'], 0)
        self.assertEqual(eff['what_worked'], [])
        self.assertEqual(eff['missed_items'], [])
        pins = [p['pin_type'] for p in rev['series']['combined']]
        self.assertNotIn('ai_intervention', pins)
        for pt in rev['series']['combined']:
            self.assertNotIn('采纳', pt['ai_action_text'] or '')
        card = rev['review_card']
        self.assertIn('通用建议', card['my_perspective']['feeling'])
        self.assertIn('通用建议', card['partner_perspective']['possible_view'])
        self.assertIn('通用建议', card['misunderstanding_point'])

    def test_archive_memory_lands_in_common_memories_idempotently(self):
        rev = self.seed_sufficient_and_generate()
        # Capsule target before sharing: sender-only draft, partner sees nothing.
        cap = self.post(f"reviews/{rev['id']}/archive", self.a, {'target': 'capsule'})
        pending = self.get('capsules/pending', self.a)
        self.assertIn(cap['archived_memory_id'], [m['id'] for m in pending])
        self.assertEqual(self.get('common-memories', self.b), [])
        partner_msgs = self.get('messages', self.b)
        self.assertNotIn(cap['archived_memory_id'], [m['id'] for m in partner_msgs])

        self.post(f"reviews/{rev['id']}/share", self.a, {'action': 'invite'})
        self.post(f"reviews/{rev['id']}/share", self.b, {'action': 'accept'})
        mem1 = self.post(f"reviews/{rev['id']}/archive", self.a, {'target': 'memory'})
        mem2 = self.post(f"reviews/{rev['id']}/archive", self.b, {'target': 'memory'})
        self.assertEqual(mem1['archived_memory_id'], mem2['archived_memory_id'])
        memories = self.get('common-memories', self.b)
        self.assertEqual([m['id'] for m in memories], [mem1['archived_memory_id']])
        self.assertIn('矛盾复盘', memories[0]['content'])

    def test_delete_unshared_review_removes_row(self):
        self.enable_guard_both()
        rev = self.post('reviews/generate', self.a, {'trigger_source': 'manual'})
        del_res = self.post(f"reviews/{rev['id']}/delete", self.a)
        self.assertEqual(del_res['mode'], 'removed')
        self.get(f"reviews/{rev['id']}", self.a, status=404)


if __name__ == '__main__':
    unittest.main()
