/**
 * Pure domain state & rules for FE-13 (`#22`):
 * - Dual-consent Communication Guard (spec §2.3.6)
 * - Personal Preferences CRUD with caps & 60-day TTL (spec §3.3.3)
 * - Discrete Relationship Stage Evaluations — ZERO numeric scores (ADR-0005)
 * - Sufficient-Evidence Gate for bilateral Conflict Reviews (ADR-0005)
 * - Global ConflictFloatingOverlay state machine with strict Safety Event bypass (spec §2.4, ADR-0003)
 */

import type {
  ConflictReviewDetailDto,
  ReviewBand,
  ReviewCurvePoint,
  ReviewFeedbackRating,
  ReviewPinType,
  ReviewTriggerSource,
} from '../contracts/conflictReview';
import { DOLL_LIGHT_COLORS } from '../theme/tokens';

export type GuardStatus = 'unpaired' | 'off' | 'waiting_partner' | 'active';

export type RelationshipDiscreteState = 'normal' | 'warning' | 'conflict' | 'high_risk';

export const RELATIONSHIP_STATE_LABELS: Record<RelationshipDiscreteState, string> = {
  normal: '平稳',
  warning: '留意',
  conflict: '紧绷',
  high_risk: '需关注',
};

export const GUARD_STATUS_LABELS: Record<GuardStatus, string> = {
  unpaired: '需先配对',
  off: '未开启',
  waiting_partner: '待伴侣同意',
  // AUDIT-02 (#61): consent is server-backed (setMonitoringConsent + partner
  // consent in the relationship payload), so mutual consent really is in effect.
  active: '已生效',
};

export type PreferenceCategory =
  | 'communication_preference'
  | 'emotional_trigger'
  | 'soothing_style';

export const PREFERENCE_CATEGORY_LABELS: Record<PreferenceCategory, string> = {
  communication_preference: '沟通偏好',
  emotional_trigger: '情绪触发点',
  soothing_style: '安抚方式',
};

export const PREFERENCE_MAX_COUNT = 15;
export const PREFERENCE_MAX_LENGTH = 240;
export const PREFERENCE_TTL_MS = 60 * 24 * 60 * 60 * 1000;

export interface PersonalPreference {
  id: string;
  category: PreferenceCategory;
  summary: string;
  createdAt: string;
  expiresAt: string;
}

export interface RelationshipEvaluation {
  id: string;
  state: RelationshipDiscreteState;
  windowLabel: string;
  summary: string;
  createdAt: string;
}

export interface ConflictReviewCard {
  id: string;
  evaluationId: string;
  createdAt: string;
  sufficientEvidence: boolean;
  evidenceGapReasons: string[];
  myPerspective?: {
    feeling: string;
    need: string;
  };
  partnerPerspective?: {
    possibleView: string;
    uncertaintyNote: string;
  };
  misunderstandingPoint?: string;
  icebreakers?: string[];
}

export interface EvidenceCounts {
  windowDays: number;
  bidirectionalTurns: number;
  myContributions: number;
  partnerContributions: number;
  substantiveContributions: number;
}

export const EVIDENCE_GATE_THRESHOLDS = {
  windowDays: 7,
  minBidirectionalTurns: 5,
  minContributionsPerSide: 2,
  minSubstantiveContributions: 3,
} as const;

export function deriveGuardStatus(input: {
  isPaired: boolean;
  myConsentAt: string | null;
  partnerConsentAt: string | null;
}): GuardStatus {
  if (!input.isPaired) return 'unpaired';
  if (!input.myConsentAt) return 'off';
  if (!input.partnerConsentAt) return 'waiting_partner';
  return 'active';
}

/**
 * Neutral pause notice shown when either side disables Communication Guard.
 * Never exposes who or why (`spec.md` §2.3.6).
 */
export function buildNeutralGuardPauseNotice(): string {
  return '沟通守护已暂停，需双方同时开启后才会继续评估与悬浮提醒。';
}

