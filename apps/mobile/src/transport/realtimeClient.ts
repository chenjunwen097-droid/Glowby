import type { RealtimeEventEnvelope } from '../contracts/api';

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
