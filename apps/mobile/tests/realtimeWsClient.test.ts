import { describe, expect, test } from '@jest/globals';
import type { RealtimeEventEnvelope } from '../src/contracts/api';
import {
  createWebSocketRealtimeClient,
  httpBaseUrlToWsLiveUrl,
  type RealtimeStatus,
  type WebSocketLike,
} from '../src/transport/realtimeClient';

interface FakeSocket extends WebSocketLike {
  url: string;
  protocols?: string | string[];
  closed: boolean;
  open: () => void;
  message: (data: string) => void;
  closeFromServer: (code?: number) => void;
  fail: () => void;
}

function createFakeSocketFactory() {
  const sockets: FakeSocket[] = [];
  const createSocket = (url: string, protocols?: string | string[]): WebSocketLike => {
    const handlers: {
      open: Array<() => void>;
      message: Array<(ev: { data: unknown }) => void>;
      close: Array<(ev: { code?: number }) => void>;
      error: Array<() => void>;
    } = { open: [], message: [], close: [], error: [] };

    const socket: FakeSocket = {
      url,
      protocols,
      closed: false,
      addEventListener: (type, handler) => {
        if (type === 'open') handlers.open.push(handler as () => void);
        if (type === 'message') handlers.message.push(handler as (ev: { data: unknown }) => void);
        if (type === 'close') handlers.close.push(handler as (ev: { code?: number }) => void);
        if (type === 'error') handlers.error.push(handler as () => void);
      },
      removeEventListener: () => undefined,
      close: () => {
        socket.closed = true;
        handlers.close.forEach((fn) => fn({ code: 1000 }));
      },
      open: () => handlers.open.forEach((fn) => fn()),
      message: (data: string) => handlers.message.forEach((fn) => fn({ data })),
      closeFromServer: (code = 1006) => {
        socket.closed = true;
        handlers.close.forEach((fn) => fn({ code }));
      },
      fail: () => handlers.error.forEach((fn) => fn()),
    };
    sockets.push(socket);
    return socket;
  };
  return { sockets, createSocket };
}

function createManualTimers() {
  let nextId = 1;
  const tasks = new Map<number, { delay: number; fn: () => void }>();
  return {
    tasks,
    setTimeoutFn: (fn: () => void, delay: number) => {
      const id = nextId++;
      tasks.set(id, { delay, fn });
      return id as unknown as ReturnType<typeof setTimeout>;
    },
    clearTimeoutFn: (id: ReturnType<typeof setTimeout>) => {
      tasks.delete(id as unknown as number);
    },
    runNext: () => {
      const first = tasks.entries().next();
      if (first.done) return null;
      const [id, task] = first.value;
      tasks.delete(id);
      task.fn();
      return task.delay;
    },
  };
}

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe('httpBaseUrlToWsLiveUrl', () => {
  test('converts https/http origins cleanly and strips trailing slashes', () => {
    expect(httpBaseUrlToWsLiveUrl('https://api.mytimemateapp.com/')).toBe(
      'wss://api.mytimemateapp.com/api/v1/messages/live',
    );
    expect(httpBaseUrlToWsLiveUrl('http://127.0.0.1:8000', '/api/v1/room/live')).toBe(
      'ws://127.0.0.1:8000/api/v1/room/live',
    );
  });
});