/**
 * ADR-0005 sufficient-evidence gate for dual-perspective conflict reviews.
 */
export function evaluateEvidenceGate(counts: EvidenceCounts): {
  sufficient: boolean;
  gapReasons: string[];
} {
  const gapReasons: string[] = [];
  if (counts.windowDays > EVIDENCE_GATE_THRESHOLDS.windowDays) {
    gapReasons.push(`已授权对话窗口需在 ${EVIDENCE_GATE_THRESHOLDS.windowDays} 天内`);
  }
  if (counts.bidirectionalTurns < EVIDENCE_GATE_THRESHOLDS.minBidirectionalTurns) {
    gapReasons.push(
      `有效双向回合不足（当前 ${counts.bidirectionalTurns}/${EVIDENCE_GATE_THRESHOLDS.minBidirectionalTurns}）`,
    );
  }
  if (
    counts.myContributions < EVIDENCE_GATE_THRESHOLDS.minContributionsPerSide ||
    counts.partnerContributions < EVIDENCE_GATE_THRESHOLDS.minContributionsPerSide
  ) {
    gapReasons.push(
      `双方各自可分析表达需 ≥ ${EVIDENCE_GATE_THRESHOLDS.minContributionsPerSide} 条（当前我方 ${counts.myContributions} / 对方 ${counts.partnerContributions}）`,
    );
  }
  if (counts.substantiveContributions < EVIDENCE_GATE_THRESHOLDS.minSubstantiveContributions) {
    gapReasons.push(
      `实质表达条目不足（当前 ${counts.substantiveContributions}/${EVIDENCE_GATE_THRESHOLDS.minSubstantiveContributions}）`,
    );
  }
  return { sufficient: gapReasons.length === 0, gapReasons };
}

export function validatePreferenceInput(raw: string):
  | { ok: true; summary: string }
  | { ok: false; error: string } {
  const summary = raw.trim();
  if (!summary) {
    return { ok: false, error: '请先写下你的个人沟通偏好内容。' };
  }
  if (summary.length > PREFERENCE_MAX_LENGTH) {
    return { ok: false, error: `单条偏好最多 ${PREFERENCE_MAX_LENGTH} 字。` };
  }
  return { ok: true, summary };
}

export type PreferencesAction =
  | {
      type: 'ADD';
      id: string;
      category: PreferenceCategory;
      summary: string;
      nowMs: number;
    }
  | {
      type: 'UPDATE';
      id: string;
      category: PreferenceCategory;
      summary: string;
    }
  | { type: 'DELETE'; id: string }
  | { type: 'CLEAR_ALL' };

export function reducePreferences(
  items: PersonalPreference[],
  action: PreferencesAction,
): { items: PersonalPreference[]; error: string | null } {
  switch (action.type) {
    case 'ADD': {
      if (items.length >= PREFERENCE_MAX_COUNT) {
        return {
          items,
          error: `个人沟通偏好最多保留 ${PREFERENCE_MAX_COUNT} 条，可先精简旧条目。`,
        };
      }
      const checked = validatePreferenceInput(action.summary);
      if (!checked.ok) {
        return { items, error: checked.error };
      }
      const next: PersonalPreference = {
        id: action.id,
        category: action.category,
        summary: checked.summary,
        createdAt: new Date(action.nowMs).toISOString(),
        expiresAt: new Date(action.nowMs + PREFERENCE_TTL_MS).toISOString(),
      };
      return { items: [next, ...items], error: null };
    }
    case 'UPDATE': {
      const checked = validatePreferenceInput(action.summary);
      if (!checked.ok) {
        return { items, error: checked.error };
      }
      return {
        items: items.map((item) =>
          item.id === action.id
            ? { ...item, category: action.category, summary: checked.summary }
            : item,
        ),
        error: null,
      };
    }
    case 'DELETE':
      return { items: items.filter((item) => item.id !== action.id), error: null };
    case 'CLEAR_ALL':
      return { items: [], error: null };
  }
}

