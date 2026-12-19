import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from '@jest/globals';
import { createAuthClient } from '../src/auth/authClient';
import { getProfileAvatarLetter, getProfileDisplayName } from '../src/auth/authValidation';
import { createMemoryTokenStorage, type HttpTransport } from '../src/transport/apiClient';

const readApp = (rel: string) => readFileSync(join(__dirname, '..', rel), 'utf8');

describe('Profile display name & avatar fallback (never shows 访 when signed in)', () => {
  test('signed-out guest shows guest copy and 访 badge', () => {
    expect(getProfileDisplayName(null)).toBe('访客体验中');
    expect(getProfileAvatarLetter(null)).toBe('访');
  });

  test('signed-in user with empty nickname falls back to email prefix, never 访', () => {
    const user = { nickname: '   ', email: 'williams@example.com' };
    expect(getProfileDisplayName(user)).toBe('williams');
    expect(getProfileAvatarLetter(user)).toBe('W');
    expect(getProfileAvatarLetter(user)).not.toBe('访');
  });

  test('signed-in user with valid nickname uses nickname', () => {
    const user = { nickname: '小满', email: 'williams@example.com' };
    expect(getProfileDisplayName(user)).toBe('小满');
    expect(getProfileAvatarLetter(user)).toBe('小');
  });
});

describe('authClient.updateProfile persists nickname via POST /api/v1/me', () => {
  test('sends POST /api/v1/me with nickname and maps updated profile', async () => {
    const calls: Array<{ method: string; url: string; body?: unknown }> = [];
    const transport: HttpTransport = async (req) => {
      calls.push({ method: req.method, url: req.url, body: req.body });
      return {
        status: 200,
        data: {
          user: {
            id: 'u1',
            email: 'a@example.com',
            nickname: '新昵称',
            avatar_key: null,
            vocal_emotion_enabled: 0,
            room_copresence_enabled: 1,
          },
          relationship: null,
        },
      };
    };
    const client = createAuthClient({
      baseUrl: 'https://api.example.com',
      transport,
      tokenStorage: createMemoryTokenStorage({ accessToken: 'acc', refreshToken: 'ref' }),
    });
    const result = await client.updateProfile({ nickname: '新昵称' });
    expect(calls[0]).toEqual({
      method: 'POST',
      url: 'https://api.example.com/api/v1/me',
      body: { nickname: '新昵称' },
    });
    expect(result.user.nickname).toBe('新昵称');
  });
});

describe('Pairing sync & cooldown modal regression guards', () => {
  test('pairing.tsx refreshes on focus, polls while invite code is pending, and shows modal errors', () => {
    const src = readApp('app/pairing.tsx');
    expect(src).toContain('useFocusEffect');
    expect(src).toContain('refreshRelationship');
    expect(src).toContain('setInterval');
    // Must validate partnerCode before opening the early-release confirmation modal.
    expect(src).toContain('handleOpenEarlyReleaseConfirm');
    // Both modals must render inline error text so failures are never hidden behind the backdrop.
    const errorMatches = src.match(/styles\.error/g) ?? [];
    expect(errorMatches.length).toBeGreaterThanOrEqual(4);
  });

  test('profile.tsx never falls back to 访 when logged in and refreshes relationship on focus', () => {
    const src = readApp('app/(tabs)/profile.tsx');
    expect(src).toContain('getProfileDisplayName');
    expect(src).toContain('getProfileAvatarLetter');
    expect(src).toContain('useFocusEffect');
    expect(src).toContain('refreshRelationship');
    expect(src).not.toContain("?? '访'");
  });

  test('profile/edit.tsx persists nickname via client.updateProfile', () => {
    const src = readApp('app/profile/edit.tsx');
    expect(src).toContain('getConfiguredAuthClient');
    expect(src).toContain('client.updateProfile');
  });

  test('AuthProvider exposes refreshRelationship and retries on AppState active when unreachable', () => {
    const src = readApp('src/providers/AuthProvider.tsx');
    expect(src).toContain('refreshRelationship');
    expect(src).toContain('AppState');
    expect(src).toContain('sessionUnreachable');
  });
});
