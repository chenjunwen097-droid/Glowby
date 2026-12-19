import { expect, jest, test } from '@jest/globals';
import type { AuthTokens } from '../src/contracts/api';
import {
  ApiError,
  createApiClient,
  createMemoryTokenStorage,
  type HttpTransport,
} from '../src/transport/apiClient';

test('mutating requests with idempotent=true attach Idempotency-Key and Bearer token', async () => {
  const storage = createMemoryTokenStorage({
    accessToken: 'acc-1',
    refreshToken: 'ref-1',
  });
  const calls: Array<{ url: string; headers: Record<string, string> }> = [];
  const transport: HttpTransport = async (req) => {
    calls.push({ url: req.url, headers: req.headers });
    return { status: 200, data: { ok: true } };
  };

  const client = createApiClient({
    baseUrl: 'https://api.example.com',
    tokenStorage: storage,
    transport,
    refreshTokens: async () => ({ accessToken: 'acc-2', refreshToken: 'ref-2' }),
  });

  await client.request({
    method: 'POST',
    path: '/api/v1/messages',
    body: { content: 'hi' },
    idempotent: true,
    idempotencyKey: 'fixed-key-123',
  });

  await client.request({
    method: 'POST',
    path: '/api/v1/messages',
    body: { content: 'hi2' },
    idempotent: true,
  });

  expect(calls[0].headers['Authorization']).toBe('Bearer acc-1');
  expect(calls[0].headers['Idempotency-Key']).toBe('fixed-key-123');
  expect(calls[1].headers['Idempotency-Key']).toBeTruthy();
  expect(calls[1].headers['Idempotency-Key']).not.toBe('fixed-key-123');
});

test('concurrent 401 responses share a single-flight refreshTokens call', async () => {
  const storage = createMemoryTokenStorage({
    accessToken: 'expired-acc',
    refreshToken: 'ref-1',
  });
  let refreshCount = 0;

  const refreshTokens = async (refreshToken: string): Promise<AuthTokens> => {
    refreshCount += 1;
    expect(refreshToken).toBe('ref-1');
    await new Promise((r) => setTimeout(r, 15));
    return { accessToken: 'fresh-acc', refreshToken: 'ref-2' };
  };

  const transport: HttpTransport = async (req) => {
    if (req.headers['Authorization'] === 'Bearer expired-acc') {
      return { status: 401, data: { detail: 'expired' } };
    }
    return { status: 200, data: { path: req.url } };
  };

  const client = createApiClient({
    baseUrl: 'https://api.example.com',
    tokenStorage: storage,
    transport,
    refreshTokens,
  });

  const results = await Promise.all([
    client.request<{ path: string }>({ method: 'GET', path: '/api/v1/a' }),
    client.request<{ path: string }>({ method: 'GET', path: '/api/v1/b' }),
    client.request<{ path: string }>({ method: 'GET', path: '/api/v1/c' }),
  ]);

  expect(refreshCount).toBe(1);
  expect(results.map((r) => r.path)).toEqual([
    'https://api.example.com/api/v1/a',
    'https://api.example.com/api/v1/b',
    'https://api.example.com/api/v1/c',
  ]);
  expect((await storage.getTokens())?.accessToken).toBe('fresh-acc');
});

test('refresh rejected with 401 clears tokens and notifies onAuthExpired once', async () => {
  const storage = createMemoryTokenStorage({
    accessToken: 'expired-acc',
    refreshToken: 'ref-bad',
  });
  const onAuthExpired = jest.fn();

  const client = createApiClient({
    baseUrl: 'https://api.example.com',
    tokenStorage: storage,
    transport: async () => ({ status: 401, data: { detail: 'unauthorized' } }),
    refreshTokens: async () => {
      throw new ApiError(401, 'refresh revoked');
    },
    onAuthExpired,
  });

  await expect(
    Promise.all([
      client.request({ method: 'GET', path: '/api/v1/a' }),
      client.request({ method: 'GET', path: '/api/v1/b' }),
    ]),
  ).rejects.toThrow();

  expect(await storage.getTokens()).toBeNull();
  expect(onAuthExpired).toHaveBeenCalledTimes(1);
});

test('refresh failing on network error keeps tokens and does not force logout', async () => {
  const storage = createMemoryTokenStorage({
    accessToken: 'expired-acc',
    refreshToken: 'ref-1',
  });
  const onAuthExpired = jest.fn();

  const client = createApiClient({
    baseUrl: 'https://api.example.com',
    tokenStorage: storage,
    transport: async () => ({ status: 401, data: { detail: 'unauthorized' } }),
    refreshTokens: async () => {
      throw new TypeError('Network request failed');
    },
    onAuthExpired,
  });

  await expect(client.request({ method: 'GET', path: '/api/v1/me' })).rejects.toThrow(
    'Network request failed',
  );

  expect(await storage.getTokens()).toEqual({
    accessToken: 'expired-acc',
    refreshToken: 'ref-1',
  });
  expect(onAuthExpired).not.toHaveBeenCalled();
});

test('refresh failing with server 503 keeps tokens and does not force logout', async () => {
  const storage = createMemoryTokenStorage({
    accessToken: 'expired-acc',
    refreshToken: 'ref-1',
  });
  const onAuthExpired = jest.fn();

  const client = createApiClient({
    baseUrl: 'https://api.example.com',
    tokenStorage: storage,
    transport: async () => ({ status: 401, data: { detail: 'unauthorized' } }),
    refreshTokens: async () => {
      throw new ApiError(503, 'service unavailable');
    },
    onAuthExpired,
  });

  await expect(client.request({ method: 'GET', path: '/api/v1/me' })).rejects.toThrow();

  expect(await storage.getTokens()).not.toBeNull();
  expect(onAuthExpired).not.toHaveBeenCalled();
});
