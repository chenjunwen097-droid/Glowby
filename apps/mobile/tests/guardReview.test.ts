import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from '@jest/globals';
import {
  buildNeutralGuardPauseNotice,
  createInitialConflictOverlayState,
  createInitialGuardReviewSeed,
  deriveGuardStatus,
  evaluateEvidenceGate,
  reduceConflictOverlay,
  reducePreferences,
  RELATIONSHIP_STATE_LABELS,
  validatePreferenceInput,
  type PersonalPreference,
  type RelationshipEvaluation,
} from '../src/state/guardReview';

describe('Communication guard dual-consent (spec §2.3.6)', () => {
  test('activates only when paired and both sides consented', () => {
    expect(
      deriveGuardStatus({ isPaired: false, myConsentAt: '2026-12-19T00:00:00Z', partnerConsentAt: '2026-12-19T00:00:00Z' }),
    ).toBe('unpaired');
    expect(
      deriveGuardStatus({ isPaired: true, myConsentAt: null, partnerConsentAt: null }),
    ).toBe('off');
    expect(
      deriveGuardStatus({ isPaired: true, myConsentAt: '2026-12-19T00:00:00Z', partnerConsentAt: null }),
    ).toBe('waiting_partner');
    expect(
      deriveGuardStatus({ isPaired: true, myConsentAt: null, partnerConsentAt: '2026-12-19T00:00:00Z' }),
    ).toBe('off');
    expect(
      deriveGuardStatus({ isPaired: true, myConsentAt: '2026-12-19T00:00:00Z', partnerConsentAt: '2026-12-19T00:01:00Z' }),
    ).toBe('active');
  });

  test('neutral pause notice never exposes who or why', () => {
    const notice = buildNeutralGuardPauseNotice();
    expect(notice).toContain('沟通守护已暂停');
    expect(notice).not.toMatch(/原因|拒绝|监视|不想/);
  });
});

describe('Sufficient-evidence gate (ADR-0005)', () => {
  test('passes only at exact boundary thresholds within 7 days', () => {
    expect(
      evaluateEvidenceGate({
        windowDays: 7,
        bidirectionalTurns: 5,
        myContributions: 2,
        partnerContributions: 2,
        substantiveContributions: 3,
      }),
    ).toEqual({ sufficient: true, gapReasons: [] });
  });

  test('reports honest gap reasons when any criterion falls short', () => {
    const result = evaluateEvidenceGate({
      windowDays: 7,
      bidirectionalTurns: 3,
      myContributions: 2,
      partnerContributions: 1,
      substantiveContributions: 2,
    });
    expect(result.sufficient).toBe(false);
    expect(result.gapReasons.length).toBe(3);
  });
});

