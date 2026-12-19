import {
  mapApiConflictReview,
  type ConflictReviewDetailDto,
  type ReviewArchiveTarget,
  type ReviewFeedbackRating,
  type ReviewShareAction,
  type ReviewShareState,
  type ReviewTriggerSource,
} from '../contracts/conflictReview';
import {
  RELATIONSHIP_STATE_LABELS,
  type RelationshipDiscreteState,
  type RelationshipEvaluation,
} from '../state/guardReview';
import type { ApiClient } from '../transport/apiClient';

/**
 * Typed REST client for `/api/v1/reviews*`.
 * Delete aligns with the backend's `POST /api/v1/reviews/{id}/delete` convention.
 */
interface EvaluationPayload {
  id: string;
  state: string;
  summary: string | null;
  window_start_at: number | null;
  window_end_at: number | null;
  expires_at: number | null;
}

const EVALUATION_STATES: readonly RelationshipDiscreteState[] = [
  'normal',
  'warning',
  'conflict',
  'high_risk',
];

function mapEvaluation(raw: EvaluationPayload): RelationshipEvaluation | null {
  if (!EVALUATION_STATES.includes(raw.state as RelationshipDiscreteState)) {
    return null;
  }
  const state = raw.state as RelationshipDiscreteState;
  const endMs = (raw.window_end_at ?? 0) * 1000;
  const windowDays =
    raw.window_start_at && raw.window_end_at
      ? Math.max(1, Math.round((raw.window_end_at - raw.window_start_at) / 86400))
      : null;
  return {
    id: raw.id,
    state,
    windowLabel: windowDays ? `近 ${windowDays} 天` : '近期评估',
    // The conflict-prompt writer stores no summary; say so instead of
    // fabricating evaluation copy.
    summary:
      raw.summary ?? `阶段状态：${RELATIONSHIP_STATE_LABELS[state]}（暂无文字小结）`,
    createdAt: new Date(endMs).toISOString(),
  };
}

export function createReviewClient(api: ApiClient) {
  return {
    /** Stage evaluations for the caller's couple (F3 #61); [] when none. */
    async listEvaluations(): Promise<RelationshipEvaluation[]> {
      const raw = await api.request<EvaluationPayload[]>({
        method: 'GET',
        path: '/api/v1/relationship-evaluations',
      });
      return raw
        .map(mapEvaluation)
        .filter((item): item is RelationshipEvaluation => item !== null);
    },

    async listReviews(params?: { limit?: number; before?: string }): Promise<ConflictReviewDetailDto[]> {
      const query = new URLSearchParams();
      if (params?.limit) query.set('limit', String(params.limit));
      if (params?.before) query.set('before', params.before);
      const suffix = query.toString() ? `?${query.toString()}` : '';
      const raw = await api.request<Record<string, unknown>[]>({
        method: 'GET',
        path: `/api/v1/reviews${suffix}`,
      });
      return raw.map(mapApiConflictReview);
    },

    async getReviewDetail(reviewId: string): Promise<ConflictReviewDetailDto> {
      const raw = await api.request<Record<string, unknown>>({
        method: 'GET',
        path: `/api/v1/reviews/${encodeURIComponent(reviewId)}`,
      });
      return mapApiConflictReview(raw);
    },

    async generateReview(
      input: { triggerSource: ReviewTriggerSource; windowHours?: number },
      idempotencyKey: string,
    ): Promise<ConflictReviewDetailDto> {
      const raw = await api.request<Record<string, unknown>>({
        method: 'POST',
        path: '/api/v1/reviews/generate',
        // Backend rejects generate/archive without the Idempotency-Key header;
        // apiClient only writes it when `idempotent` is set.
        idempotent: true,
        idempotencyKey,
        body: {
          trigger_source: input.triggerSource,
          window_hours: input.windowHours ?? 168,
        },
      });
      return mapApiConflictReview(raw);
    },

    async updateShare(
      reviewId: string,
      action: ReviewShareAction,
    ): Promise<{ reviewId: string; visibility: 'private' | 'shared'; share: ReviewShareState }> {
      const raw = await api.request<{
        review_id: string;
        visibility: 'private' | 'shared';
        share: { status: ReviewShareState['status']; role: ReviewShareState['role']; can_view_dual_series: boolean };
      }>({
        method: 'POST',
        path: `/api/v1/reviews/${encodeURIComponent(reviewId)}/share`,
        body: { action },
      });
      return {
        reviewId: raw.review_id,
        visibility: raw.visibility,
        share: {
          status: raw.share.status,
          role: raw.share.role,
          canViewDualSeries: raw.share.can_view_dual_series,
        },
      };
    },

    async submitFeedback(
      reviewId: string,
      rating: ReviewFeedbackRating,
    ): Promise<{ reviewId: string; rating: ReviewFeedbackRating }> {
      const raw = await api.request<{ review_id: string; rating: ReviewFeedbackRating }>({
        method: 'POST',
        path: `/api/v1/reviews/${encodeURIComponent(reviewId)}/feedback`,
        body: { rating },
      });
      return { reviewId: raw.review_id, rating: raw.rating };
    },

    async archiveReview(
      reviewId: string,
      target: ReviewArchiveTarget,
      idempotencyKey: string,
    ): Promise<{ reviewId: string; archivedMemoryId: string }> {
      const raw = await api.request<{ review_id: string; archived_memory_id: string }>({
        method: 'POST',
        path: `/api/v1/reviews/${encodeURIComponent(reviewId)}/archive`,
        idempotent: true,
        idempotencyKey,
        body: { target },
      });
      return { reviewId: raw.review_id, archivedMemoryId: raw.archived_memory_id };
    },

    async deleteReview(
      reviewId: string,
    ): Promise<{ reviewId: string; deleted: boolean; mode: 'removed' | 'hidden' }> {
      const raw = await api.request<{
        review_id: string;
        deleted: boolean;
        mode: 'removed' | 'hidden';
      }>({
        method: 'POST',
        path: `/api/v1/reviews/${encodeURIComponent(reviewId)}/delete`,
        body: {},
      });
      return { reviewId: raw.review_id, deleted: raw.deleted, mode: raw.mode };
    },
  };
}

export type ReviewClient = ReturnType<typeof createReviewClient>;
