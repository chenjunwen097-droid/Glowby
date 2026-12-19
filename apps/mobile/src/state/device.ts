// Pure phone-side state for the conflict-voice device integration.
//
// Two independent concerns live here:
//   1. Pause control for breathing guidance (ported from the standalone
//      phone prototype): the phone never runs its own countdown — the display
//      follows the own-slot node's echoed `device.state.breathing`. A press
//      asks the backend to publish {"cmd":"breathing","active":<target>} to
//      both slots, then waits up to PAUSE_ACK_TIMEOUT_MS for the echo.
//   2. Owner-only tentative alerts from the acoustic detector. Alerts are
//      metadata only and non-scoring (ADR-0005): confidence is deliberately
//      dropped here so no UI can render a score.

export const PAUSE_ACK_TIMEOUT_MS = 2000;

export type DeviceConnectionStatus =
  | 'disconnected'
  | 'connecting'
  | 'connected'
  | 'reconnecting';

export type DeviceNodeStatus = 'online' | 'offline';

export interface PauseControlState {
  /** Last state-derived breathing flag from the own-slot node. */
  breathing: boolean;
  /** A breathing command was published and is awaiting own-node confirmation. */
  pending: boolean;
  pendingTarget: boolean | null;
  pendingSinceMs: number;
  /** Local-only user notice, e.g. "未送达"; never sent to the device. */
  notice: string | null;
}

export function initialPauseControl(): PauseControlState {
  return {
    breathing: false,
    pending: false,
    pendingTarget: null,
    pendingSinceMs: 0,
    notice: null,
  };
}

export interface PauseAvailability {
  enabled: boolean;
  reason: string | null;
}

/**
 * The pause control is only usable while the phone's realtime channel is
 * connected and its own slot node reports online; otherwise it is disabled
 * with a short reason.
 */
export function canUsePause(
  connStatus: DeviceConnectionStatus | string,
  deviceStatus: DeviceNodeStatus | string,
): PauseAvailability {
  if (connStatus !== 'connected') {
    return { enabled: false, reason: '未连接' };
  }
  if (deviceStatus !== 'online') {
    return { enabled: false, reason: '设备离线' };
  }
  return { enabled: true, reason: null };
}

/** Applies an incoming retained state update; the display always follows the device. */
export function receiveDeviceState(
  state: PauseControlState,
  breathing: boolean,
): PauseControlState {
  if (state.breathing === breathing && !(state.pending && state.pendingTarget === breathing)) {
    return state;
  }
  const next: PauseControlState = { ...state, breathing };
  if (next.pending && next.pendingTarget === breathing) {
    next.pending = false;
    next.pendingTarget = null;
    next.pendingSinceMs = 0;
    next.notice = null;
  }
  return next;
}

/** Handles a press; returns `publish` = the active value to send, or null for a no-op. */
export function pressPause(
  state: PauseControlState,
  nowMs: number,
  opts: { enabled: boolean },
): { state: PauseControlState; publish: boolean | null } {
  if (!opts.enabled || state.pending) {
    return { state, publish: null };
  }
  const target = !state.breathing;
  return {
    state: {
      ...state,
      pending: true,
      pendingTarget: target,
      pendingSinceMs: nowMs,
      notice: null,
    },
    publish: target,
  };
}

/** Checks the acknowledgement deadline (at exactly PAUSE_ACK_TIMEOUT_MS -> "未送达"). */
export function pollPause(
  state: PauseControlState,
  nowMs: number,
): { state: PauseControlState; timedOut: boolean } {
  if (!state.pending || nowMs - state.pendingSinceMs < PAUSE_ACK_TIMEOUT_MS) {
    return { state, timedOut: false };
  }
  return {
    state: {
      ...state,
      pending: false,
      pendingTarget: null,
      pendingSinceMs: 0,
      notice: '未送达',
    },
    timedOut: true,
  };
}

/** On realtime disconnect a pending press is abandoned without retry/queue. */
export function cancelPending(state: PauseControlState): PauseControlState {
  if (!state.pending) return state;
  return { ...state, pending: false, pendingTarget: null, pendingSinceMs: 0 };
}

/** Marks a pending press as failed locally (e.g. REST publish rejected). */
export function failPending(state: PauseControlState, notice = '未送达'): PauseControlState {
  if (!state.pending) return state;
  return { ...state, pending: false, pendingTarget: null, pendingSinceMs: 0, notice };
}

export type DeviceSlot = 'A' | 'B';

/** Owner-only tentative alert (metadata only, no confidence, no audio). */
export interface DeviceAlert {
  id: string;
  eventId: string;
  slot: DeviceSlot;
  durationMs: number;
  occurredAtMs: number | null;
  createdAt: string | null;
}

export interface DeviceStatePayload {
  slot?: string;
  status?: string;
  breathing?: boolean;
  updatedAt?: string | number | null;
  updated_at?: string | number | null;
}

export interface DeviceTentativeAlertPayload {
  id?: string;
  eventId?: string;
  event_id?: string;
  slot?: string;
  durationMs?: number;
  duration_ms?: number;
  occurredAt?: number | null;
  occurred_at?: number | null;
  createdAt?: string | number | null;
  created_at?: string | number | null;
}

function pick<T>(camel: T | undefined, snake: T | undefined): T | undefined {
  return camel !== undefined ? camel : snake;
}

function toIsoOrNull(value: string | number | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string') return value;
  if (!Number.isFinite(value)) return null;
  return new Date(value * 1000).toISOString();
}

/**
 * Normalises a `device.tentative_alert` payload. Returns null when the payload
 * lacks identifiers. `confidence` is intentionally ignored (ADR-0005).
 */
export function toDeviceAlert(payload: DeviceTentativeAlertPayload): DeviceAlert | null {
  const eventId = pick(payload.eventId, payload.event_id);
  const id = payload.id ?? eventId;
  const slot = payload.slot === 'B' ? 'B' : payload.slot === 'A' ? 'A' : null;
  if (!id || !eventId || !slot) return null;
  const durationMs = pick(payload.durationMs, payload.duration_ms);
  const occurredAt = pick(payload.occurredAt, payload.occurred_at);
  return {
    id,
    eventId,
    slot,
    durationMs: typeof durationMs === 'number' && Number.isFinite(durationMs) ? durationMs : 0,
    occurredAtMs:
      typeof occurredAt === 'number' && Number.isFinite(occurredAt) ? occurredAt : null,
    createdAt: toIsoOrNull(pick(payload.createdAt, payload.created_at)),
  };
}

export type DeviceAlertAction =
  | { type: 'RECEIVE'; alert: DeviceAlert }
  | { type: 'DISMISS'; id: string }
  | { type: 'RESET' };

export const MAX_DEVICE_ALERTS = 20;

export function reduceDeviceAlerts(
  alerts: DeviceAlert[],
  action: DeviceAlertAction,
): DeviceAlert[] {
  if (action.type === 'RESET') return [];
  if (action.type === 'DISMISS') return alerts.filter((alert) => alert.id !== action.id);
  const { alert } = action;
  if (alerts.some((existing) => existing.id === alert.id || existing.eventId === alert.eventId)) {
    return alerts;
  }
  return [alert, ...alerts].slice(0, MAX_DEVICE_ALERTS);
}
