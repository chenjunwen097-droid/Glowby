import type { DollDeviceResponse } from '../contracts/api';
import { snakeToCamelKeys } from './contract';
import type { DeviceBackend } from './deviceBackend';
import { createGuestLiveRealtimeClient } from './wsRealtimeClient';

export interface GuestFetchResponse {
  ok: boolean;
  status: number;
  text: () => Promise<string>;
}

export type GuestFetchImpl = (
  url: string,
  init?: { method?: string; headers?: Record<string, string>; body?: string },
) => Promise<GuestFetchResponse>;

export interface GuestDeviceApiOptions {
  baseUrl?: string;
  fetchImpl?: GuestFetchImpl;
}

/**
 * Test-phase guest backend: no access token, no login, no secure storage.
 * The backend must be started with DOLL_GUEST_DEBUG=1; otherwise every
 * request fails (404) and the panel honestly shows an empty node list.
 */
export function createGuestDeviceBackend(
  options: GuestDeviceApiOptions = {},
): DeviceBackend | null {
  const baseUrl = (
    options.baseUrl ??
    process.env.EXPO_PUBLIC_API_BASE_URL ??
    ''
  ).trim().replace(/\/+$/, '');
  if (!baseUrl) return null;

  const fetchImpl: GuestFetchImpl = options.fetchImpl ?? (async (url, init) => fetch(url, init));

  const request = async (
    method: 'GET' | 'POST',
    path: string,
    body?: unknown,
  ): Promise<unknown> => {
    const response = await fetchImpl(`${baseUrl}/api/v1/doll/guest${path}`, {
      method,
      ...(body === undefined
        ? {}
        : {
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
          }),
    });
    const text = await response.text();
    let data: unknown;
    try {
      data = text ? JSON.parse(text) : undefined;
    } catch {
      data = undefined;
    }
    if (!response.ok) {
      const detail =
        typeof data === 'object' && data !== null && 'detail' in data
          ? String((data as { detail: unknown }).detail)
          : `Guest debug request failed (${response.status})`;
      throw new Error(detail);
    }
    return data;
  };

  return {
    mode: 'guest',
    channelId: 'guest',
    loadDevice: async () =>
      snakeToCamelKeys<DollDeviceResponse>(
        ((await request('GET', '/device')) ?? {}) as object,
      ),
    loadAlerts: async () => {
      const raw = await request('GET', '/conflict-alerts');
      return Array.isArray(raw) ? raw : [];
    },
    setBreathing: (active) => request('POST', '/breathing', { active }),
    setRecording: (active) => request('POST', '/recording', { active }),
    dismissAlert: (id) =>
      request('POST', `/conflict-alerts/${encodeURIComponent(id)}/dismiss`, {}),
    createRealtime: ({ onResync }) =>
      createGuestLiveRealtimeClient({ baseUrl, onResync }),
  };
}
