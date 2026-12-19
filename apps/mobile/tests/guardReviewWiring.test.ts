import { describe, expect, test } from '@jest/globals';
import { createAuthClient } from '../src/auth/authClient';
import { createPreferenceClient } from '../src/services/preferenceClient';
import { createReviewClient } from '../src/services/reviewClient';
import {
  createApiClient,
  createMemoryTokenStorage,
  type HttpTransport,
} from '../src/transport/apiClient';

/**
 * AUDIT-02 (#61): guard consent / preferences / conflict review must talk to
 * the real backend instead of local seed data. These tests pin the wire
 * behavior of the clients the provider is wired to.
 */

interface RecordedCall {
  method: string;
  url: string;
  headers: Record<string, string>;
  body: unknown;
}

function recordingTransport(
  handler: (call: RecordedCall) => { status: number; data: unknown },
): { transport: HttpTransport; calls: RecordedCall[] } {
  const calls: RecordedCall[] = [];
  const transport: HttpTransport = async (req) => {
    const call = { method: req.method, url: req.url, headers: req.headers, body: req.body };
    calls.push(call);
    return handler(call);
  };
  return { transport, calls };
}

const reviewPayload = {
  id: 'rev-1',
  evaluation_id: null,
  created_at: 1797673200,
  expires_at: 1800265200,
  window_start_at: 1797670800,
  window_end_at: 1797672600,
  duration_sec: 1800,
  trigger_source: 'manual',
  visibility: 'private',
  share: { status: 'none', role: 'owner', can_view_dual_series: false },
  sufficient_evidence: false,
  evidence_counts: { rounds: 1, my_count: 1, partner_count: 0, substantial: 1 },
  evidence_gap_reasons: ['有效双向回合不足'],
  tension_mode: 'band',
  peak_band: null,
  summary_text: '证据不足',
  series: null,
  effectiveness: null,
  review_card: null,
  my_feedback: null,
  archived_memory_id: null,
};

function authedApiClient(transport: HttpTransport) {
  return createApiClient({
    baseUrl: 'https://api.example.com',
    transport,
    tokenStorage: createMemoryTokenStorage({
      accessToken: 'acc-test',
      refreshToken: 'ref-test',
    }),
    refreshTokens: async () => ({ accessToken: 'acc-2', refreshToken: 'ref-2' }),
  });
}

describe('reviewClient idempotency headers (backend rejects generate/archive without the header)', () => {
  test('generateReview sends Idempotency-Key with the caller-provided key', async () => {
    const { transport, calls } = recordingTransport(() => ({
      status: 200,
      data: reviewPayload,
    }));
    const client = createReviewClient(authedApiClient(transport));

    const detail = await client.generateReview({ triggerSource: 'manual' }, 'idem-gen-1');

    expect(detail.id).toBe('rev-1');
    expect(calls).toHaveLength(1);
    expect(calls[0].method).toBe('POST');
    expect(calls[0].url).toBe('https://api.example.com/api/v1/reviews/generate');
    expect(calls[0].headers['Idempotency-Key']).toBe('idem-gen-1');
    expect(calls[0].body).toEqual({ trigger_source: 'manual', window_hours: 168 });
  });

  test('archiveReview sends Idempotency-Key with the caller-provided key', async () => {
    const { transport, calls } = recordingTransport(() => ({
      status: 200,
      data: { review_id: 'rev-1', target: 'memory', archived_memory_id: 'memory-1' },
    }));
    const client = createReviewClient(authedApiClient(transport));

    const result = await client.archiveReview('rev-1', 'memory', 'idem-arc-1');

    expect(result).toEqual({ reviewId: 'rev-1', archivedMemoryId: 'memory-1' });
    expect(calls[0].url).toBe('https://api.example.com/api/v1/reviews/rev-1/archive');
    expect(calls[0].headers['Idempotency-Key']).toBe('idem-arc-1');
  });
});