describe('ConflictFloatingOverlay state machine (spec §2.4, ADR-0003)', () => {
  test('shows prompt for authorized conflict event and never for Safety / high_risk events', () => {
    const s0 = createInitialConflictOverlayState();

    // ADR-0003: strict isolation for Safety Events
    const afterSafety = reduceConflictOverlay(s0, {
      type: 'RECEIVE_PROMPT',
      evaluationId: 'eval-safety-1',
      state: 'high_risk',
      isSafetyEvent: true,
      partnerName: '阿宁',
      summary: '高风险事件绝不能触发双边悬浮窗',
    });
    expect(afterSafety.activePrompt).toBeNull();

    // Normal high_risk without explicit flag must also fail closed
    const afterHighRisk = reduceConflictOverlay(s0, {
      type: 'RECEIVE_PROMPT',
      evaluationId: 'eval-hr-1',
      state: 'high_risk',
      partnerName: '阿宁',
      summary: 'high risk must not trigger conflict overlay',
    });
    expect(afterHighRisk.activePrompt).toBeNull();

    // Normal/warning/conflict valid prompt shows overlay
    const afterConflict = reduceConflictOverlay(s0, {
      type: 'RECEIVE_PROMPT',
      evaluationId: 'eval-101',
      state: 'conflict',
      partnerName: '阿宁',
      summary: '刚刚对话有些紧绷，要不要一起慢下来聊聊？',
    });
    expect(afterConflict.activePrompt).not.toBeNull();
    expect(afterConflict.activePrompt?.evaluationId).toBe('eval-101');
    expect(afterConflict.activePrompt?.primaryCta).toBe('进入双边沟通');
    expect(afterConflict.activePrompt?.partnerInvited).toBe(false);
  });

  test('upgrades copy live when partner enters mediation first', () => {
    let state = createInitialConflictOverlayState();
    state = reduceConflictOverlay(state, {
      type: 'RECEIVE_PROMPT',
      evaluationId: 'eval-202',
      state: 'warning',
      partnerName: '阿宁',
      summary: '有点小摩擦',
    });
    state = reduceConflictOverlay(state, {
      type: 'PARTNER_INVITED_MEDIATION',
      evaluationId: 'eval-202',
      partnerName: '阿宁',
    });
    expect(state.activePrompt?.partnerInvited).toBe(true);
    expect(state.activePrompt?.headline).toBe('阿宁 已进入双边沟通，等你一起');
    expect(state.activePrompt?.primaryCta).toBe('立即加入');
  });

  test('dismiss records evaluationId cooldown and suppresses repeat prompts for that cycle', () => {
    let state = createInitialConflictOverlayState();
    state = reduceConflictOverlay(state, {
      type: 'RECEIVE_PROMPT',
      evaluationId: 'eval-303',
      state: 'conflict',
      partnerName: '阿宁',
      summary: '紧绷提示',
    });
    state = reduceConflictOverlay(state, { type: 'DISMISS' });
    expect(state.activePrompt).toBeNull();
    expect(state.dismissedEvaluationIds).toContain('eval-303');

    const replay = reduceConflictOverlay(state, {
      type: 'RECEIVE_PROMPT',
      evaluationId: 'eval-303',
      state: 'conflict',
      partnerName: '阿宁',
      summary: '同一周期重复推送',
    });
    expect(replay.activePrompt).toBeNull();

    // Partner inviting on dismissed cycle also respects cooldown
    const replayInvite = reduceConflictOverlay(state, {
      type: 'PARTNER_INVITED_MEDIATION',
      evaluationId: 'eval-303',
      partnerName: '阿宁',
    });
    expect(replayInvite.activePrompt).toBeNull();

    // A new evaluation cycle CAN appear
    const nextEval = reduceConflictOverlay(state, {
      type: 'RECEIVE_PROMPT',
      evaluationId: 'eval-304',
      state: 'warning',
      partnerName: '阿宁',
      summary: '新的周期提示',
    });
    expect(nextEval.activePrompt?.evaluationId).toBe('eval-304');
  });

  test('clears active overlay immediately when communication guard is paused', () => {
    let state = createInitialConflictOverlayState();
    state = reduceConflictOverlay(state, {
      type: 'RECEIVE_PROMPT',
      evaluationId: 'eval-404',
      state: 'conflict',
      partnerName: '阿宁',
      summary: '紧绷提示',
    });
    state = reduceConflictOverlay(state, { type: 'GUARD_PAUSED' });
    expect(state.activePrompt).toBeNull();
  });
});

describe('Personal preferences CRUD & caps (spec §3.3.3)', () => {
  test('validates length (<=240), trims, enforces 15-item cap, and supports add/update/delete/clear', () => {
    expect(validatePreferenceInput('   ').ok).toBe(false);
    expect(validatePreferenceInput('字'.repeat(241)).ok).toBe(false);
    expect(validatePreferenceInput('  需要一点缓冲时间  ')).toEqual({
      ok: true,
      summary: '需要一点缓冲时间',
    });

    const nowMs = Date.parse('2026-12-19T08:00:00+08:00');
    let list: PersonalPreference[] = [];
    for (let i = 0; i < 16; i += 1) {
      const res = reducePreferences(list, {
        type: 'ADD',
        id: `p-${i}`,
        category: 'communication_preference',
        summary: `偏好 ${i}`,
        nowMs,
      });
      list = res.items;
      if (i === 15) {
        expect(res.error).toContain('15');
      }
    }
    expect(list).toHaveLength(15);

    const updated = reducePreferences(list, {
      type: 'UPDATE',
      id: 'p-0',
      category: 'soothing_style',
      summary: '先抱一下再说理',
    });
    const updatedItem = updated.items.find((i) => i.id === 'p-0');
    expect(updatedItem?.category).toBe('soothing_style');
    expect(updatedItem?.summary).toBe('先抱一下再说理');

    const deleted = reducePreferences(updated.items, { type: 'DELETE', id: 'p-0' });
    expect(deleted.items).toHaveLength(14);

    const cleared = reducePreferences(deleted.items, { type: 'CLEAR_ALL' });
    expect(cleared.items).toHaveLength(0);
  });

  test('relationship evaluations expose discrete labels only (no numeric scores)', () => {
    const sample: RelationshipEvaluation = {
      id: 'ev-1',
      state: 'warning',
      windowLabel: '近 7 天',
      summary: '本周有两次表达节奏略快，双方都在意对方感受。',
      createdAt: '2026-12-19T08:00:00+08:00',
    };
    expect(RELATIONSHIP_STATE_LABELS[sample.state]).toBe('留意');
    expect(Object.keys(sample)).not.toEqual(expect.arrayContaining(['score', 'percentage', 'intimacyScore']));
  });
});

