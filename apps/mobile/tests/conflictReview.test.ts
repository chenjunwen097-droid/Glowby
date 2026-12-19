import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from '@jest/globals';
import { mapApiConflictReview } from '../src/contracts/conflictReview';
import {
  REVIEW_BAND_LABELS,
  REVIEW_FEEDBACK_LABELS,
  REVIEW_TRIGGER_LABELS,
  canUnlockDualPerspective,
  createInitialConflictReviewDetails,
  formatDurationLabel,
  formatOffsetLabel,
  getBandYRatio,
  getReviewPinAccent,
  getReviewShareBadgeLabel,
} from '../src/state/guardReview';

describe('Conflict review detail UI, pure-RN chart & strict ADR-0005 band contract', () => {
  test('maps API payload fail-closed: dual perspective stays null unless mutually accepted', () => {
    const baseRaw = {
      id: 'rev-1',
      evaluation_id: null,
      created_at: 1797673200,
      expires_at: 1800265200,
      window_start_at: 1797670800,
      window_end_at: 1797672600,
      duration_sec: 1800,
      trigger_source: 'doll_tap_pause',
      visibility: 'private',
      share: { status: 'pending', role: 'owner', can_view_dual_series: false },
      sufficient_evidence: true,
      evidence_counts: { rounds: 6, my_count: 4, partner_count: 4, substantial: 5 },
      evidence_gap_reasons: [],
      tension_mode: 'band',
      peak_band: 'heated',
      summary_text: '本次对话明显降温。',
      series: {
        combined: [
          {
            id: 'pt-1',
            seq: 0,
            offset_sec: 0,
            band: 'heated',
            pin_type: 'peak',
            pin_label: '情绪顶峰',
            emotion_tags: ['焦急'],
            summary_text: '节奏偏快',
            ai_action_text: null,
            doll_light_state: 'miss',
            duration_hint_sec: 120,
          },
        ],
        my_perspective: [
          {
            id: 'pm-1',
            seq: 0,
            offset_sec: 0,
            band: 'heated',
            pin_type: null,
            pin_label: null,
            emotion_tags: [],
            summary_text: null,
            ai_action_text: null,
            doll_light_state: 'miss',
            duration_hint_sec: null,
          },
        ],
        partner_perspective: [
          {
            id: 'pp-1',
            seq: 0,
            offset_sec: 0,
            band: 'calm',
            pin_type: null,
            pin_label: null,
            emotion_tags: [],
            summary_text: null,
            ai_action_text: null,
            doll_light_state: 'presleep',
            duration_hint_sec: null,
          },
        ],
      },
      effectiveness: {
        cooldown_label: '明显降温',
        recovery_minutes: 12,
        guidance_offered_count: 3,
        guidance_accepted_count: 2,
        what_worked: ['及时触发暂停'],
        missed_items: ['首次引导偏生硬'],
      },
      review_card: null,
      my_feedback: 'helpful',
      archived_memory_id: null,
    };

    const locked = mapApiConflictReview(baseRaw);
    expect(locked.tensionMode).toBe('band');
    expect(locked.series?.myPerspective).toBeNull();
    expect(locked.series?.partnerPerspective).toBeNull();
    expect(canUnlockDualPerspective(locked)).toBe(false);
    expect(getReviewShareBadgeLabel(locked)).toBe('待对方确认');

    const unlocked = mapApiConflictReview({
      ...baseRaw,
      visibility: 'shared',
      share: { status: 'accepted', role: 'invitee', can_view_dual_series: true },
    });
    expect(canUnlockDualPerspective(unlocked)).toBe(true);
    expect(getReviewShareBadgeLabel(unlocked)).toBe('双方共同查看');
    expect(unlocked.series?.myPerspective).toHaveLength(1);
    expect(unlocked.series?.partnerPerspective).toHaveLength(1);
  });

  test('seed detail strictly follows ADR-0005 Option A (zero numeric score/degree fields)', () => {
    const [seed] = createInitialConflictReviewDetails(Date.UTC(2026, 11, 19, 9, 0, 0));
    expect(seed.tensionMode).toBe('band');
    expect('cooldownDeltaDeg' in (seed.effectiveness ?? {})).toBe(false);
    expect(seed.series?.combined.every((pt) => !('tensionDeg' in pt))).toBe(true);
    expect(getBandYRatio('heated')).toBeLessThan(getBandYRatio('fluctuating'));
    expect(getBandYRatio('fluctuating')).toBeLessThan(getBandYRatio('calm'));
    expect(REVIEW_BAND_LABELS.calm).toBe('平静');
    expect(REVIEW_BAND_LABELS.fluctuating).toBe('起伏');
    expect(REVIEW_BAND_LABELS.heated).toBe('高热');
    expect(REVIEW_TRIGGER_LABELS.doll_tap_pause).toBe('玩偶轻拍触发暂停');
    expect(REVIEW_FEEDBACK_LABELS.intrusive).toBe('反而被打扰');
    expect(formatOffsetLabel(0)).toBe('开始');
    expect(formatOffsetLabel(600)).toBe('+10m');
    expect(formatDurationLabel(1080)).toBe('约 18 分钟');
    expect(getReviewPinAccent({ pinType: 'peak', dollLightState: 'miss' })).toBe('#FF7B6B');
    expect(getReviewPinAccent({ pinType: 'ai_intervention', dollLightState: 'sleep' })).toBeTruthy();
  });

  test('TensionCurveChart uses pure RN View + LinearGradient and shared getReviewPinAccent', () => {
    const chartSrc = readFileSync(
      join(__dirname, '..', 'src/components/review/TensionCurveChart.tsx'),
      'utf8',
    );
    expect(chartSrc).not.toMatch(/from\s+['"]react-native-svg['"]/);
    expect(chartSrc).toContain('LinearGradient');
    expect(chartSrc).toContain('getReviewPinAccent');
    expect(chartSrc).toContain('综合张力曲线');
    expect(chartSrc).toContain('各自视角曲线');
  });

  test('reviewClient deletes via POST /api/v1/reviews/{id}/delete aligned with status-cards style', () => {
    const clientSrc = readFileSync(
      join(__dirname, '..', 'src/services/reviewClient.ts'),
      'utf8',
    );
    expect(clientSrc).toContain('/api/v1/reviews/${encodeURIComponent(reviewId)}/delete');
    expect(clientSrc).toContain("method: 'POST'");
    expect(clientSrc).not.toContain("method: 'DELETE'");
  });

  test('GuardReviewProvider generates via reviewClient and handles WS share invite', () => {
    const providerSrc = readFileSync(
      join(__dirname, '..', 'src/providers/GuardReviewProvider.tsx'),
      'utf8',
    );
    expect(providerSrc).toContain("envelope.type === 'review.share_invited'");
    expect(providerSrc).toContain('declineReviewShare');
    // Generation is a real backend call (AUDIT-02), not a local template.
    expect(providerSrc).toContain('bundle.reviews.generateReview');
    expect(providerSrc).toContain(
      'setRealReviewDetails((prev) => [detail, ...prev.filter((i) => i.id !== detail.id)])',
    );
  });

  test('review/[id].tsx renders share badge, paused notice, 1.8s highlight clear, and opaque modals', () => {
    const screenSrc = readFileSync(
      join(__dirname, '..', 'app/review/[id].tsx'),
      'utf8',
    );
    expect(screenSrc).toContain('getReviewShareBadgeLabel(review)');
    expect(screenSrc).toContain('沟通守护已暂停');
    expect(screenSrc).toContain('timelineListYRef');
    expect(screenSrc).toContain('1800');
    expect(screenSrc).toContain('当前进度：回合');
    expect(screenSrc).toContain('overlayOpaqueBg');
    expect(screenSrc).toContain('/mediation?mode=bilateral');
  });
});
