export type ReviewTriggerSource = 'doll_tap_pause' | 'guard_prompt' | 'manual';
export type ReviewBand = 'calm' | 'fluctuating' | 'heated';
export type ReviewPinType = 'peak' | 'ai_intervention' | 'turning_point';
export type ReviewShareStatus = 'none' | 'pending' | 'accepted' | 'declined' | 'revoked';
export type ReviewFeedbackRating = 'helpful' | 'neutral' | 'intrusive';
export type ReviewTensionMode = 'band' | 'degree';
export type ReviewArchiveTarget = 'capsule' | 'memory';
export type ReviewShareAction = 'invite' | 'accept' | 'decline' | 'revoke';

export interface ReviewCurvePoint {
  id: string;
  seq: number;
  offsetSec: number;
  band: ReviewBand;
  /** Always null under strict ADR-0005 band mode (`tensionMode === 'band'`). */
  tensionDeg: number | null;
  pinType: ReviewPinType | null;
  pinLabel: string | null;
  emotionTags: string[];
  summaryText: string | null;
  aiActionText: string | null;
  dollLightState: string | null;
  durationHintSec: number | null;
}

export interface ReviewEffectivenessReport {
  cooldownLabel: string;
  cooldownDeltaDeg: number | null;
  recoveryMinutes: number | null;
  guidanceOfferedCount: number;
  guidanceAcceptedCount: number;
  whatWorked: string[];
  missedItems: string[];
}

export interface ReviewShareState {
  status: ReviewShareStatus;
  role: 'owner' | 'invitee';
  canViewDualSeries: boolean;
}

export interface ConflictReviewDetailDto {
  id: string;
  evaluationId: string | null;
  createdAt: string;
  expiresAt: string;
  windowStartAt: string;
  windowEndAt: string;
  durationSec: number;
  triggerSource: ReviewTriggerSource;
  visibility: 'private' | 'shared';
  share: ReviewShareState;
  sufficientEvidence: boolean;
  evidenceCounts: {
    rounds: number;
    myCount: number;
    partnerCount: number;
    substantial: number;
  };
  evidenceGapReasons: string[];
  tensionMode: ReviewTensionMode;
  peakBand: ReviewBand | null;
  summaryText: string;
  series: {
    combined: ReviewCurvePoint[];
    myPerspective: ReviewCurvePoint[] | null;
    partnerPerspective: ReviewCurvePoint[] | null;
  } | null;
  effectiveness: ReviewEffectivenessReport | null;
  reviewCard: {
    myPerspective: { feeling: string; need: string } | null;
    partnerPerspective: { possibleView: string; uncertaintyNote: string } | null;
    misunderstandingPoint: string | null;
    icebreakers: string[];
  } | null;
  myFeedback: ReviewFeedbackRating | null;
  archivedMemoryId: string | null;
}

function isoFromUnixSec(sec: unknown): string {
  if (typeof sec === 'string') return sec;
  const n = Number(sec);
  return Number.isFinite(n) ? new Date(n * 1000).toISOString() : new Date().toISOString();
}

function mapPoint(raw: Record<string, unknown>): ReviewCurvePoint {
  return {
    id: String(raw.id ?? ''),
    seq: Number(raw.seq ?? 0),
    offsetSec: Number(raw.offset_sec ?? 0),
    band: (raw.band as ReviewBand) ?? 'calm',
    tensionDeg: raw.tension_deg === null || raw.tension_deg === undefined ? null : Number(raw.tension_deg),
    pinType: (raw.pin_type as ReviewPinType | null) ?? null,
    pinLabel: raw.pin_label ? String(raw.pin_label) : null,
    emotionTags: Array.isArray(raw.emotion_tags) ? raw.emotion_tags.map(String) : [],
    summaryText: raw.summary_text ? String(raw.summary_text) : null,
    aiActionText: raw.ai_action_text ? String(raw.ai_action_text) : null,
    dollLightState: raw.doll_light_state ? String(raw.doll_light_state) : null,
    durationHintSec:
      raw.duration_hint_sec === null || raw.duration_hint_sec === undefined
        ? null
        : Number(raw.duration_hint_sec),
  };
}

/**
 * Maps snake_case backend `/api/v1/reviews*` payload into the client camelCase DTO.
 */
