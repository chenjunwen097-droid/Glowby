import { afterEach, expect, jest, test } from '@jest/globals';
import type { RealtimeEventEnvelope } from '../src/contracts/api';
import type { RealtimeStatus } from '../src/transport/realtimeClient';
import {
  buildGuestLiveUrl,
  buildUserLiveUrl,
  createGuestLiveRealtimeClient,
  createUserLiveRealtimeClient,
  toWsBaseUrl,
  WS_AUTH_CLOSE_CODE,
  type WsLike,
} from '../src/transport/wsRealtimeClient';

class FakeWebSocket implements WsLike {
  static instances: FakeWebSocket[] = [];
  readonly url: string;
  readonly protocols?: string[];
  onopen: ((event: unknown) => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: ((event: unknown) => void) | null = null;
  onclose: ((event: { code?: number; reason?: string }) => void) | null = null;
  closedWith: number | null = null;

  constructor(url: string, protocols?: string[]) {
    this.url = url;
    this.protocols = protocols;
    FakeWebSocket.instances.push(this);
  }

  close(code?: number): void {
    this.closedWith = code ?? 1000;
  }

  serverOpen(): void {
    this.onopen?.({});
  }

  serverMessage(data: unknown): void {
    this.onmessage?.({ data });
  }

  serverClose(code = 1000): void {
    this.onclose?.({ code });
  }
}

const flush = async (): Promise<void> => {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
};

afterEach(() => {
  FakeWebSocket.instances = [];
  jest.useRealTimers();
});

test('toWsBaseUrl maps http/https to ws/wss and keeps ws/wss untouched', () => {
  expect(toWsBaseUrl('http://10.0.0.2:8001/')).toBe('ws://10.0.0.2:8001');
  expect(toWsBaseUrl('https://api.example.com/')).toBe('wss://api.example.com');
  expect(toWsBaseUrl('ws://localhost:8001')).toBe('ws://localhost:8001');
  expect(buildUserLiveUrl('ws://localhost:8001/', 'u1', null)).toBe(
    'ws://localhost:8001/api/v1/users/live/u1',
  );
  expect(buildUserLiveUrl('ws://localhost:8001', 'u1', 7)).toBe(
    'ws://localhost:8001/api/v1/users/live/u1?since_seq=7',
  );
  expect(buildGuestLiveUrl('ws://localhost:8001/', null)).toBe(
    'ws://localhost:8001/api/v1/doll/guest/live',
  );
  expect(buildGuestLiveUrl('ws://localhost:8001', 3)).toBe(
    'ws://localhost:8001/api/v1/doll/guest/live?since_seq=3',
  );
});

test('guest channel connects anonymously (no token subprotocol) and receives device events', async () => {
  const events: RealtimeEventEnvelope[] = [];
  const client = createGuestLiveRealtimeClient({
    baseUrl: 'http://10.0.0.2:8001',
    WebSocketImpl: (url, protocols) => new FakeWebSocket(url, protocols),
  });
  client.subscribe((event) => events.push(event));

  client.connect('guest', null);
  await flush();

  expect(FakeWebSocket.instances).toHaveLength(1);
  const socket = FakeWebSocket.instances[0];
  expect(socket.url).toBe('ws://10.0.0.2:8001/api/v1/doll/guest/live');
  expect(socket.protocols).toBeUndefined();

  socket.serverOpen();
  socket.serverMessage(JSON.stringify({
    seq: 1, type: 'device.state',
    data: { slot: 'A', status: 'online', breathing: true, updated_at: 1 },
  }));
  expect(events).toHaveLength(1);
  expect(events[0].type).toBe('device.state');
  expect(events[0].payload).toMatchObject({ slot: 'A', breathing: true });
  client.disconnect();
});

test('connects owner channel with subprotocol token and maps device frames', async () => {
  const statuses: Array<{ status: RealtimeStatus; seq: number | null }> = [];
  const events: RealtimeEventEnvelope[] = [];
  const client = createUserLiveRealtimeClient('user-1', {
    baseUrl: 'http://10.0.0.2:8001',
    getAccessToken: async () => 'tok-abc',
    WebSocketImpl: (url, protocols) => new FakeWebSocket(url, protocols),
  });
  client.subscribeStatus((status, seq) => statuses.push({ status, seq }));
  client.subscribe((event) => events.push(event));

  client.connect('user-1', null);
  await flush();

  expect(FakeWebSocket.instances).toHaveLength(1);
  const socket = FakeWebSocket.instances[0];
  expect(socket.url).toBe(
    'ws://10.0.0.2:8001/api/v1/users/live/user-1',
  );
  expect(socket.protocols).toEqual(['timemate', 'tok-abc']);
  expect(client.getStatus()).toBe('connecting');

  socket.serverOpen();
  expect(client.getStatus()).toBe('connected');
  expect(statuses.map((entry) => entry.status)).toContain('connected');

  socket.serverMessage(
    JSON.stringify({
      seq: 3,
      type: 'device.tentative_alert',
      data: {
        id: 'alert-1',
        event_id: 'evt-1',
        slot: 'A',
        duration_ms: 2500,
        confidence: 0.9,
        occurred_at: 1730000000,
        created_at: 1730000001,
      },
    }),
  );
  expect(events).toHaveLength(1);
  expect(events[0].seq).toBe(3);
  expect(events[0].type).toBe('device.tentative_alert');
  expect(events[0].payload).toMatchObject({
    id: 'alert-1',
    eventId: 'evt-1',
    slot: 'A',
    durationMs: 2500,
  });
  expect(client.getLastSeq()).toBe(3);

  client.disconnect();
});

test('resync frame notifies onResync without emitting an event', async () => {
  const events: RealtimeEventEnvelope[] = [];
  const resyncs: number[] = [];
  const client = createUserLiveRealtimeClient('user-1', {
    baseUrl: 'http://10.0.0.2:8001',
    getAccessToken: async () => 'tok-abc',
    WebSocketImpl: (url, protocols) => new FakeWebSocket(url, protocols),
    onResync: (seq) => resyncs.push(seq),
  });
  client.subscribe((event) => events.push(event));
  client.connect('user-1', null);
  await flush();
  const socket = FakeWebSocket.instances[0];
  socket.serverMessage(JSON.stringify({ type: 'resync', seq: 9 }));
  expect(resyncs).toEqual([9]);
  expect(events).toHaveLength(0);
  expect(client.getLastSeq()).toBe(9);
  client.disconnect();
});

test('malformed frames are ignored and do not kill the socket', async () => {
  const events: RealtimeEventEnvelope[] = [];
  const client = createUserLiveRealtimeClient('user-1', {
    baseUrl: 'http://10.0.0.2:8001',
    getAccessToken: async () => 'tok-abc',
    WebSocketImpl: (url, protocols) => new FakeWebSocket(url, protocols),
  });
  client.subscribe((event) => events.push(event));
  client.connect('user-1', null);
  await flush();
  const socket = FakeWebSocket.instances[0];
  socket.serverOpen();
  socket.serverMessage('not-json');
  socket.serverMessage(JSON.stringify({ type: 'device.state' }));
  expect(events).toHaveLength(0);
  expect(client.getStatus()).toBe('connected');
  client.disconnect();
});

test('missing access token stays disconnected without opening a socket', async () => {
  const client = createUserLiveRealtimeClient('user-1', {
    baseUrl: 'http://10.0.0.2:8001',
    getAccessToken: async () => null,
    WebSocketImpl: (url, protocols) => new FakeWebSocket(url, protocols),
  });
  client.connect('user-1', null);
  await flush();
  expect(FakeWebSocket.instances).toHaveLength(0);
  expect(client.getStatus()).toBe('disconnected');
});

test('reconnects with since_seq after an unexpected close', async () => {
  jest.useFakeTimers();
  const client = createUserLiveRealtimeClient('user-1', {
    baseUrl: 'http://10.0.0.2:8001',
    getAccessToken: async () => 'tok-abc',
    WebSocketImpl: (url, protocols) => new FakeWebSocket(url, protocols),
  });
  client.connect('user-1', null);
  await flush();
  const first = FakeWebSocket.instances[0];
  first.serverOpen();
  first.serverMessage(JSON.stringify({ seq: 4, type: 'device.state', data: { status: 'online' } }));
  first.serverClose(1006);
  expect(client.getStatus()).toBe('reconnecting');

  await jest.advanceTimersByTimeAsync(1000);
  expect(FakeWebSocket.instances).toHaveLength(2);
  const second = FakeWebSocket.instances[1];
  expect(second.url).toBe(
    'ws://10.0.0.2:8001/api/v1/users/live/user-1?since_seq=4',
  );
  second.serverOpen();
  expect(client.getStatus()).toBe('connected');
  client.disconnect();
});

test('auth rejection (4403) stops without retrying, and disconnect cancels timers', async () => {
  jest.useFakeTimers();
  const client = createUserLiveRealtimeClient('user-1', {
    baseUrl: 'http://10.0.0.2:8001',
    getAccessToken: async () => 'tok-abc',
    WebSocketImpl: (url, protocols) => new FakeWebSocket(url, protocols),
  });
  client.connect('user-1', null);
  await flush();
  FakeWebSocket.instances[0].serverClose(WS_AUTH_CLOSE_CODE);
  await jest.advanceTimersByTimeAsync(5000);
  expect(FakeWebSocket.instances).toHaveLength(1);
  expect(client.getStatus()).toBe('disconnected');

  // Explicit reconnect starts a fresh attempt after auth rejection.
  client.connect('user-1', null);
  await flush();
  expect(FakeWebSocket.instances).toHaveLength(2);
  const second = FakeWebSocket.instances[1];
  second.serverClose(1006);
  client.disconnect();
  await jest.advanceTimersByTimeAsync(5000);
  expect(FakeWebSocket.instances).toHaveLength(2);
  expect(client.getStatus()).toBe('disconnected');
});