export interface ConflictOverlayPrompt {
  evaluationId: string;
  headline: string;
  summary: string;
  primaryCta: '进入双边沟通' | '立即加入';
  partnerInvited: boolean;
}

export interface ConflictOverlayState {
  activePrompt: ConflictOverlayPrompt | null;
  dismissedEvaluationIds: string[];
}

export type ConflictOverlayAction =
  | {
      type: 'RECEIVE_PROMPT';
      evaluationId: string;
      state: RelationshipDiscreteState;
      summary: string;
      partnerName: string;
      isSafetyEvent?: boolean;
    }
  | {
      type: 'PARTNER_INVITED_MEDIATION';
      evaluationId: string;
      partnerName: string;
    }
  | { type: 'DISMISS' }
  | { type: 'ENTER_MEDIATION' }
  | { type: 'GUARD_PAUSED' }
  | { type: 'RESET' };

export function createInitialConflictOverlayState(): ConflictOverlayState {
  return {
    activePrompt: null,
    dismissedEvaluationIds: [],
  };
}

/**
 * Pure state machine for the global non-modal ConflictFloatingOverlay (`spec.md` §2.4).
 *
 * Fail-closed ADR-0003 guard: Safety Events and `high_risk` states are NEVER surfaced
 * in this bilateral overlay.
 */
export function reduceConflictOverlay(
  state: ConflictOverlayState,
  action: ConflictOverlayAction,
): ConflictOverlayState {
  switch (action.type) {
    case 'RECEIVE_PROMPT': {
      // ADR-0003 strict isolation: Safety Event or high_risk must NEVER trigger bilateral overlay.
      if (action.isSafetyEvent || action.state === 'high_risk') {
        return state;
      }
      if (action.state === 'normal') {
        return state;
      }
      if (state.dismissedEvaluationIds.includes(action.evaluationId)) {
        return state;
      }
      return {
        ...state,
        activePrompt: {
          evaluationId: action.evaluationId,
          headline: '麦麦轻轻提醒',
          summary: action.summary,
          primaryCta: '进入双边沟通',
          partnerInvited: false,
        },
      };
    }
    case 'PARTNER_INVITED_MEDIATION': {
      if (state.dismissedEvaluationIds.includes(action.evaluationId)) {
        return state;
      }
      const existingSummary =
        state.activePrompt?.evaluationId === action.evaluationId
          ? state.activePrompt.summary
          : '点一下即可回到同一张聊天流，慢慢把话说清楚。';
      return {
        ...state,
        activePrompt: {
          evaluationId: action.evaluationId,
          headline: `${action.partnerName} 已进入双边沟通，等你一起`,
          summary: existingSummary,
          primaryCta: '立即加入',
          partnerInvited: true,
        },
      };
    }
    case 'DISMISS': {
      if (!state.activePrompt) return state;
      const evaluationId = state.activePrompt.evaluationId;
      const dismissedEvaluationIds = state.dismissedEvaluationIds.includes(evaluationId)
        ? state.dismissedEvaluationIds
        : [...state.dismissedEvaluationIds, evaluationId];
      return {
        activePrompt: null,
        dismissedEvaluationIds,
      };
    }
    case 'ENTER_MEDIATION':
      return {
        ...state,
        activePrompt: null,
      };
    case 'GUARD_PAUSED':
      return {
        ...state,
        activePrompt: null,
      };
    case 'RESET':
      // Sign-out / account switch: unlike GUARD_PAUSED, also drop the dismissed
      // cooldown so the previous account's overlay history cannot leak into
      // (or suppress prompts for) the next account.
      return createInitialConflictOverlayState();
  }
}

export const REVIEW_BAND_LABELS: Record<ReviewBand, string> = {
  calm: '平静',
  fluctuating: '起伏',
  heated: '高热',
};

export const REVIEW_TRIGGER_LABELS: Record<ReviewTriggerSource, string> = {
  doll_tap_pause: '玩偶轻拍触发暂停',
  guard_prompt: '沟通守护提醒',
  manual: '手动发起复盘',
};

