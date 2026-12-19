import {
  mapApiConflictReview,
  type ConflictReviewDetailDto,
  type ReviewArchiveTarget,
  type ReviewFeedbackRating,
  type ReviewShareAction,
  type ReviewShareState,
  type ReviewTriggerSource,
} from '../contracts/conflictReview';
import type { ApiClient } from '../transport/apiClient';

/**
 * Typed REST client for `/api/v1/reviews*`.
 * Delete aligns with the backend's `POST /api/v1/reviews/{id}/delete` convention.
 */
export function createReviewClient(api: ApiClient) {
  return {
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
