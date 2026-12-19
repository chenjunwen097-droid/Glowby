import type { ApiClient } from '../transport/apiClient';

/**
 * JPush device registry + notification click routing.
 * Extras come from the backend push layer; only whitelisted in-app
 * routes are ever navigated to (a push payload must not be able to
 * open arbitrary URLs).
 */

export function registerPushDevice(apiClient: ApiClient, registrationId: string) {
  return apiClient.request({
    method: 'POST',
    path: '/api/v1/push/devices',
    body: { registration_id: registrationId, platform: 'android' },
  });
}

export function unregisterPushDevice(apiClient: ApiClient, registrationId: string) {
  return apiClient.request({
    method: 'POST',
    path: '/api/v1/push/devices/unregister',
    body: { registration_id: registrationId },
  });
}

const ROUTE_BY_KIND: Record<string, string> = {
  chat: '/messages',
  capsule: '/emotion/capsule',
  miss: '/doll/light',
  status: '/',
  review: '/review',
  archive: '/relationship-profile',
  light: '/doll/light',
};

export function parsePushRoute(extras: unknown): string | null {
  if (!extras || typeof extras !== 'object') return null;
  const kind = (extras as { kind?: unknown }).kind;
  if (typeof kind !== 'string') return null;
  const route = ROUTE_BY_KIND[kind];
  if (!route) return null;
  const supplied = (extras as { route?: unknown }).route;
  if (supplied !== undefined && supplied !== route) return null;
  return route;
}