export const REVIEW_PIN_LABELS: Record<ReviewPinType, string> = {
  peak: '情绪顶峰',
  ai_intervention: 'AI 介入点',
  turning_point: '关键转折点',
};

export const REVIEW_FEEDBACK_LABELS: Record<ReviewFeedbackRating, string> = {
  helpful: '有帮助',
  neutral: '一般',
  intrusive: '反而被打扰',
};

/** Single source of truth for review pin accent color across chart & timeline cards. */
export function getReviewPinAccent(point: Pick<ReviewCurvePoint, 'pinType' | 'dollLightState'>): string {
  if (point.pinType === 'peak') return '#FF7B6B';
  if (point.pinType === 'ai_intervention') {
    return (point.dollLightState && DOLL_LIGHT_COLORS[point.dollLightState]) || DOLL_LIGHT_COLORS.home;
  }
  return DOLL_LIGHT_COLORS.out;
}

export function getReviewShareBadgeLabel(
  review: Pick<ConflictReviewDetailDto, 'visibility' | 'share'>,
): string {
  if (review.visibility === 'shared') return '双方共同查看';
  if (review.share.status === 'pending') {
    return review.share.role === 'owner' ? '待对方确认' : '对方邀请你查看';
  }
  return '仅自己可见';
}

/** Maps discrete ADR-0005 tension band to vertical ratio inside the chart (0 = top, 1 = bottom). */
export function getBandYRatio(band: ReviewBand): number {
  switch (band) {
    case 'heated':
      return 0.18;
    case 'fluctuating':
      return 0.5;
    case 'calm':
      return 0.82;
  }
}

export function canUnlockDualPerspective(review: Pick<ConflictReviewDetailDto, 'sufficientEvidence' | 'share'>): boolean {
  return review.sufficientEvidence && review.share.status === 'accepted' && review.share.canViewDualSeries;
}

export function formatOffsetLabel(offsetSec: number): string {
  const safe = Math.max(0, Math.round(offsetSec));
  const minutes = Math.floor(safe / 60);
  if (minutes === 0) return '开始';
  if (minutes < 60) return `+${minutes}m`;
  const hours = Math.floor(minutes / 60);
  const rem = minutes % 60;
  return rem === 0 ? `+${hours}h` : `+${hours}h${rem}m`;
}

export function formatDurationLabel(durationSec: number): string {
  const safe = Math.max(0, Math.round(durationSec));
  const minutes = Math.max(1, Math.round(safe / 60));
  if (minutes < 60) return `约 ${minutes} 分钟`;
  const hours = Math.floor(minutes / 60);
  const rem = minutes % 60;
  return rem === 0 ? `约 ${hours} 小时` : `约 ${hours} 小时 ${rem} 分钟`;
}

/** Derives the list card shown on `/review` from a backend review detail DTO. */
export function detailToReviewCard(detail: ConflictReviewDetailDto): ConflictReviewCard {
  return {
    id: detail.id,
    evaluationId: detail.evaluationId ?? '',
    createdAt: detail.createdAt,
    sufficientEvidence: detail.sufficientEvidence,
    evidenceGapReasons: detail.evidenceGapReasons,
    myPerspective: detail.reviewCard?.myPerspective ?? undefined,
    partnerPerspective: detail.reviewCard?.partnerPerspective ?? undefined,
    misunderstandingPoint: detail.reviewCard?.misunderstandingPoint ?? undefined,
    icebreakers: detail.reviewCard?.icebreakers,
  };
}

/**
 * Guest-sandbox example data ONLY (AUDIT-02): signed-in users must see their
 * real backend data or an honest empty state, never these seeds. Surfaces
 * that can render them for guests label them as 示例.
 */
