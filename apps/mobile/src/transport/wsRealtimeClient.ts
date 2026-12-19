/**
 * Hand-written WebSocket realtime client (owner-only channel).
 *
 * Backend contract (apps/api/app/main.py `user_live`):
 *   GET ws://<api>/api/v1/users/live/{user_id}?since_seq=<n>
 *   Auth: when no Authorization header is present (React Native cannot set
 *   WS request headers), the server reads subprotocols `['timemate', token]`
 *   and validates the access token itself. Frames are `{seq, type, data}`;
 *   `resync` frames carry only `{seq, type}`.
 *
 * This client maps those frames onto the app's `RealtimeEventEnvelope`
 * (`data` -> `payload`, snake_case keys -> camelCase) so DeviceProvider can
 * stay on the same listener shape as before.
 */
import type { RealtimeEventEnvelope, RealtimeEventType } from '../contracts/api';
import { createSecureTokenStorage } from './secureTokenStorage';
import {
  computeReconnectDelayMs,
  type RealtimeClient,
  type RealtimeListener,
  type RealtimeStatus,
  type RealtimeStatusListener,
} from './realtimeClient';
import { isWsResync, parseWsEnvelope } from './wsEnvelope';

/** Minimal structural WebSocket so tests can inject a fake implementation. */
export interface WsLike {
  onopen: ((event: unknown) => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  onerror: ((event: unknown) => void) | null;
  onclose: ((event: { code?: number; reason?: string }) => void) | null;
  close: (code?: number, reason?: string) => void;
}

export type WsFactory = (url: string, protocols?: string[]) => WsLike;

const defaultWsFactory: WsFactory = (url, protocols) => {
  const socket =
    protocols && protocols.length > 0
      ? new WebSocket(url, protocols)
      : new WebSocket(url);
  return socket as unknown as WsLike;
};

export const WS_AUTH_CLOSE_CODE = 4403;

export interface WsRealtimeClientOptions {
  /** Full WS URL for the current connection attempt. */
  buildUrl: (sinceSeq: number | null) => string;
  /**
   * Subprotocol list for the attempt (e.g. ['timemate', accessToken]).
   * Returning null/empty means there is no auth material: stay disconnected
   * instead of opening an unauthenticated socket or retrying in a loop.
   */
  getProtocols?: () => Promise<string[] | string | null | undefined>;
  /** Channel identifier echoed on envelopes (the user id for user channel). */
  channelId?: string;
  /** Allow an unauthenticated socket for test-phase guest debug. */
  anonymous?: boolean;
  WebSocketImpl?: WsFactory;
  /** Called when the server sends a `resync` frame (gap or fresh ring). */
  onResync?: (seq: number) => void;
  now?: () => number;
}

function normalizeProtocols(
  value: string[] | string | null | undefined,
): string[] | null {
  if (value === null || value === undefined) return null;
  const list = Array.isArray(value) ? value : [value];
  const filtered = list.filter((item) => typeof item === 'string' && item.length > 0);
  return filtered.length > 0 ? filtered : null;
}

export function createWsRealtimeClient(options: WsRealtimeClientOptions): RealtimeClient {
  const factory = options.WebSocketImpl ?? defaultWsFactory;
  const now = options.now ?? (() => Date.now());

  let status: RealtimeStatus = 'disconnected';
  let lastSeq: number | null = null;
  let desired = false;
  let attempt = 0;
  let socket: WsLike | null = null;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let generation = 0;

  const listeners = new Set<RealtimeListener>();
  const statusListeners = new Set<RealtimeStatusListener>();

  const notifyStatus = () => {
    statusListeners.forEach((listener) => {
      listener(status, lastSeq);
    });
  };

  const setStatus = (next: RealtimeStatus) => {
    if (status === next) return;
    status = next;
    notifyStatus();
  };

  const clearTimer = () => {
    if (reconnectTimer !== null) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
  };

  const scheduleReconnect = () => {
    if (!desired) return;
    setStatus('reconnecting');
    const delay = computeReconnectDelayMs(attempt);
    attempt += 1;
    clearTimer();
    const myGen = generation;
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      if (myGen !== generation || !desired) return;
      void open();
    }, delay);
  };

  const open = async () => {
    if (!desired) return;
    const myGen = ++generation;
    setStatus(attempt > 0 ? 'reconnecting' : 'connecting');

    let protocols: string[] | null = null;
    try {
      protocols = normalizeProtocols(
        options.getProtocols ? await options.getProtocols() : undefined,
      );
    } catch {
      protocols = null;
    }
    if (myGen !== generation || !desired) return;
    if (protocols === null && !options.anonymous) {
      desired = false;
      setStatus('disconnected');
      return;
    }

    let url: string;
    try {
      url = options.buildUrl(lastSeq);
    } catch {
      scheduleReconnect();
      return;
    }

    let ws: WsLike;
    try {
      ws = factory(url, protocols ?? undefined);
    } catch {
      scheduleReconnect();
      return;
    }
    socket = ws;
    desired = true;

    ws.onopen = () => {
      if (myGen !== generation) return;
      attempt = 0;
      setStatus('connected');
    };

    ws.onmessage = (event) => {
      if (myGen !== generation) return;
      let frame;
      try {
        frame = parseWsEnvelope(event.data as string | unknown);
      } catch {
        // Malformed frame: ignore it, keep the socket alive.
        return;
      }
      if (isWsResync(frame)) {
        lastSeq = frame.seq;
        options.onResync?.(frame.seq);
        notifyStatus();
        return;
      }
      lastSeq = frame.seq;
      const envelope: RealtimeEventEnvelope = {
        seq: frame.seq,
        type: frame.type as RealtimeEventType,
        coupleId: options.channelId ?? '',
        timestamp: new Date(now()).toISOString(),
        payload: (frame.data ?? {}) as unknown,
      };
      listeners.forEach((listener) => {
        listener(envelope);
      });
      notifyStatus();
    };

    ws.onerror = () => {
      // Close follows; either onclose (or the next attempt) drives state.
    };

    ws.onclose = (event) => {
      if (myGen !== generation) return;
      socket = null;
      if (!desired) {
        setStatus('disconnected');
        return;
      }
      if (event?.code === WS_AUTH_CLOSE_CODE) {
        // Token rejected: do not spin with a bad token; next connect() retries.
        desired = false;
        setStatus('disconnected');
        return;
      }
      scheduleReconnect();
    };
  };

  const disconnect = () => {
    desired = false;
    generation += 1;
    clearTimer();
    const ws = socket;
    socket = null;
    if (ws) {
      ws.onopen = null;
      ws.onmessage = null;
      ws.onerror = null;
      ws.onclose = null;
      try {
        ws.close(1000);
      } catch {
        // Already closed.
      }
    }
    setStatus('disconnected');
  };

  return {
    getStatus: () => status,
    getLastSeq: () => lastSeq,
    connect: (_channelId, sinceSeq = null) => {
      if (sinceSeq !== null && sinceSeq !== undefined) {
        lastSeq = sinceSeq;
      }
      if (desired && (status === 'connected' || status === 'connecting' || status === 'reconnecting')) {
        return;
      }
      desired = true;
      attempt = 0;
      clearTimer();
      void open();
    },
    disconnect,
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

export function toWsBaseUrl(httpBaseUrl: string): string {
  const trimmed = httpBaseUrl.replace(/\/+$/, '');
  if (/^https:\/\//i.test(trimmed)) return `wss://${trimmed.slice(8)}`;
  if (/^http:\/\//i.test(trimmed)) return `ws://${trimmed.slice(7)}`;
  return trimmed;
}

export function buildUserLiveUrl(baseWsUrl: string, userId: string, sinceSeq: number | null): string {
  const normalizedBase = baseWsUrl.replace(/\/+$/, '');
  const path = `${normalizedBase}/api/v1/users/live/${encodeURIComponent(userId)}`;
  if (sinceSeq === null || sinceSeq === undefined) {
    return path;
  }
  return `${path}?since_seq=${encodeURIComponent(String(sinceSeq))}`;
}

export interface UserLiveClientOptions {
  /** HTTP(S) API base; defaults to EXPO_PUBLIC_API_BASE_URL. */
  baseUrl?: string;
  getAccessToken?: () => Promise<string | null>;
  WebSocketImpl?: WsFactory;
  onResync?: (seq: number) => void;
  now?: () => number;
}

/**
 * Owner-only realtime client for `/api/v1/users/live/{user_id}`.
 * Carries `device.state` and `device.tentative_alert`; never couple events.
 */
export function createUserLiveRealtimeClient(
  userId: string,
  options: UserLiveClientOptions = {},
): RealtimeClient {
  const baseUrl = (
    options.baseUrl ??
    process.env.EXPO_PUBLIC_API_BASE_URL ??
    ''
  ).trim();
  const getAccessToken =
    options.getAccessToken ??
    (async () => {
      const tokens = await createSecureTokenStorage().getTokens();
      return tokens?.accessToken ?? null;
    });

  return createWsRealtimeClient({
    channelId: userId,
    buildUrl: (sinceSeq) => {
      if (!baseUrl) {
        throw new Error('Backend base URL is not configured');
      }
      return buildUserLiveUrl(toWsBaseUrl(baseUrl), userId, sinceSeq);
    },
    getProtocols: async () => {
      const token = await getAccessToken();
      return token ? ['timemate', token] : null;
    },
    WebSocketImpl: options.WebSocketImpl,
    onResync: options.onResync,
    now: options.now,
  });
}

export function buildGuestLiveUrl(baseWsUrl: string, sinceSeq: number | null): string {
  const normalizedBase = baseWsUrl.replace(/\/+$/, '');
  const path = `${normalizedBase}/api/v1/doll/guest/live`;
  if (sinceSeq === null || sinceSeq === undefined) {
    return path;
  }
  return `${path}?since_seq=${encodeURIComponent(String(sinceSeq))}`;
}

export interface GuestLiveClientOptions {
  /** HTTP(S) API base; defaults to EXPO_PUBLIC_API_BASE_URL. */
  baseUrl?: string;
  WebSocketImpl?: WsFactory;
  onResync?: (seq: number) => void;
  now?: () => number;
}

/**
 * Unauthenticated bench-debug channel for `/api/v1/doll/guest/live`.
 * Backend must enable DOLL_GUEST_DEBUG=1; there is no token or subprotocol.
 */
export function createGuestLiveRealtimeClient(
  options: GuestLiveClientOptions = {},
): RealtimeClient {
  const baseUrl = (
    options.baseUrl ??
    process.env.EXPO_PUBLIC_API_BASE_URL ??
    ''
  ).trim();

  return createWsRealtimeClient({
    channelId: 'guest',
    anonymous: true,
    buildUrl: (sinceSeq) => {
      if (!baseUrl) {
        throw new Error('Backend base URL is not configured');
      }
      return buildGuestLiveUrl(toWsBaseUrl(baseUrl), sinceSeq);
    },
    WebSocketImpl: options.WebSocketImpl,
    onResync: options.onResync,
    now: options.now,
  });
}
