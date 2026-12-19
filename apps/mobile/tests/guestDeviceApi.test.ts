import { expect, test } from '@jest/globals';
import {
  createGuestDeviceBackend,
  type GuestFetchResponse,
} from '../src/transport/guestDeviceApi';

const json = (data: unknown, status = 200): GuestFetchResponse => ({
  ok: status >= 200 && status < 300,
  status,
  text: async () => JSON.stringify(data),
});

test('guest backend requires an API base URL', () => {
  expect(createGuestDeviceBackend({ baseUrl: '   ' })).toBeNull();
});

test('guest backend calls unauthenticated endpoints and maps responses', async () => {
  const calls: Array<{ url: string; method?: string; body?: string; headers?: Record<string, string> }> = [];
  const backend = createGuestDeviceBackend({
    baseUrl: 'http://10.0.0.2:8001/',
    fetchImpl: async (url, init) => {
      calls.push({ url, method: init?.method, body: init?.body, headers: init?.headers });
      if (url.endsWith('/device')) {
        return json({ binding: { device_id: 'conflict-node-a', slot: 'A', online: 1, breathing: 0 } });
      }
      if (url.endsWith('/conflict-alerts')) return json([]);
      return json({ active: true, published: ['pet/c/A/conflict/cmd'] });
    },
  });
  expect(backend).not.toBeNull();
  const api = backend!;

  const device = await api.loadDevice();
  expect(device.binding?.deviceId).toBe('conflict-node-a');
  expect(device.binding?.slot).toBe('A');
  expect(await api.loadAlerts()).toEqual([]);
  await api.setBreathing(true);
  await api.setRecording(false);
  await api.dismissAlert('alert/1');

  expect(calls.map((c) => c.url)).toEqual([
    'http://10.0.0.2:8001/api/v1/doll/guest/device',
    'http://10.0.0.2:8001/api/v1/doll/guest/conflict-alerts',
    'http://10.0.0.2:8001/api/v1/doll/guest/breathing',
    'http://10.0.0.2:8001/api/v1/doll/guest/recording',
    'http://10.0.0.2:8001/api/v1/doll/guest/conflict-alerts/alert%2F1/dismiss',
  ]);
  expect(calls.every((c) => c.headers?.Authorization === undefined)).toBe(true);
  expect(calls[2].body).toBe('{"active":true}');
  expect(calls[3].body).toBe('{"active":false}');
  expect(api.mode).toBe('guest');
  expect(api.channelId).toBe('guest');
});

test('guest backend surfaces the disabled-debug error from the server', async () => {
  const backend = createGuestDeviceBackend({
    baseUrl: 'http://10.0.0.2:8001',
    fetchImpl: async () => json({ detail: 'Guest device debug is disabled' }, 404),
  });
  await expect(backend!.loadDevice()).rejects.toThrow('Guest device debug is disabled');
});
