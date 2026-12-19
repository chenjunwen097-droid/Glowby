import { expect, jest, test } from '@jest/globals';
import { createAuthClient } from '../src/auth/authClient';
import { createFetchMaMaiTransports } from '../src/mamai/mamaiClient';
import { ApiError, createMemoryTokenStorage, type HttpTransport } from '../src/transport/apiClient';

interface RecordedCall {
  method: string;
  url: string;
  headers: Record<string, string>;
  body: unknown;
}

function recordingTransport(
  handler: (
    call: RecordedCall,
  ) => { status: number; data: unknown } | Promise<{ status: number; data: unknown }>,
): { transport: HttpTransport; calls: RecordedCall[] } {
  const calls: RecordedCall[] = [];
  const transport: HttpTransport = async (req) => {
    const call = { method: req.method, url: req.url, headers: req.headers, body: req.body };
    calls.push(call);
    return handler(call);
  };
  return { transport, calls };
}

const tokenPayload = { access_token: 'acc-1', refresh_token: 'ref-1', user_id: 'u1' };

test('register/verify/login/forgot/reset hit backend routes with snake_case bodies', async () => {
  const { transport, calls } = recordingTransport((call) => {
    if (call.url.endsWith('/auth/register') || call.url.endsWith('/auth/forgot')) {
      return { status: 200, data: { accepted: true } };
    }
    return { status: 200, data: tokenPayload };
  });
  const client = createAuthClient({
    baseUrl: 'https://api.example.com',
    transport,
    tokenStorage: createMemoryTokenStorage(),
  });

  await expect(client.register('a@example.com', 'password-1', '小满')).resolves.toEqual({
    accepted: true,
  });
  const verified = await client.verify('a@example.com', '123456');
  expect(verified).toEqual({
    tokens: { accessToken: 'acc-1', refreshToken: 'ref-1' },
    userId: 'u1',
  });
  await client.login('a@example.com', 'password-1');
  await client.forgotPassword('a@example.com');
  await client.resetPassword('a@example.com', '654321', 'password-2');

  expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
    'POST https://api.example.com/api/v1/auth/register',
    'POST https://api.example.com/api/v1/auth/verify',
    'POST https://api.example.com/api/v1/auth/login',
    'POST https://api.example.com/api/v1/auth/forgot',
    'POST https://api.example.com/api/v1/auth/reset',
  ]);
  expect(calls[0].body).toEqual({
    email: 'a@example.com',
    password: 'password-1',
    nickname: '小满',
  });
  expect(calls[1].body).toEqual({ email: 'a@example.com', code: '123456' });
  expect(calls[4].body).toEqual({
    email: 'a@example.com',
    code: '654321',
    password: 'password-2',
  });
  // Auth endpoints must not carry a stale Bearer token.
  expect(calls[0].headers['Authorization']).toBeUndefined();
});

test('backend error detail surfaces as ApiError with status', async () => {
  const { transport } = recordingTransport(() => ({
    status: 401,
    data: { detail: 'Invalid credentials' },
  }));
  const client = createAuthClient({
    baseUrl: 'https://api.example.com',
    transport,
    tokenStorage: createMemoryTokenStorage(),
  });
  await expect(client.login('a@example.com', 'wrong-pass')).rejects.toMatchObject({
    status: 401,
    message: 'Invalid credentials',
  });
});

test('couples invite/join/unlink/restore/consent map relationship times to ISO', async () => {
  const relationship = {
    couple_id: 'c1',
    unlinked_at: 1766102400,
    purge_after_at: 1768694400,
    monitoring_consent_at: null,
    undo: 1,
  };
  const { transport, calls } = recordingTransport((call) => {
    if (call.url.endsWith('/couples/invite')) {
      return { status: 200, data: { code: '042069', expires_at: 1766102400 } };
    }
    return { status: 200, data: relationship };
  });
  const storage = createMemoryTokenStorage({ accessToken: 'acc-1', refreshToken: 'ref-1' });
  const client = createAuthClient({
    baseUrl: 'https://api.example.com',
    transport,
    tokenStorage: storage,
  });

  await expect(client.createInvite()).resolves.toEqual({
    code: '042069',
    expiresAt: '2025-12-19T00:00:00.000Z',
  });
  const joined = await client.joinCouple('042069', 'c-old');
  expect(joined).toEqual({
    coupleId: 'c1',
    unlinkedAt: '2025-12-19T00:00:00.000Z',
    purgeAfterAt: '2026-01-18T00:00:00.000Z',
    monitoringConsentAt: null,
    partnerMonitoringConsentAt: null,
    undo: true,
  });
  await client.unlinkCouple();
  await client.restoreCouple();
  await client.setMonitoringConsent(true);

  expect(calls.map((c) => c.url.replace('https://api.example.com/api/v1', ''))).toEqual([
    '/couples/invite',
    '/couples/join',
    '/couples/unlink',
    '/couples/restore',
    '/couples/consent',
  ]);
  expect(calls[1].body).toEqual({ code: '042069', confirm_release: 'c-old' });
  expect(calls[4].body).toEqual({ enabled: true });
  expect(calls[0].headers['Authorization']).toBe('Bearer acc-1');
});