export function createInitialConflictReviewDetails(nowMs: number = Date.now()): ConflictReviewDetailDto[] {
  const iso = (offsetMs: number) => new Date(nowMs + offsetMs).toISOString();
  const day = 24 * 60 * 60 * 1000;
  const startMs = nowMs - day;

  return [
    {
      id: 'rev-seed-1',
      evaluationId: 'eval-seed-3',
      createdAt: iso(-day),
      expiresAt: iso(29 * day),
      windowStartAt: new Date(startMs).toISOString(),
      windowEndAt: new Date(startMs + 18 * 60 * 1000).toISOString(),
      durationSec: 18 * 60,
      triggerSource: 'doll_tap_pause',
      visibility: 'private',
      share: {
        status: 'none',
        role: 'owner',
        canViewDualSeries: false,
      },
      sufficientEvidence: true,
      evidenceCounts: {
        rounds: 7,
        myCount: 5,
        partnerCount: 5,
        substantial: 6,
      },
      evidenceGapReasons: [],
      tensionMode: 'band',
      peakBand: 'heated',
      summaryText: '本次对话从高热紧绷逐渐回到平静，期间共出现 2 个关键转折点。',
      series: {
        combined: [
          {
            id: 'pt-seed-1',
            seq: 0,
            offsetSec: 0,
            band: 'calm',
            pinType: null,
            pinLabel: null,
            emotionTags: ['平静'],
            summaryText: null,
            aiActionText: null,
            dollLightState: 'home',
            durationHintSec: null,
          },
          {
            id: 'pt-seed-2',
            seq: 1,
            offsetSec: 240,
            band: 'fluctuating',
            pinType: null,
            pinLabel: null,
            emotionTags: ['起伏'],
            summaryText: null,
            aiActionText: null,
            dollLightState: 'home',
            durationHintSec: null,
          },
          {
            id: 'pt-seed-3',
            seq: 2,
            offsetSec: 420,
            band: 'heated',
            pinType: 'peak',
            pinLabel: '情绪顶峰',
            emotionTags: ['委屈', '焦急'],
            summaryText: '双方回复节奏加快，容易把“想被看见”听成“在指责”。',
            aiActionText: null,
            dollLightState: 'miss',
            durationHintSec: 180,
          },
          {
            id: 'pt-seed-4',
            seq: 3,
            offsetSec: 600,
            band: 'fluctuating',
            pinType: 'ai_intervention',
            pinLabel: '玩偶暂停提示',
            emotionTags: ['缓冲', '暂停'],
            summaryText: '通过玩偶轻拍触发暂停，双方暂缓回复并各自喘口气。',
            aiActionText: '切换柔和暖黄灯语，并建议先休息 5 分钟再继续表达感受。',
            dollLightState: 'sleep',
            durationHintSec: null,
          },
          {
            id: 'pt-seed-5',
            seq: 4,
            offsetSec: 900,
            band: 'calm',
            pinType: 'turning_point',
            pinLabel: '表达方式转换',
            emotionTags: ['缓和', '被听见'],
            summaryText: '从猜测对方的动机，转为直接说出自己此刻的需要。',
            aiActionText: '采纳了温和开场句建议，彼此确认仍站在同一边。',
            dollLightState: 'presleep',
            durationHintSec: null,
          },
          {
            id: 'pt-seed-6',
            seq: 5,
            offsetSec: 1080,
            band: 'calm',
            pinType: null,
            pinLabel: null,
            emotionTags: ['安心'],
            summaryText: null,
            aiActionText: null,
            dollLightState: 'out',
            durationHintSec: null,
          },
        ],
        myPerspective: null,
        partnerPerspective: null,
      },
      effectiveness: {
        cooldownLabel: '明显降温',
        recoveryMinutes: 12,
        guidanceOfferedCount: 3,
        guidanceAcceptedCount: 2,
        whatWorked: [
          '在情绪顶峰附近及时触发暂停提示，打断了持续升级。',
          '用试探性提问帮一方理清“不是生气，而是担心被忽略”。',
        ],
        missedItems: ['第 1 次引导切入略显生硬，被跳过未采纳。'],
      },
      reviewCard: {
        myPerspective: {
          feeling: '有些委屈和焦急，担心自己的在意没有被接住。',
          need: '需要被明确确认“我们站在同一边”，而不是立刻被讲道理打断。',
        },
        partnerPerspective: {
          possibleView: '可能并不是不在意，而是在疲惫或匆忙时急着给出方案，想尽快让问题结束。',
          uncertaintyNote: '基于已授权对话的温和推测，并非定论，建议直接和 TA 轻声确认。',
        },
        misunderstandingPoint: '一方在表达“想被看见”，另一方可能误解为“在催促立刻解决”。',
        icebreakers: [
          '刚才我其实不是想指责你，只是有点想确认我们还在同一边。',
          '等你有空的时候，能不能先听我慢慢说完感受，我们再一起想办法？',
        ],
      },
      myFeedback: null,
      archivedMemoryId: null,
    },
  ];
}

