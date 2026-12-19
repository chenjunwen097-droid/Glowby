import type { RealtimeEventEnvelope, RealtimeEventType } from '../contracts/api';
import { parseWsEnvelope } from './wsEnvelope';

export const REALTIME_HEARTBEAT = {
  pingIntervalMs: 25000,
  pongTimeoutMs: 10000,
  ringBufferSize: 128,
} as const;

export type RealtimeStatus = 'disconnected' | 'connecting' | 'connected' | 'reconnecting';

export type RealtimeListener = (event: RealtimeEventEnvelope) => void;
export type RealtimeStatusListener = (status: RealtimeStatus, lastSeq: number | null) => void;

export interface RealtimeClient {
  getStatus: () => RealtimeStatus;
  getLastSeq: () => number | null;
  connect: (coupleId: string, sinceSeq?: number | null) => void;
  disconnect: () => void;
  subscribe: (listener: RealtimeListener) => () => void;
  subscribeStatus: (listener: RealtimeStatusListener) => () => void;
  emitMockEvent?: (event: RealtimeEventEnvelope) => void;
}

export function buildRealtimeUrl(
  baseWsUrl: string,
  coupleId: string,
  sinceSeq: number | null = null,
): string {
  const normalizedBase = baseWsUrl.replace(/\/+$/, '');
  const path = `${normalizedBase}/${encodeURIComponent(coupleId)}`;
  if (sinceSeq === null || sinceSeq === undefined) {
    return path;
  }
  return `${path}?since_seq=${encodeURIComponent(String(sinceSeq))}`;
}

export function computeReconnectDelayMs(attempt: number): number {
  const safeAttempt = Math.max(0, Math.floor(attempt));
  return Math.min(30000, 1000 * Math.pow(2, safeAttempt));
}