test('me() maps user switches and relationship', async () => {
  const { transport } = recordingTransport(() => ({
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
    tokenStorage: createMemoryTokenStorage({ accessToken: 'acc-1', refreshToken: 'ref-1' }),
  });
  await expect(client.me()).resolves.toEqual({
    user: {
      id: 'u1',
      email: 'a@example.com',
      nickname: '小满',
      avatarUrl: null,
      avatarKey: null,
      gender: null,
      vocalEmotionEnabled: true,
      roomCopresenceEnabled: false,
    },
    relationship: null,
  });
});

test('refresh 409 with rotated tokens already stored returns stored tokens', async () => {
  const storage = createMemoryTokenStorage({ accessToken: 'acc-old', refreshToken: 'ref-old' });
  const { transport } = recordingTransport(async () => {
    // Concurrent winner refreshed first and persisted new tokens.
    await storage.setTokens({ accessToken: 'acc-new', refreshToken: 'ref-new' });
    return { status: 409, data: { detail: 'Refresh already in flight' } };
  });
  const client = createAuthClient({
    baseUrl: 'https://api.example.com',
    transport,
    tokenStorage: storage,
    refreshConflictPollMs: 0,
  });
  await expect(client.refresh('ref-old')).resolves.toEqual({
    accessToken: 'acc-new',
    refreshToken: 'ref-new',
  });
});

test('refresh 409 without rotation throws 409 and keeps stored tokens', async () => {
  const storage = createMemoryTokenStorage({ accessToken: 'acc-old', refreshToken: 'ref-old' });
  const { transport, calls } = recordingTransport((call) => {
    if (call.url.endsWith('/auth/refresh')) {
      return { status: 409, data: { detail: 'Refresh already in flight' } };
    }
    return { status: 401, data: { detail: 'expired' } };
  });
  const onAuthExpired = jest.fn();
  const client = createAuthClient({
    baseUrl: 'https://api.example.com',
    transport,
    tokenStorage: storage,
    onAuthExpired,
    refreshConflictPollMs: 0,
  });

  // Authenticated request 401 -> single-flight refresh -> backend 409.
  // Must NOT clear tokens or force logout: another refresh may still win,
  // and reusing the old token after grace would revoke the whole family.
  await expect(client.me()).rejects.toBeInstanceOf(ApiError);
  await expect(client.me()).rejects.toMatchObject({ status: 409 });
  expect(await storage.getTokens()).toEqual({
    accessToken: 'acc-old',
    refreshToken: 'ref-old',
  });
  expect(onAuthExpired).not.toHaveBeenCalled();
  // Exactly one refresh attempt per request, never a blind retry of the old token.
  expect(calls.filter((c) => c.url.endsWith('/auth/refresh'))).toHaveLength(2);
});

test('mamai fetch transports send content and parse content/support replies', async () => {
  const fetchMock = jest.fn(async (url: string, init?: { body?: string }) => {
    void url;
    void init;
    return {
      ok: true,
      status: 200,
      json: async () => ({ content: '慢慢说，我在听。' }),
      text: async () => '',
      body: null,
    };
  });
  const originalFetch = globalThis.fetch;
  globalThis.fetch = fetchMock as never;
  try {
    const { replayTransport } = createFetchMaMaiTransports({
      baseUrl: 'https://api.example.com',
      getAccessToken: async () => 'acc-1',
    });
    const replay = await replayTransport({
      text: '我有点难过',
      conversationId: null,
      clientRequestId: 'req-1',
    });
    expect(replay.text).toBe('慢慢说，我在听。');
    const sentBody = JSON.parse(
      (fetchMock.mock.calls[0][1] as { body: string }).body,
    ) as Record<string, unknown>;
    expect(sentBody).toEqual({ content: '我有点难过', client_request_id: 'req-1' });

    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ type: 'support' }),
      text: async () => '',
      body: null,
    } as never);
    const support = await replayTransport({
      text: '…',
      conversationId: null,
      clientRequestId: 'req-2',
    });
    expect(support.safetyCard).toBe(true);
    expect(support.text).toBe('');
  } finally {
    globalThis.fetch = originalFetch;
  }
});