export function createInitialGuardReviewSeed(nowMs: number = Date.now()): {
  preferences: PersonalPreference[];
  evaluations: RelationshipEvaluation[];
  reviews: ConflictReviewCard[];
} {
  const iso = (offsetMs: number) => new Date(nowMs + offsetMs).toISOString();
  const day = 24 * 60 * 60 * 1000;

  return {
    preferences: [
      {
        id: 'pref-seed-1',
        category: 'communication_preference',
        summary: '情绪上头时先听我把感受说完，再一起讨论解决办法。',
        createdAt: iso(-5 * day),
        expiresAt: iso(55 * day),
      },
      {
        id: 'pref-seed-2',
        category: 'emotional_trigger',
        summary: '长时间未回且没有简单报备时，容易往不好的方向猜测。',
        createdAt: iso(-3 * day),
        expiresAt: iso(57 * day),
      },
      {
        id: 'pref-seed-3',
        category: 'soothing_style',
        summary: '一句轻声的确认（例如“我在听，不急”）就能让我很快平静下来。',
        createdAt: iso(-2 * day),
        expiresAt: iso(58 * day),
      },
    ],
    evaluations: [
      {
        id: 'eval-seed-3',
        state: 'warning',
        windowLabel: '近 7 天',
        summary: '节奏偏快的时候容易漏听对方的底层期待，双方都还在努力靠近彼此。',
        createdAt: iso(-1 * day),
      },
      {
        id: 'eval-seed-2',
        state: 'normal',
        windowLabel: '近 14 天',
        summary: '日常互动整体松弛自然，分享生活琐事和相互确认的频率稳定。',
        createdAt: iso(-8 * day),
      },
      {
        id: 'eval-seed-1',
        state: 'normal',
        windowLabel: '近 30 天',
        summary: '这段时间里，你们在忙季也能保持基本回应与温和收尾。',
        createdAt: iso(-20 * day),
      },
    ],
    reviews: [
      {
        id: 'rev-seed-1',
        evaluationId: 'eval-seed-3',
        createdAt: iso(-1 * day),
        sufficientEvidence: true,
        evidenceGapReasons: [],
        myPerspective: {
          feeling: '有些委屈和焦急，担心自己的在意没有被接住。',
          need: '需要被明确确认“我们站在同一边”，而不是立刻被讲道理打断。',
        },
        partnerPerspective: {
          possibleView: '可能并不是不在意，而是在疲惫或匆忙时急着给出方案，想尽快让问题结束。',
          uncertaintyNote: '基于已授权对话的温和推测，并非定论，建议直接和 TA 轻声确认。',
        },
        misunderstandingPoint: '一方在表达“想被看见”，另一方可能误解为“在催促立刻解决”。',
        icebreakers: [
          '刚才我其实不是想指责你，只是有点想确认我们还在同一边。',
          '等你有空的时候，能不能先听我慢慢说完感受，我们再一起想办法？',
          '我刚才语气急了点，其实我是担心我们之间的小摩擦没说开。',
        ],
      },
    ],
  };
}
