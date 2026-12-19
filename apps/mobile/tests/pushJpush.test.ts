/**
 * JPush （极光推送）移植：插件配置、注册上报、点击路由白名单。
 * 原生模块只在真机构建里存在，JS 层全部可降级。
 */
import { describe, expect, jest, test } from '@jest/globals';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

import appConfig from '../app.json';
import { parsePushRoute } from '../src/push/pushClient';
import { ensurePushRegistration } from '../src/push/pushRegistration';
import type { ApiClient } from '../src/transport/apiClient';

describe('withJPush plugin wiring', () => {
  test('app.json registers the plugin with the public AppKey', () => {
    const plugins = (appConfig.expo.plugins ?? []) as unknown[];
    const entry = plugins.find(
      (p) => Array.isArray(p) && p[0] === './plugins/withJPush',
    ) as [string, { appKey?: string }] | undefined;
    expect(entry).toBeDefined();
    expect(entry?.[1].appKey).toBe('4ec168590a8f626f303b4750');
    expect(existsSync(join(__dirname, '..', 'plugins', 'withJPush.js'))).toBe(true);
  });

  test('package stays com.timemate.app (matches the JPush console app)', () => {
    expect(appConfig.expo.android.package).toBe('com.timemate.app');
  });
});

describe('parsePushRoute whitelist', () => {
  test('known kinds map to in-app routes', () => {
    expect(parsePushRoute({ kind: 'chat', route: '/messages' })).toBe('/messages');
    expect(parsePushRoute({ kind: 'capsule' })).toBe('/emotion/capsule');
    expect(parsePushRoute({ kind: 'miss' })).toBe('/doll/light');
    expect(parsePushRoute({ kind: 'status' })).toBe('/');
    expect(parsePushRoute({ kind: 'review' })).toBe('/review');
    expect(parsePushRoute({ kind: 'archive' })).toBe('/relationship-profile');
    expect(parsePushRoute({ kind: 'light' })).toBe('/doll/light');
  });

  test('unknown kind or mismatched route is rejected', () => {
    expect(parsePushRoute({ kind: 'chat', route: 'https://evil.example' })).toBeNull();
    expect(parsePushRoute({ kind: 'private-vent' })).toBeNull();
    expect(parsePushRoute(null)).toBeNull();
    expect(parsePushRoute('chat')).toBeNull();
  });
});

describe('ensurePushRegistration', () => {
  const fakeClient = () => {
    const request = jest.fn(async (_options: unknown) => ({}));
    return { client: { request } as unknown as ApiClient, request };
  };

  test('registers the native registration_id after permission', async () => {
    const { client, request } = fakeClient();
    const result = await ensurePushRegistration(client, {
      platform: 'android',
      requestPermission: async () => true,
      getRegistrationId: async () => 'rid-1',
    });
    expect(result).toEqual({ status: 'registered', registrationId: 'rid-1' });
    expect(request).toHaveBeenCalledWith({
      method: 'POST',
      path: '/api/v1/push/devices',
      body: { registration_id: 'rid-1', platform: 'android' },
    });
  });

  test('degrades without native module or permission', async () => {
    const { client, request } = fakeClient();
    await expect(
      ensurePushRegistration(client, {
        platform: 'android',
        requestPermission: async () => false,
        getRegistrationId: async () => 'rid-1',
      }),
    ).resolves.toEqual({ status: 'permission-denied' });
    await expect(
      ensurePushRegistration(client, {
        platform: 'android',
        requestPermission: async () => true,
        getRegistrationId: async () => null,
      }),
    ).resolves.toEqual({ status: 'unavailable' });
    await expect(
      ensurePushRegistration(client, { platform: 'web' }),
    ).resolves.toEqual({ status: 'unavailable' });
    expect(request).not.toHaveBeenCalled();
  });
});
