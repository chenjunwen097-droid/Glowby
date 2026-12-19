import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from '@jest/globals';
import { evaluateRouteAccess } from '../src/auth/permissions';

/**
 * F2 (#64): every deep-linkable restricted route must really be intercepted
 * at the root shell (RouteAccessGuard), not only mapped in permissions.ts.
 * Behavior is asserted through the pure seam; wiring via source contract
 * (no RN renderer in Jest baseline, same precedent as audit64 tests).
 */
const readMobile = (rel: string) => readFileSync(join(__dirname, '..', rel), 'utf8');

describe('受限路由三档拦截（#64 F2）', () => {
  test('配对限定页：guest→登录，unpaired→配对，paired 放行', () => {
    for (const path of ['/conversation', '/mediation', '/review', '/review/abc123']) {
      const guest = evaluateRouteAccess('guest', path);
      expect(guest?.outcome).toBe('redirect_login');
      expect(guest?.route).toBe(`/(auth)/login?next=${encodeURIComponent(path)}`);
      const unpaired = evaluateRouteAccess('unpaired', path);
      expect(unpaired?.outcome).toBe('redirect_pair');
      expect(unpaired?.route).toBe('/pairing');
      expect(evaluateRouteAccess('paired', path)?.outcome).toBe('allow');
    }
  });

  test('登录限定页：guest→登录，unpaired/paired 放行', () => {
    for (const path of [
      '/pairing',
      '/relationship-profile',
      '/profile/mamai-settings',
      '/profile/account',
      '/profile/edit',
    ]) {
      expect(evaluateRouteAccess('guest', path)?.outcome).toBe('redirect_login');
      expect(evaluateRouteAccess('unpaired', path)?.outcome).toBe('allow');
      expect(evaluateRouteAccess('paired', path)?.outcome).toBe('allow');
    }
  });

  test('玩偶连接：guest→登录，unpaired 本机暂存 sandbox 不误拦', () => {
    expect(evaluateRouteAccess('guest', '/doll/connect')?.outcome).toBe('redirect_login');
    expect(evaluateRouteAccess('unpaired', '/doll/connect')?.outcome).toBe('sandbox');
    expect(evaluateRouteAccess('paired', '/doll/connect')?.outcome).toBe('allow');
  });

  test('sandbox 页与公开页不误拦', () => {
    for (const path of ['/doll/light', '/memories', '/room', '/emotion/card', '/emotion/capsule']) {
      expect(evaluateRouteAccess('guest', path)?.outcome).toBe('sandbox');
      expect(evaluateRouteAccess('unpaired', path)?.outcome).toBe('sandbox');
    }
    for (const path of ['/', '/explore', '/messages', '/profile', '/mamai', '/(auth)/login']) {
      expect(evaluateRouteAccess('guest', path)).toBeNull();
      expect(evaluateRouteAccess('unpaired', path)).toBeNull();
    }
  });

  test('根壳真实接线：RouteAccessGuard 挂在 AppProviders 并按 pathname+tier 拦截', () => {
    expect(existsSync(join(__dirname, '..', 'src/providers/RouteAccessGuard.tsx'))).toBe(true);
    const guard = readMobile('src/providers/RouteAccessGuard.tsx');
    expect(guard).toContain('usePathname');
    expect(guard).toContain('evaluateRouteAccess');
    // 冷启动恢复未定档前不拦截，避免已登录用户被误拦。
    expect(guard).toContain('restoring');
    // sandbox/allow 不呈现拦截层。
    expect(guard).toContain("'sandbox'");
    const providers = readMobile('src/providers/AppProviders.tsx');
    expect(providers).toContain('RouteAccessGuard');
  });
});
