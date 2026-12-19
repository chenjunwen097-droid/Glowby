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
} from '../src/state/guardReview';

describe('Conflict review detail UI, pure-RN chart & ADR-0005 band contract', () => {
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
          { id: 'pt-1', seq: 0, offset_sec: 0, band: 'heated', tension_deg: null, pin_type: 'peak', pin_label: '情绪顶峰', emotion_tags: ['焦急'], summary_text: '节奏偏快', ai_action_text: null, doll_light_state: 'miss', duration_hint_sec: 120 },
        ],
        my_perspective: [{ id: 'pm-1', seq: 0, offset_sec: 0, band: 'heated', tension_deg: null, pin_type: null, pin_label: null, emotion_tags: [], summary_text: null, ai_action_text: null, doll_light_state: 'miss', duration_hint_sec: null }],
        partner_perspective: [{ id: 'pp-1', seq: 0, offset_sec: 0, band: 'calm', tension_deg: null, pin_type: null, pin_label: null, emotion_tags: [], summary_text: null, ai_action_text: null, doll_light_state: 'presleep', duration_hint_sec: null }],
      },
      effectiveness: {
        cooldown_label: '明显降温',
        cooldown_delta_deg: null,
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

    const unlocked = mapApiConflictReview({
      ...baseRaw,
      visibility: 'shared',
      share: { status: 'accepted', role: 'invitee', can_view_dual_series: true },
    });
    expect(canUnlockDualPerspective(unlocked)).toBe(true);
    expect(unlocked.series?.myPerspective).toHaveLength(1);
    expect(unlocked.series?.partnerPerspective).toHaveLength(1);
  });

  test('seed detail strictly follows ADR-0005 Option A (zero numeric scores/degrees)', () => {
    const [seed] = createInitialConflictReviewDetails(Date.UTC(2026, 11, 19, 9, 0, 0));
    expect(seed.tensionMode).toBe('band');
    expect(seed.effectiveness?.cooldownDeltaDeg).toBeNull();
    expect(seed.series?.combined.every((pt) => pt.tensionDeg === null)).toBe(true);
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
  });

  test('TensionCurveChart uses pure RN View + LinearGradient with zero react-native-svg dependency', () => {
    const chartSrc = readFileSync(
      join(__dirname, '..', 'src/components/review/TensionCurveChart.tsx'),
      'utf8',
    );
    expect(chartSrc).not.toMatch(/from\s+['"]react-native-svg['"]/);
    expect(chartSrc).toContain('LinearGradient');
    expect(chartSrc).toContain('综合张力曲线');
    expect(chartSrc).toContain('各自视角曲线');
    expect(chartSrc).toContain('情绪顶峰');
    expect(chartSrc).toContain('AI 介入');
    expect(chartSrc).toContain('转折点');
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

  test('review/[id].tsx uses opaque modals and links to bilateral mediation', () => {
    const screenSrc = readFileSync(
      join(__dirname, '..', 'app/review/[id].tsx'),
      'utf8',
    );
    expect(screenSrc).toContain('overlayOpaqueBg');
    expect(screenSrc).toContain('邀请对方共同查看');
    expect(screenSrc).toContain('确认删除');
    expect(screenSrc).toContain('/mediation?mode=bilateral');
    expect(screenSrc).toContain('不展示争吵原话');
  });
});
