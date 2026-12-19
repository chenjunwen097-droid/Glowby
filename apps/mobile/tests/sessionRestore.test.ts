import { describe, expect, jest, test } from '@jest/globals';
import { createAuthClient } from '../src/auth/authClient';
import { restoreSession } from '../src/auth/sessionRestore';
import {
  ApiError,
  createMemoryTokenStorage,
  type HttpTransport,
  type TokenStorage,
} from '../src/transport/apiClient';

const ME_OK = {
  user: {
    id: 'u-1',
    email: 'a@example.com',
    nickname: '阿宁',
    avatar_key: null,
    vocal_emotion_enabled: 0,
    room_copresence_enabled: 1,
  },
  relationship: {
    couple_id: 'c-1',
    unlinked_at: null,
    purge_after_at: null,
    monitoring_consent_at: 1766100000,
    undo: 0,
  },
};

function clientWith(transport: HttpTransport, storage: TokenStorage) {
  return createAuthClient({
    baseUrl: 'https://api.example.com',
    tokenStorage: storage,
    transport,
    refreshConflictPollMs: 0,
  });
}

describe('BUG-014 cold-start session restore', () => {
  test('no stored tokens stays guest and never calls the backend', async () => {
    const storage = createMemoryTokenStorage(null);
    const transport = jest.fn<HttpTransport>(async () => ({ status: 200, data: ME_OK }));

    const outcome = await restoreSession({ tokenStorage: storage, client: clientWith(transport, storage) });

    expect(outcome).toEqual({ status: 'guest' });
    expect(transport).not.toHaveBeenCalled();
  });

  test('valid stored session restores user and couple from /me', async () => {
    const storage = createMemoryTokenStorage({ accessToken: 'acc-1', refreshToken: 'ref-1' });
    const transport: HttpTransport = async (req) => {
      expect(req.url).toBe('https://api.example.com/api/v1/me');
      expect(req.headers['Authorization']).toBe('Bearer acc-1');
      return { status: 200, data: ME_OK };
    };

    const outcome = await restoreSession({ tokenStorage: storage, client: clientWith(transport, storage) });

    expect(outcome.status).toBe('restored');
    if (outcome.status === 'restored') {
      expect(outcome.user.id).toBe('u-1');
      expect(outcome.user.nickname).toBe('阿宁');
      expect(outcome.couple?.id).toBe('c-1');
      expect(outcome.couple?.cooldown.status).toBe('active');
    }
    expect(await storage.getTokens()).toEqual({ accessToken: 'acc-1', refreshToken: 'ref-1' });
  });

  test('expired access token refreshes once and then restores', async () => {
    const storage = createMemoryTokenStorage({ accessToken: 'acc-old', refreshToken: 'ref-1' });
    const seen: string[] = [];
    const transport: HttpTransport = async (req) => {
      seen.push(`${req.method} ${req.url}`);
      if (req.url.endsWith('/auth/refresh')) {
        return {
          status: 200,
          data: { access_token: 'acc-new', refresh_token: 'ref-2', user_id: 'u-1' },
        };
      }
      if (req.headers['Authorization'] === 'Bearer acc-old') {
        return { status: 401, data: { detail: 'expired' } };
      }
      return { status: 200, data: ME_OK };
    };

    const outcome = await restoreSession({ tokenStorage: storage, client: clientWith(transport, storage) });

    expect(outcome.status).toBe('restored');
    expect(seen.filter((s) => s.includes('/auth/refresh'))).toHaveLength(1);
    expect(await storage.getTokens()).toEqual({ accessToken: 'acc-new', refreshToken: 'ref-2' });
  });

  test('revoked refresh token returns to guest and clears credentials', async () => {
    const storage = createMemoryTokenStorage({ accessToken: 'acc-old', refreshToken: 'ref-dead' });
    const transport: HttpTransport = async (req) => {
      if (req.url.endsWith('/auth/refresh')) {
        return { status: 401, data: { detail: 'refresh revoked' } };
      }
      return { status: 401, data: { detail: 'expired' } };
    };

    const outcome = await restoreSession({ tokenStorage: storage, client: clientWith(transport, storage) });

    expect(outcome).toEqual({ status: 'expired' });
    expect(await storage.getTokens()).toBeNull();
  });

  test('offline restart keeps credentials and does not fake a logged-in state', async () => {
    const storage = createMemoryTokenStorage({ accessToken: 'acc-1', refreshToken: 'ref-1' });
    const transport: HttpTransport = async () => {
      throw new TypeError('Network request failed');
    };

    const outcome = await restoreSession({ tokenStorage: storage, client: clientWith(transport, storage) });

    expect(outcome).toEqual({ status: 'unreachable' });
    expect(await storage.getTokens()).toEqual({ accessToken: 'acc-1', refreshToken: 'ref-1' });
  });

  test('offline during refresh keeps credentials (no forced logout)', async () => {
    const storage = createMemoryTokenStorage({ accessToken: 'acc-old', refreshToken: 'ref-1' });
    const transport: HttpTransport = async (req) => {
      if (req.url.endsWith('/auth/refresh')) {
        throw new TypeError('Network request failed');
      }
      return { status: 401, data: { detail: 'expired' } };
    };

    const outcome = await restoreSession({ tokenStorage: storage, client: clientWith(transport, storage) });

    expect(outcome).toEqual({ status: 'unreachable' });
    expect(await storage.getTokens()).toEqual({ accessToken: 'acc-old', refreshToken: 'ref-1' });
  });

  test('server 503 keeps credentials', async () => {
    const storage = createMemoryTokenStorage({ accessToken: 'acc-1', refreshToken: 'ref-1' });
    const transport: HttpTransport = async () => ({ status: 503, data: { detail: 'down' } });

    const outcome = await restoreSession({ tokenStorage: storage, client: clientWith(transport, storage) });

    expect(outcome).toEqual({ status: 'unreachable' });
    expect(await storage.getTokens()).not.toBeNull();
  });

  test('tokens without a configured backend are kept, not cleared', async () => {
    const storage = createMemoryTokenStorage({ accessToken: 'acc-1', refreshToken: 'ref-1' });

    const outcome = await restoreSession({ tokenStorage: storage, client: null });

    expect(outcome).toEqual({ status: 'unreachable' });
    expect(await storage.getTokens()).not.toBeNull();
  });

  test('unpaired account restores user with null couple', async () => {
    const storage = createMemoryTokenStorage({ accessToken: 'acc-1', refreshToken: 'ref-1' });
    const transport: HttpTransport = async () => ({
      status: 200,
      data: { ...ME_OK, relationship: null },
    });

    const outcome = await restoreSession({ tokenStorage: storage, client: clientWith(transport, storage) });

    expect(outcome.status).toBe('restored');
    if (outcome.status === 'restored') {
      expect(outcome.couple).toBeNull();
    }
  });

  test('ApiError 401 from /me without refresh path clears credentials', async () => {
    const storage = createMemoryTokenStorage({ accessToken: 'acc-1', refreshToken: 'ref-1' });
    const client = {
      me: async () => {
        throw new ApiError(401, 'unauthorized');
      },
    };

    const outcome = await restoreSession({ tokenStorage: storage, client });

    expect(outcome).toEqual({ status: 'expired' });
    expect(await storage.getTokens()).toBeNull();
  });
});