describe('preferenceClient real CRUD against /api/v1/me/preferences', () => {
  const prefPayload = {
    id: 'pref-1',
    category: 'soothing_style',
    summary: '一句轻声的确认就能让我平静下来。',
    expires_at: 1802851200,
  };

  test('list maps snake_case payload and derives createdAt from the 60-day TTL', async () => {
    const { transport, calls } = recordingTransport(() => ({
      status: 200,
      data: [prefPayload],
    }));
    const client = createPreferenceClient(authedApiClient(transport));

    const items = await client.listPreferences();

    expect(calls[0].method).toBe('GET');
    expect(calls[0].url).toBe('https://api.example.com/api/v1/me/preferences');
    expect(items).toEqual([
      {
        id: 'pref-1',
        category: 'soothing_style',
        summary: '一句轻声的确认就能让我平静下来。',
        createdAt: new Date((1802851200 - 60 * 24 * 60 * 60) * 1000).toISOString(),
        expiresAt: new Date(1802851200 * 1000).toISOString(),
      },
    ]);
  });

  test('create/update/delete/clear hit their endpoints with snake_case bodies', async () => {
    const { transport, calls } = recordingTransport((call) => {
      if (call.url.endsWith('/clear')) return { status: 200, data: { cleared: 2 } };
      if (call.url.endsWith('/delete')) return { status: 200, data: { deleted: true } };
      return { status: 200, data: prefPayload };
    });
    const client = createPreferenceClient(authedApiClient(transport));

    await client.createPreference('soothing_style', '一句轻声的确认就能让我平静下来。');
    await client.updatePreference('pref-1', 'communication_preference', '先听我说完。');
    await client.deletePreference('pref-1');
    await client.clearPreferences();

    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      'POST https://api.example.com/api/v1/me/preferences',
      'POST https://api.example.com/api/v1/me/preferences/pref-1',
      'POST https://api.example.com/api/v1/me/preferences/pref-1/delete',
      'POST https://api.example.com/api/v1/me/preferences/clear',
    ]);
    expect(calls[0].body).toEqual({
      category: 'soothing_style',
      summary: '一句轻声的确认就能让我平静下来。',
    });
    expect(calls[1].body).toEqual({
      category: 'communication_preference',
      summary: '先听我说完。',
    });
  });
});

describe('authClient profile patch for the vocal-emotion toggle', () => {
  test('updateProfile maps vocalEmotionEnabled to vocal_emotion_enabled on POST /me', async () => {
    const { transport, calls } = recordingTransport(() => ({
      status: 200,
      data: {
        user: {
          id: 'u1',
          email: 'a@example.com',
          nickname: '小满',
          avatar_key: null,
          vocal_emotion_enabled: 1,
          room_copresence_enabled: 0,
        },
        relationship: null,
      },
    }));
    const client = createAuthClient({
      baseUrl: 'https://api.example.com',
      transport,
      tokenStorage: createMemoryTokenStorage({
        accessToken: 'acc-test',
        refreshToken: 'ref-test',
      }),
    });

    const me = await client.updateProfile({ vocalEmotionEnabled: true });

    expect(calls[0].method).toBe('POST');
    expect(calls[0].url).toBe('https://api.example.com/api/v1/me');
    expect(calls[0].body).toEqual({ vocal_emotion_enabled: true });
    expect(me.user.vocalEmotionEnabled).toBe(true);
  });
});

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