describe('FE-13 wiring & redline contracts', () => {
  const readApp = (rel: string) => readFileSync(join(__dirname, '..', rel), 'utf8');

  test('ConflictFloatingOverlay is non-modal, opaque, and mounted via root ConflictOverlaySlot', () => {
    const overlay = readApp('src/components/ConflictFloatingOverlay.tsx');
    expect(overlay).toContain('pointerEvents="box-none"');
    expect(overlay).toContain('tokens.overlayOpaqueBg');
    const slot = readApp('src/providers/ConflictOverlaySlot.tsx');
    expect(slot).toContain('<ConflictFloatingOverlay />');
  });

  test('messages and profile wire live FE-13 routes with no placeholder text', () => {
    const messages = readApp('app/(tabs)/messages.tsx');
    expect(messages).toContain("router.push('/review' as never)");
    expect(messages).toContain("router.push('/relationship-profile' as never)");
    expect(messages).not.toContain('将在 FE-13 接入');

    const profile = readApp('app/(tabs)/profile.tsx');
    expect(profile).toContain("router.push('/profile/mamai-settings' as never)");
    expect(profile).not.toContain('将在 FE-13 接入');
  });

  test('account reset clears active prompt and dismissed cooldown so nothing leaks to the next account', () => {
    let state = createInitialConflictOverlayState();
    state = reduceConflictOverlay(state, {
      type: 'RECEIVE_PROMPT',
      evaluationId: 'eval-acct-a',
      state: 'conflict',
      partnerName: '阿宁',
      summary: '旧账号的紧绷提示',
    });
    state = reduceConflictOverlay(state, { type: 'DISMISS' });
    state = reduceConflictOverlay(state, {
      type: 'RECEIVE_PROMPT',
      evaluationId: 'eval-acct-a2',
      state: 'warning',
      partnerName: '阿宁',
      summary: '旧账号未处理的提示',
    });
    expect(state.activePrompt?.evaluationId).toBe('eval-acct-a2');
    expect(state.dismissedEvaluationIds).toContain('eval-acct-a');

    // Sign-out / account switch: full reset, unlike GUARD_PAUSED which keeps cooldown.
    const reset = reduceConflictOverlay(state, { type: 'RESET' });
    expect(reset.activePrompt).toBeNull();
    expect(reset.dismissedEvaluationIds).toEqual([]);

    // The next account must not be suppressed by the previous account's dismissal.
    const nextAccount = reduceConflictOverlay(reset, {
      type: 'RECEIVE_PROMPT',
      evaluationId: 'eval-acct-a',
      state: 'conflict',
      partnerName: '小满',
      summary: '新账号自己的提示',
    });
    expect(nextAccount.activePrompt?.evaluationId).toBe('eval-acct-a');

    // ADR-0003 Safety isolation still holds after a reset.
    const safety = reduceConflictOverlay(reset, {
      type: 'RECEIVE_PROMPT',
      evaluationId: 'eval-safety-after-reset',
      state: 'high_risk',
      isSafetyEvent: true,
      partnerName: '小满',
      summary: '安全事件绝不能触发双边悬浮窗',
    });
    expect(safety.activePrompt).toBeNull();
  });

  test('provider resets account-scoped guard/review state on sign-out or account switch', () => {
    const provider = readApp('src/providers/GuardReviewProvider.tsx');
    // Reset is keyed on the auth identity (user id), covering logout (id -> undefined).
    expect(provider).toContain('}, [user?.id]);');
    // Every account-scoped slice returns to an empty / neutral default;
    // seed data is guest-example only and never re-enters account state.
    expect(provider).toContain('setRealPreferences([])');
    expect(provider).toContain('setRealReviewDetails([])');
    expect(provider).not.toContain('freshSeed');
    expect(provider).toContain('setPreferenceError(null)');
    expect(provider).toContain('setGuardNotice(null)');
    expect(provider).toContain("dispatchOverlay({ type: 'RESET' })");
    // Vocal-emotion toggle must not stay on for guest / next account after logout.
    expect(provider).toContain('setVocalEmotionEnabled(user?.vocalEmotionEnabled ?? false)');
  });

  test('provider drops realtime envelopes captured under a previous account generation', () => {
    const provider = readApp('src/providers/GuardReviewProvider.tsx');
    expect(provider).toContain('accountGenerationRef');
    expect(provider).toContain('generation !== accountGenerationRef.current');
  });

  test('seed evaluations contain zero numeric scores or vocal emotion tags', () => {
    const seed = createInitialGuardReviewSeed(Date.parse('2026-12-19T08:00:00+08:00'));
    for (const ev of seed.evaluations) {
      expect(ev.summary).not.toMatch(/\d+%/);
      expect(ev.summary).not.toMatch(/声学|音调|愤怒标签|情绪标签/);
      expect(Object.keys(ev)).not.toEqual(
        expect.arrayContaining(['score', 'percentage', 'vocalEmotion', 'emotionTag']),
      );
    }
  });
});
