import { describe, expect, test } from '@jest/globals';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

function readApp(rel: string): string {
  return readFileSync(join(__dirname, '..', rel), 'utf8');
}

describe('Real-device bug fixes: avatar display, mamai-settings text-only, status card flicker', () => {
  test('AuthProvider preserves avatarUrl across refreshRelationship and hydrates from avatarKey', () => {
    const auth = readApp('src/providers/AuthProvider.tsx');
    expect(auth).toContain('prev.avatarKey === me.user.avatarKey');
    expect(auth).toContain('preservedAvatarUrl');
    expect(auth).toContain('.fetchAvatarUrl()');
  });

  test('mamai-settings removes interactive switches and keeps default-terms explanatory copy', () => {
    const screen = readApp('app/profile/mamai-settings.tsx');
    expect(screen).not.toContain('<Switch');
    expect(screen).not.toContain('toggleMyGuard');
    expect(screen).not.toContain('toggleVocalEmotion');
    expect(screen).toContain('随条款默认开启');
    expect(screen).toContain('隐私保护与沟通守护条款');
    expect(screen).toContain('语音语气隐式感知');
    expect(screen).toContain('麦麦沟通守护');
  });

  test('StatusCardProvider clears cards only on sessionKey change, not on user object identity churn', () => {
    const provider = readApp('src/providers/StatusCardProvider.tsx');
    expect(provider).toContain('const userId = user?.id ?? null;');
    expect(provider).toContain('prevSessionKeyRef');
    expect(provider).toContain('const sessionKey = `${userId ?? \'\'}:${liveEnabled ? \'1\' : \'0\'}`;');
    expect(provider).toContain('[liveEnabled, authClient, userId, applyMappedCard]');
    expect(provider).toContain('[userId, liveEnabled, refreshStatusCards]');
  });
});
