import { expect, jest, test } from '@jest/globals';
import {
  createAuthClient,
  emitAuthExpired,
  registerAuthExpiredHandler,
} from '../src/auth/authClient';
import { createMemoryTokenStorage, type HttpTransport } from '../src/transport/apiClient';

interface RecordedCall {
  method: string;
  url: string;
  body: unknown;
}

function recordingTransport(
  handler: (call: RecordedCall) => { status: number; data: unknown },
): { transport: HttpTransport; calls: RecordedCall[] } {
  const calls: RecordedCall[] = [];
  const transport: HttpTransport = async (req) => {
    const call = { method: req.method, url: req.url, body: req.body };
    calls.push(call);
    return handler(call);
  };
  return { transport, calls };
}

const mePayload = {
  user: {
    id: 'u1',
    email: 'a@example.com',
    nickname: '小满',
    avatar_key: 'avatar-u1/u1/image/x.png',
    gender: 'female',
    vocal_emotion_enabled: 0,
    room_copresence_enabled: 0,
  },
  relationship: null,
};

function authedClient(handler: (call: RecordedCall) => { status: number; data: unknown }) {
  const { transport, calls } = recordingTransport(handler);
  const client = createAuthClient({
    baseUrl: 'https://api.example.com',
    transport,
    tokenStorage: createMemoryTokenStorage({ accessToken: 'acc-1', refreshToken: 'ref-1' }),
  });
  return { client, calls };
}

test('delete/export/change-password hit real backend routes', async () => {
  const { client, calls } = authedClient((call) => {
    if (call.url.endsWith('/me/export')) return { status: 200, data: { user: { id: 'u1' } } };
    if (call.url.endsWith('/me/password')) {
      return {
        status: 200,
        data: { access_token: 'acc-2', refresh_token: 'ref-2', user_id: 'u1' },
      };
    }
    return { status: 200, data: { deleted: true } };
  });

  await expect(client.exportAccount()).resolves.toEqual({ user: { id: 'u1' } });
  const session = await client.changePassword('old-password', 'new-password');
  expect(session.tokens).toEqual({ accessToken: 'acc-2', refreshToken: 'ref-2' });
  await expect(client.deleteAccount('new-password')).resolves.toEqual({ deleted: true });

  expect(calls.map((c) => `${c.method} ${c.url.replace('https://api.example.com/api/v1', '')}`)).toEqual([
    'GET /me/export',
    'POST /me/password',
    'POST /me/delete',
  ]);
  expect(calls[1].body).toEqual({
    current_password: 'old-password',
    new_password: 'new-password',
  });
  expect(calls[2].body).toEqual({ confirm: 'DELETE', password: 'new-password' });
});

test('updateProfile sends nickname/gender/avatar_key and me() maps gender', async () => {
  const { client, calls } = authedClient(() => ({ status: 200, data: mePayload }));
  const updated = await client.updateProfile({
    nickname: '小满',
    gender: 'female',
    avatarKey: 'avatar-u1/u1/image/x.png',
  });
  expect(calls[0].body).toEqual({
    nickname: '小满',
    gender: 'female',
    avatar_key: 'avatar-u1/u1/image/x.png',
  });
  expect(updated.user.gender).toBe('female');
  expect(updated.user.avatarKey).toBe('avatar-u1/u1/image/x.png');
});

test('avatar presign + download url go through media/presign', async () => {
  const { client, calls } = authedClient((call) => {
    const body = call.body as { download_avatar?: boolean };
    return body.download_avatar
      ? { status: 200, data: { url: 'https://media.example.com/get' } }
      : {
          status: 200,
          data: { object_key: 'avatar-u1/u1/image/x.png', url: 'https://media.example.com/put' },
        };
  });
  await expect(client.requestAvatarUpload('x.png', 123)).resolves.toEqual({
    objectKey: 'avatar-u1/u1/image/x.png',
    url: 'https://media.example.com/put',
  });
  await expect(client.fetchAvatarUrl()).resolves.toBe('https://media.example.com/get');
  expect(calls[0].body).toEqual({ avatar: true, kind: 'image', filename: 'x.png', size: 123 });
  expect(calls[1].body).toEqual({ download_avatar: true });
});

test('uploadAvatar PUTs the picked file to the presigned url then saves avatar_key', async () => {
  const { client, calls } = authedClient((call) => {
    if (call.url.endsWith('/media/presign')) {
      return {
        status: 200,
        data: { object_key: 'avatar-u1/u1/image/x.png', url: 'https://media.example.com/put' },
      };
    }
    return { status: 200, data: mePayload };
  });
  const blob = new Blob(['png-bytes'], { type: 'image/png' });
  const fetchMock = jest.fn(async (url: string, init?: { method?: string }) => {
    if (url.startsWith('file://')) return { ok: true, blob: async () => blob };
    return { ok: true, status: 200 };
  });
  const originalFetch = globalThis.fetch;
  globalThis.fetch = fetchMock as never;
  try {
    const me = await client.uploadAvatar('file:///tmp/x.png');
    expect(me.user.avatarKey).toBe('avatar-u1/u1/image/x.png');
  } finally {
    globalThis.fetch = originalFetch;
  }
  expect(fetchMock.mock.calls[1][0]).toBe('https://media.example.com/put');
  expect((fetchMock.mock.calls[1][1] as { method: string }).method).toBe('PUT');
  expect(calls.map((c) => c.url.replace('https://api.example.com/api/v1', ''))).toEqual([
    '/media/presign',
    '/me',
  ]);
  expect(calls[1].body).toEqual({ avatar_key: 'avatar-u1/u1/image/x.png' });
});

test('invite carries expiry and active invite can be queried', async () => {
  const { client, calls } = authedClient((call) =>
    call.url.endsWith('/couples/invite/active')
      ? { status: 200, data: { active: true, expires_at: 1766102400 } }
      : { status: 200, data: { code: '042069', expires_at: 1766102400 } },
  );
  await expect(client.createInvite()).resolves.toEqual({
    code: '042069',
    expiresAt: '2025-12-19T00:00:00.000Z',
  });
  await expect(client.getActiveInvite()).resolves.toEqual({
    active: true,
    expiresAt: '2025-12-19T00:00:00.000Z',
  });
  expect(calls[1].url.endsWith('/couples/invite/active')).toBe(true);
});

test('auth-expired handler registry notifies the registered listener only', () => {
  const handler = jest.fn();
  const unregister = registerAuthExpiredHandler(handler);
  emitAuthExpired();
  expect(handler).toHaveBeenCalledTimes(1);
  unregister();
  emitAuthExpired();
  expect(handler).toHaveBeenCalledTimes(1);
});