export function mapApiConflictReview(raw: Record<string, unknown>): ConflictReviewDetailDto {
  const shareRaw = (raw.share ?? {}) as Record<string, unknown>;
  const countsRaw = (raw.evidence_counts ?? {}) as Record<string, unknown>;
  const seriesRaw = raw.series as Record<string, unknown> | null | undefined;
  const effRaw = raw.effectiveness as Record<string, unknown> | null | undefined;
  const cardRaw = raw.review_card as Record<string, unknown> | null | undefined;

  const canViewDual = Boolean(shareRaw.can_view_dual_series);
  const myRaw = Array.isArray(seriesRaw?.my_perspective)
    ? (seriesRaw!.my_perspective as Record<string, unknown>[]).map(mapPoint)
    : null;
  const partnerRaw = Array.isArray(seriesRaw?.partner_perspective)
    ? (seriesRaw!.partner_perspective as Record<string, unknown>[]).map(mapPoint)
    : null;

  return {
    id: String(raw.id ?? ''),
    evaluationId: raw.evaluation_id ? String(raw.evaluation_id) : null,
    createdAt: isoFromUnixSec(raw.created_at),
    expiresAt: isoFromUnixSec(raw.expires_at),
    windowStartAt: isoFromUnixSec(raw.window_start_at),
    windowEndAt: isoFromUnixSec(raw.window_end_at),
    durationSec: Number(raw.duration_sec ?? 0),
    triggerSource: (raw.trigger_source as ReviewTriggerSource) ?? 'manual',
    visibility: raw.visibility === 'shared' ? 'shared' : 'private',
    share: {
      status: (shareRaw.status as ReviewShareStatus) ?? 'none',
      role: shareRaw.role === 'invitee' ? 'invitee' : 'owner',
      canViewDualSeries: canViewDual,
    },
    sufficientEvidence: Boolean(raw.sufficient_evidence),
    evidenceCounts: {
      rounds: Number(countsRaw.rounds ?? 0),
      myCount: Number(countsRaw.my_count ?? 0),
      partnerCount: Number(countsRaw.partner_count ?? 0),
      substantial: Number(countsRaw.substantial ?? 0),
    },
    evidenceGapReasons: Array.isArray(raw.evidence_gap_reasons)
      ? raw.evidence_gap_reasons.map(String)
      : [],
    tensionMode: raw.tension_mode === 'degree' ? 'degree' : 'band',
    peakBand: (raw.peak_band as ReviewBand | null) ?? null,
    summaryText: String(raw.summary_text ?? ''),
    series: seriesRaw
      ? {
          combined: Array.isArray(seriesRaw.combined)
            ? (seriesRaw.combined as Record<string, unknown>[]).map(mapPoint)
            : [],
          // Fail-closed: never expose dual perspective curves unless server confirms mutual share.
          myPerspective: canViewDual ? myRaw : null,
          partnerPerspective: canViewDual ? partnerRaw : null,
        }
      : null,
    effectiveness: effRaw
      ? {
          cooldownLabel: String(effRaw.cooldown_label ?? '逐步缓和'),
          cooldownDeltaDeg:
            effRaw.cooldown_delta_deg === null || effRaw.cooldown_delta_deg === undefined
              ? null
              : Number(effRaw.cooldown_delta_deg),
          recoveryMinutes:
            effRaw.recovery_minutes === null || effRaw.recovery_minutes === undefined
              ? null
              : Number(effRaw.recovery_minutes),
          guidanceOfferedCount: Number(effRaw.guidance_offered_count ?? 0),
          guidanceAcceptedCount: Number(effRaw.guidance_accepted_count ?? 0),
          whatWorked: Array.isArray(effRaw.what_worked) ? effRaw.what_worked.map(String) : [],
          missedItems: Array.isArray(effRaw.missed_items) ? effRaw.missed_items.map(String) : [],
        }
      : null,
    reviewCard: cardRaw
      ? {
          myPerspective: (cardRaw.my_perspective as { feeling: string; need: string } | null) ?? null,
          partnerPerspective: cardRaw.partner_perspective
            ? {
                possibleView: String(
                  (cardRaw.partner_perspective as Record<string, unknown>).possible_view ?? '',
                ),
                uncertaintyNote: String(
                  (cardRaw.partner_perspective as Record<string, unknown>).uncertainty_note ?? '',
                ),
              }
            : null,
          misunderstandingPoint: cardRaw.misunderstanding_point
            ? String(cardRaw.misunderstanding_point)
            : null,
          icebreakers: Array.isArray(cardRaw.icebreakers) ? cardRaw.icebreakers.map(String) : [],
        }
      : null,
    myFeedback: (raw.my_feedback as ReviewFeedbackRating | null) ?? null,
    archivedMemoryId: raw.archived_memory_id ? String(raw.archived_memory_id) : null,
  };
}