describe('createWebSocketRealtimeClient', () => {
  test('connects using timemate subprotocol without leaking token in URL and parses snake_case frames', async () => {
    const { sockets, createSocket } = createFakeSocketFactory();
    const events: RealtimeEventEnvelope[] = [];
    const statuses: Array<[RealtimeStatus, number | null]> = [];

    const client = createWebSocketRealtimeClient({
      baseWsUrl: 'wss://api.mytimemateapp.com/api/v1/messages/live',
      getAccessToken: async () => 'secret-jwt-token',
      createSocket,
    });
    client.subscribe((e) => events.push(e));
    client.subscribeStatus((s, seq) => statuses.push([s, seq]));

    client.connect('couple-1', 0);
    await flush();

    expect(sockets).toHaveLength(1);
    expect(sockets[0].url).toBe('wss://api.mytimemateapp.com/api/v1/messages/live/couple-1?since_seq=0');
    expect(sockets[0].url).not.toContain('secret-jwt-token');
    expect(sockets[0].protocols).toEqual(['timemate', 'secret-jwt-token']);

    sockets[0].open();
    expect(client.getStatus()).toBe('connected');

    sockets[0].message('not-json{{{');
    sockets[0].message(
      JSON.stringify({
        seq: 42,
        type: 'message.new',
        data: { id: 'm1', sender_id: 'u2', message_type: 'text', content: '你好' },
      }),
    );

    expect(client.getLastSeq()).toBe(42);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      seq: 42,
      type: 'message.new',
      coupleId: 'couple-1',
      payload: { id: 'm1', senderId: 'u2', messageType: 'text', content: '你好' },
    });

    sockets[0].message(JSON.stringify({ seq: 50, type: 'resync' }));
    expect(client.getLastSeq()).toBe(50);
    expect(events[1]).toMatchObject({ seq: 50, type: 'resync', coupleId: 'couple-1' });
    expect(statuses.map((s) => s[0])).toContain('connecting');
    expect(statuses.map((s) => s[0])).toContain('connected');
  });

  test('reconnects with exponential backoff and ?since_seq=lastSeq, then resets backoff after open', async () => {
    const { sockets, createSocket } = createFakeSocketFactory();
    const timers = createManualTimers();

    const client = createWebSocketRealtimeClient({
      baseWsUrl: 'wss://api.mytimemateapp.com/api/v1/messages/live',
      getAccessToken: async () => 'tok',
      createSocket,
      setTimeoutFn: timers.setTimeoutFn,
      clearTimeoutFn: timers.clearTimeoutFn,
    });

    client.connect('couple-1', 5);
    await flush();
    sockets[0].open();
    sockets[0].message(JSON.stringify({ seq: 9, type: 'message.read', data: { id: 'm1' } }));

    sockets[0].closeFromServer(1006);
    expect(client.getStatus()).toBe('reconnecting');
    expect(timers.runNext()).toBe(1000);
    await flush();

    expect(sockets).toHaveLength(2);
    expect(sockets[1].url).toContain('since_seq=9');

    sockets[1].closeFromServer(1006);
    expect(timers.runNext()).toBe(2000);
    await flush();

    sockets[2].open();
    sockets[2].closeFromServer(1006);
    expect(timers.runNext()).toBe(1000);
  });

  test('disconnect cancels pending reconnect and never opens a new socket', async () => {
    const { sockets, createSocket } = createFakeSocketFactory();
    const timers = createManualTimers();

    const client = createWebSocketRealtimeClient({
      baseWsUrl: 'wss://api.mytimemateapp.com/api/v1/messages/live',
      getAccessToken: async () => 'tok',
      createSocket,
      setTimeoutFn: timers.setTimeoutFn,
      clearTimeoutFn: timers.clearTimeoutFn,
    });

    client.connect('couple-1', 0);
    await flush();
    sockets[0].open();
    sockets[0].closeFromServer(1006);
    expect(timers.tasks.size).toBe(1);

    client.disconnect();
    expect(client.getStatus()).toBe('disconnected');
    expect(timers.tasks.size).toBe(0);
    expect(sockets).toHaveLength(1);
  });

  test('stops retrying on 4403 auth close or missing access token', async () => {
    const { sockets, createSocket } = createFakeSocketFactory();
    const timers = createManualTimers();

    const client4403 = createWebSocketRealtimeClient({
      baseWsUrl: 'wss://api.mytimemateapp.com/api/v1/messages/live',
      getAccessToken: async () => 'expired-tok',
      createSocket,
      setTimeoutFn: timers.setTimeoutFn,
      clearTimeoutFn: timers.clearTimeoutFn,
    });
    client4403.connect('couple-1', 0);
    await flush();
    sockets[0].closeFromServer(4403);
    expect(client4403.getStatus()).toBe('disconnected');
    expect(timers.tasks.size).toBe(0);

    const noTokenClient = createWebSocketRealtimeClient({
      baseWsUrl: 'wss://api.mytimemateapp.com/api/v1/messages/live',
      getAccessToken: async () => null,
      createSocket,
    });
    noTokenClient.connect('couple-1', 0);
    await flush();
    expect(sockets).toHaveLength(1);
    expect(noTokenClient.getStatus()).toBe('disconnected');
  });
});