describe('GuardReviewProvider de-seeding & real wiring (AUDIT-02)', () => {
  const readApp = (rel: string) => readFileSync(join(__dirname, '..', rel), 'utf8');
  const provider = readApp('src/providers/GuardReviewProvider.tsx');

  test('signed-in state never initializes from seed data; seed is guest-example only', () => {
    expect(provider).not.toContain('useState<PersonalPreference[]>(seed.preferences)');
    expect(provider).not.toContain('useState<RelationshipEvaluation[]>(seed.evaluations)');
    expect(provider).not.toContain('useState<ConflictReviewCard[]>(seed.reviews)');
    expect(provider).not.toContain('useState<ConflictReviewDetailDto[]>(detailSeed)');
    expect(provider).not.toContain('setPreferences(freshSeed.preferences)');
    expect(provider).toContain("tier === 'guest'");
    expect(provider).toContain('isGuestExample');
  });

  test('guard toggle calls setMonitoringConsent and rolls back honestly on failure', () => {
    expect(provider).toContain('setMonitoringConsent');
    expect(provider).toContain('守护开关同步失败');
  });

  test('preferences and reviews load from and mutate via real clients', () => {
    expect(provider).toContain('createPreferenceClient');
    expect(provider).toContain('createReviewClient');
    expect(provider).toContain('listPreferences');
    expect(provider).toContain('listReviews');
    // Local template generation is gone: no fabricated dual-perspective copy.
    expect(provider).not.toContain('evaluateEvidenceGate');
    expect(provider).not.toContain('希望彼此放慢一点节奏');
  });

  test('pages show honest empty states and label guest example data', () => {
    const review = readApp('app/review.tsx');
    expect(review).toContain('还没有生成过复盘');
    expect(review).toContain('阶段评估尚未生成');
    const messages = readApp('app/(tabs)/messages.tsx');
    expect(messages).toContain('示例');
    const profile = readApp('app/relationship-profile.tsx');
    expect(profile).toContain('阶段评估尚未生成');
  });
});

import { detailToReviewCard } from '../src/state/guardReview';
import type { ConflictReviewDetailDto } from '../src/contracts/conflictReview';

describe('detailToReviewCard', () => {
  test('derives the list card from the backend detail DTO, gap reasons included', () => {
    const detail = {
      id: 'rev-9',
      evaluationId: null,
      createdAt: '2026-12-19T00:00:00.000Z',
      sufficientEvidence: false,
      evidenceGapReasons: ['有效双向回合不足（当前 1/5）'],
      reviewCard: null,
    } as unknown as ConflictReviewDetailDto;
    expect(detailToReviewCard(detail)).toEqual({
      id: 'rev-9',
      evaluationId: '',
      createdAt: '2026-12-19T00:00:00.000Z',
      sufficientEvidence: false,
      evidenceGapReasons: ['有效双向回合不足（当前 1/5）'],
      myPerspective: undefined,
      partnerPerspective: undefined,
      misunderstandingPoint: undefined,
      icebreakers: undefined,
    });
  });
});

describe('relationship evaluations real read path (F3 #61)', () => {
  test('listEvaluations maps backend rows, drops unknown states, no scores', async () => {
    const { transport, calls } = recordingTransport(() => ({
      status: 200,
      data: [
        {
          id: 'eval-2',
          state: 'conflict',
          summary: null,
          window_start_at: 1797068400,
          window_end_at: 1797673200,
          expires_at: 1800265200,
        },
        {
          id: 'eval-bad',
          state: 'score_87',
          summary: '不该出现',
          window_start_at: null,
          window_end_at: 1797673200,
          expires_at: 1800265200,
        },
        {
          id: 'eval-1',
          state: 'normal',
          summary: '日常互动整体松弛。',
          window_start_at: 1795076400,
          window_end_at: 1797673200,
          expires_at: 1800265200,
        },
      ],
    }));
    const api = createApiClient({
      baseUrl: 'https://api.example.com',
      tokenStorage: createMemoryTokenStorage(),
      transport,
    });
    const items = await createReviewClient(api).listEvaluations();
    expect(calls[0].method).toBe('GET');
    expect(calls[0].url).toBe('https://api.example.com/api/v1/relationship-evaluations');
    expect(items.map((i) => i.id)).toEqual(['eval-2', 'eval-1']);
    expect(items[0].state).toBe('conflict');
    expect(items[0].windowLabel).toBe('近 7 天');
    // Null summary stays honest, never fabricated evaluation copy.
    expect(items[0].summary).toContain('暂无文字小结');
    expect(items[1].summary).toBe('日常互动整体松弛。');
    expect(items[1].windowLabel).toBe('近 30 天');
  });

  test('provider loads real evaluations instead of hardcoding []', () => {
    const provider = readFileSync(
      join(__dirname, '..', 'src/providers/GuardReviewProvider.tsx'),
      'utf8',
    );
    expect(provider).toContain('listEvaluations');
    expect(provider).not.toContain('guestSeed.evaluations : []');
  });
});
