import { snakeToCamelKeys } from './contract';

/**
 * WebSocket envelope parser for the backend `{seq, type, data}` frames
 * (apps/api/API.md). `resync` frames carry only `{type, seq}`.
 * This is the parse layer for INT-M1-02 (#18); no live socket is opened here.
 */
export interface WsEnvelope<T = Record<string, unknown>> {
  seq: number;
  type: string;
  data?: T;
}

export class WsEnvelopeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'WsEnvelopeError';
  }
}

export function parseWsEnvelope<T = Record<string, unknown>>(
  raw: string | unknown,
): WsEnvelope<T> {
  let parsed: unknown = raw;
  if (typeof raw === 'string') {
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new WsEnvelopeError('WS frame is not valid JSON');
    }
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new WsEnvelopeError('WS frame must be an object');
  }
  const frame = parsed as Record<string, unknown>;
  const { seq, type, data } = frame;
  if (typeof type !== 'string' || type.length === 0) {
    throw new WsEnvelopeError('WS frame missing type');
  }
  if (typeof seq !== 'number' || !Number.isInteger(seq) || seq < 0) {
    throw new WsEnvelopeError('WS frame seq must be a non-negative integer');
  }
  if (data === undefined) {
    return { seq, type };
  }
  return { seq, type, data: snakeToCamelKeys<T>(data) };
}

export function isWsResync(event: WsEnvelope): boolean {
  return event.type === 'resync';
}
