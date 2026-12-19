import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from '@jest/globals';
import { evaluateRouteAccess } from '../src/auth/permissions';

/**
 * AUDIT-05 (#64): home MaMai shortcut direct to /mamai, three-tier route
 * guard aligned with the permission matrix, accessibility labels on
 * home / explore / doll-light pressables. Source-contract checks follow
 * the mamaiWiring.test.ts precedent (no RN renderer in Jest baseline);
 * route-guard behavior is tested through the pure seam.
 */
const readApp = (rel: string) => readFileSync(join(__dirname, '..', rel), 'utf8');

describe('home MaMai shortcut (#64)', () => {
  test('allow navigates straight to /mamai, no FE-08 dead-end hint', () => {
    const source = readApp('app/(tabs)/index.tsx');
    expect(source).toContain("requestAccess('mamai_chat', '/mamai')");
    expect(source).toContain("router.push('/mamai' as never)");
    expect(source).not.toContain('将在 FE-08 接入');
  });
});

describe('evaluateRouteAccess three-tier guard (#64)', () => {
  test('guest deep-link to account/edit is intercepted to login honestly', () => {
    for (const path of ['/profile/account', '/profile/edit']) {
      const decision = evaluateRouteAccess('guest', path);
      expect(decision?.outcome).toBe('redirect_login');
      expect(decision?.route).toBe(`/(auth)/login?next=${encodeURIComponent(path)}`);
      expect(decision?.message).toContain('登录后');
    }
    expect(evaluateRouteAccess('unpaired', '/profile/account')?.outcome).toBe('allow');
    expect(evaluateRouteAccess('paired', '/profile/edit')?.outcome).toBe('allow');
  });

  test('paired-only routes: guest to login, unpaired to pairing', () => {
    for (const path of ['/conversation', '/mediation', '/review', '/review/abc']) {
      expect(evaluateRouteAccess('guest', path)?.outcome).toBe('redirect_login');
      const unpaired = evaluateRouteAccess('unpaired', path);
      expect(unpaired?.outcome).toBe('redirect_pair');
      expect(unpaired?.route).toBe('/pairing');
      expect(evaluateRouteAccess('paired', path)?.outcome).toBe('allow');
    }
  });

  test('sandbox routes stay reachable for guests (no over-blocking)', () => {
    for (const path of ['/doll/light', '/memories', '/room', '/emotion/card', '/emotion/capsule']) {
      expect(evaluateRouteAccess('guest', path)?.outcome).toBe('sandbox');
    }
    // Tabs / auth / mamai demo preview are page-handled, not route-blocked.
    expect(evaluateRouteAccess('guest', '/')).toBeNull();
    expect(evaluateRouteAccess('guest', '/explore')).toBeNull();
    expect(evaluateRouteAccess('guest', '/mamai')).toBeNull();
    expect(evaluateRouteAccess('guest', '/(auth)/login')).toBeNull();
  });

  test('account and edit pages actually apply the guard', () => {
    for (const rel of ['app/profile/account.tsx', 'app/profile/edit.tsx']) {
      const source = readApp(rel);
      expect(source).toContain('evaluateRouteAccess');
      expect(source).toContain('去登录');
    }
  });
});

describe('accessibility labels (#64)', () => {
  test('home pressables carry label + button role', () => {
    const source = readApp('app/(tabs)/index.tsx');
    for (const label of [
      '打开麦麦私密对话',
      '查看 TA 的灯语状态',
      '查看我的灯语状态',
      '写下此刻心情',
      '打开玩偶灯语',
      '打开情感胶囊',
    ]) {
      expect(source).toContain(`accessibilityLabel="${label}"`);
    }
    expect(source).toContain('accessibilityRole="button"');
  });

  test('explore cards carry label + button role', () => {
    const source = readApp('app/(tabs)/explore.tsx');
    expect(source).toContain('accessibilityLabel="进入沉浸房间"');
    expect(source).toContain('accessibilityLabel="翻开共同回忆"');
    expect(source).toContain('accessibilityRole="button"');
  });

  test('doll-light state cells expose selected state, controls labelled', () => {
    const source = readApp('app/doll/light.tsx');
    expect(source).toContain('accessibilityState={');
    expect(source).toContain('{ selected, disabled: !pressable }');
    expect(source).toContain('accessibilityLabel="守夜模式开关"');
    // Label keeps #64's a11y intent with #60's honest local-demo wording.
    expect(source).toContain("isLivePaired ? '同步灯语到对方' : '本机演示状态，不会同步给 TA'");
    expect(source).toContain('accessibilityLabel="返回"');
    expect(source).toContain('accessibilityLabel="连接玩偶"');
  });
});