export function httpBaseUrlToWsLiveUrl(
  apiBaseUrl: string,
  path = '/api/v1/messages/live',
): string {
  const trimmed = apiBaseUrl.trim().replace(/\/+$/, '');
  const wsOrigin = trimmed.replace(/^https:\/\//i, 'wss://').replace(/^http:\/\//i, 'ws://');
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return `${wsOrigin}${normalizedPath}`;
}

export interface WebSocketLike {
  addEventListener: (
    type: 'open' | 'message' | 'close' | 'error',
    handler: (event: any) => void,
  ) => void;
  removeEventListener: (
    type: 'open' | 'message' | 'close' | 'error',
    handler: (event: any) => void,
  ) => void;
  close: (code?: number, reason?: string) => void;
}

export interface WebSocketRealtimeClientConfig {
  baseWsUrl: string;
  getAccessToken: () => Promise<string | null>;
  createSocket?: (url: string, protocols?: string | string[]) => WebSocketLike;
  setTimeoutFn?: (fn: () => void, delayMs: number) => ReturnType<typeof setTimeout>;
  clearTimeoutFn?: (id: ReturnType<typeof setTimeout>) => void;
  connectTimeoutMs?: number;
}

const WS_CLOSE_AUTH_DENIED = 4403;
const DEFAULT_CONNECT_TIMEOUT_MS = 10_000;

/**
 * Real WebSocket client matching `apps/api/API.md`:
 * - Subprotocol auth `['timemate', accessToken]` (never puts tokens in URL)
 * - `?since_seq=` monotonic replay + `resync` envelope pass-through
 * - Exponential backoff reconnect (`1s..30s`), halted cleanly on `disconnect()` or `4403`
 * - Relies on server RFC 6455 ping/pong (`ws_ping_interval=25, ws_ping_timeout=10`)
 */
export function createWebSocketRealtimeClient(
  config: WebSocketRealtimeClientConfig,
): RealtimeClient {
  const createSocket =
    config.createSocket ??
    ((url: string, protocols?: string | string[]) =>
      new WebSocket(url, protocols) as unknown as WebSocketLike);
  const setTimeoutFn =
    config.setTimeoutFn ?? ((fn: () => void, delayMs: number) => setTimeout(fn, delayMs));
  const clearTimeoutFn =
    config.clearTimeoutFn ?? ((id: ReturnType<typeof setTimeout>) => clearTimeout(id));
  const connectTimeoutMs = config.connectTimeoutMs ?? DEFAULT_CONNECT_TIMEOUT_MS;

  let status: RealtimeStatus = 'disconnected';
  let lastSeq: number | null = null;
  let activeCoupleId: string | null = null;
  let socket: WebSocketLike | null = null;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let connectTimer: ReturnType<typeof setTimeout> | null = null;
  let attempt = 0;
  let generation = 0;
  let manuallyClosed = false;

  const listeners = new Set<RealtimeListener>();
  const statusListeners = new Set<RealtimeStatusListener>();

  const notifyStatus = () => {
    statusListeners.forEach((listener) => {
      listener(status, lastSeq);
    });
  };

  const clearConnectTimer = () => {
    if (connectTimer !== null) {
      clearTimeoutFn(connectTimer);
      connectTimer = null;
    }
  };

  const clearReconnectTimer = () => {
    clearConnectTimer();
    if (reconnectTimer !== null) {
      clearTimeoutFn(reconnectTimer);
      reconnectTimer = null;
    }
  };

  const teardownSocket = () => {
    if (socket) {
      const current = socket;
      socket = null;
      try {
        current.close(1000, 'client_disconnect');
      } catch {
        // Ignore close errors on already-closed sockets.
      }
    }
  };

  const scheduleReconnect = () => {
    if (manuallyClosed || !activeCoupleId || reconnectTimer !== null) {
      return;
    }
    const delay = computeReconnectDelayMs(attempt);
    attempt += 1;
    status = 'reconnecting';
    notifyStatus();
    reconnectTimer = setTimeoutFn(() => {
      reconnectTimer = null;
      if (manuallyClosed || !activeCoupleId) return;
      void openSocket(activeCoupleId);
    }, delay);
  };

  const openSocket = async (coupleId: string) => {
    const myGen = ++generation;
    let token: string | null = null;
    try {
      token = await config.getAccessToken();
    } catch {
      token = null;
    }
    if (manuallyClosed || myGen !== generation) {
      return;
    }
    if (!token) {
      status = 'disconnected';
      notifyStatus();
      return;
    }

    const url = buildRealtimeUrl(config.baseWsUrl, coupleId, lastSeq ?? 0);
    let nextSocket: WebSocketLike;
    try {
      nextSocket = createSocket(url, ['timemate', token]);
    } catch {
      scheduleReconnect();
      return;
    }

    socket = nextSocket;
    clearConnectTimer();
    if (connectTimeoutMs > 0) {
      connectTimer = setTimeoutFn(() => {
        connectTimer = null;
        if (socket !== nextSocket || manuallyClosed || status === 'connected') return;
        teardownSocket();
        scheduleReconnect();
      }, connectTimeoutMs);
    }

    const onOpen = () => {
      if (socket !== nextSocket || manuallyClosed) return;
      clearConnectTimer();
      attempt = 0;
      status = 'connected';
      notifyStatus();
    };

    const onMessage = (event: { data: unknown }) => {
      if (socket !== nextSocket || manuallyClosed) return;
      let env;
      try {
        env = parseWsEnvelope(event.data);
      } catch {
        return;
      }
      lastSeq = env.seq;
      const envelope: RealtimeEventEnvelope = {
        seq: env.seq,
        type: env.type as RealtimeEventType,
        coupleId,
        timestamp: new Date().toISOString(),
        payload: env.data ?? {},
      };
      listeners.forEach((listener) => {
        listener(envelope);
      });
      notifyStatus();
    };

    const onClose = (event: { code?: number }) => {
      if (socket !== nextSocket) return;
      clearConnectTimer();
      socket = null;
      if (manuallyClosed || event?.code === WS_CLOSE_AUTH_DENIED) {
        clearReconnectTimer();
        status = 'disconnected';
        notifyStatus();
        return;
      }
      scheduleReconnect();
    };

    const onError = () => {
      // Wait for close event to drive single reconnect scheduling.
    };

    nextSocket.addEventListener('open', onOpen);
    nextSocket.addEventListener('message', onMessage);
    nextSocket.addEventListener('close', onClose);
    nextSocket.addEventListener('error', onError);
  };

  return {
    getStatus: () => status,
    getLastSeq: () => lastSeq,
    connect: (coupleId, sinceSeq = null) => {
      const coupleChanged = activeCoupleId !== null && activeCoupleId !== coupleId;
      manuallyClosed = false;
      activeCoupleId = coupleId;
      if (coupleChanged) {
        lastSeq = null;
      }
      if (sinceSeq !== null && sinceSeq !== undefined) {
        lastSeq = sinceSeq;
      }
      clearReconnectTimer();
      teardownSocket();
      attempt = 0;
      status = 'connecting';
      notifyStatus();
      void openSocket(coupleId);
    },
    disconnect: () => {
      manuallyClosed = true;
      generation += 1;
      activeCoupleId = null;
      clearReconnectTimer();
      teardownSocket();
      status = 'disconnected';
      notifyStatus();
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    subscribeStatus: (listener) => {
      statusListeners.add(listener);
      return () => {
        statusListeners.delete(listener);
      };
    },
  };
}

export function createMockRealtimeClient(): RealtimeClient {
  let status: RealtimeStatus = 'disconnected';
  let lastSeq: number | null = null;
  const listeners = new Set<RealtimeListener>();
  const statusListeners = new Set<RealtimeStatusListener>();

  const notifyStatus = () => {
    statusListeners.forEach((listener) => {
      listener(status, lastSeq);
    });
  };

  return {
    getStatus: () => status,
    getLastSeq: () => lastSeq,
    connect: (_coupleId, sinceSeq = null) => {
      if (sinceSeq !== null && sinceSeq !== undefined) {
        lastSeq = sinceSeq;
      }
      status = 'connected';
      notifyStatus();
    },
    disconnect: () => {
      status = 'disconnected';
      notifyStatus();
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    subscribeStatus: (listener) => {
      statusListeners.add(listener);
      return () => {
        statusListeners.delete(listener);
      };
    },
    emitMockEvent: (event) => {
      lastSeq = event.seq;
      listeners.forEach((listener) => {
        listener(event);
      });
      notifyStatus();
    },
  };
}
