import { expect, test } from '@jest/globals';
import {
  MAX_DEVICE_ALERTS,
  PAUSE_ACK_TIMEOUT_MS,
  canUsePause,
  cancelPending,
  failPending,
  initialPauseControl,
  pollPause,
  pressPause,
  receiveDeviceState,
  reduceDeviceAlerts,
  toDeviceAlert,
  type DeviceAlert,
} from '../src/state/device';

test('pause control is only enabled when realtime is connected and the node is online', () => {
  expect(canUsePause('connected', 'online')).toEqual({ enabled: true, reason: null });
  expect(canUsePause('disconnected', 'online')).toEqual({ enabled: false, reason: '未连接' });
  expect(canUsePause('connecting', 'online')).toEqual({ enabled: false, reason: '未连接' });
  expect(canUsePause('connected', 'offline')).toEqual({ enabled: false, reason: '设备离线' });
});

test('press publishes the inverse of the state-derived breathing flag', () => {
  const start = initialPauseControl();
  const on = pressPause(start, 1000, { enabled: true });
  expect(on.publish).toBe(true);
  expect(on.state.pending).toBe(true);
  expect(on.state.pendingTarget).toBe(true);
  expect(on.state.pendingSinceMs).toBe(1000);

  // Disabled or already pending presses are no-ops.
  expect(pressPause(start, 1000, { enabled: false }).publish).toBeNull();
  expect(pressPause(on.state, 1100, { enabled: true }).publish).toBeNull();
});

test('device state echo confirms a pending press and clears the notice', () => {
  const pressed = pressPause(initialPauseControl(), 1000, { enabled: true }).state;
  const confirmed = receiveDeviceState(pressed, true);
  expect(confirmed.breathing).toBe(true);
  expect(confirmed.pending).toBe(false);
  expect(confirmed.pendingTarget).toBeNull();
  expect(confirmed.notice).toBeNull();

  // Unsolicited state (cap expiry, re-conflict, mute, partner press) moves breathing.
  const unsolicited = receiveDeviceState(confirmed, false);
  expect(unsolicited.breathing).toBe(false);
  expect(unsolicited.pending).toBe(false);
});

test('ack deadline is exactly PAUSE_ACK_TIMEOUT_MS and failure shows 未送达 without changing display', () => {
  const pressed = pressPause(initialPauseControl(), 1000, { enabled: true }).state;
  expect(pollPause(pressed, 1000 + PAUSE_ACK_TIMEOUT_MS - 1).timedOut).toBe(false);
  const atDeadline = pollPause(pressed, 1000 + PAUSE_ACK_TIMEOUT_MS);
  expect(atDeadline.timedOut).toBe(true);
  expect(atDeadline.state.pending).toBe(false);
  expect(atDeadline.state.notice).toBe('未送达');
  expect(atDeadline.state.breathing).toBe(false);
  expect(atDeadline.state.pendingTarget).toBeNull();
});

test('disconnect and publish failure abandon a pending press without retry', () => {
  const pressed = pressPause(initialPauseControl(), 1000, { enabled: true }).state;
  const cancelled = cancelPending(pressed);
  expect(cancelled.pending).toBe(false);
  expect(cancelled.pendingTarget).toBeNull();
  expect(cancelled.notice).toBeNull();
  expect(cancelPending(cancelled)).toBe(cancelled);

  const failed = failPending(pressed);
  expect(failed.pending).toBe(false);
  expect(failed.notice).toBe('未送达');
  expect(failed.breathing).toBe(false);
});

test('toDeviceAlert normalises camel/snake payloads and drops confidence (non-scoring)', () => {
  const camel = toDeviceAlert({
    id: 'alert-1',
    eventId: 'cv-pair-A-1-1',
    slot: 'A',
    durationMs: 3200,
    occurredAt: 1700000000000,
    createdAt: 1700000000,
    // extra field from the wire payload must not survive into UI state
    ...({ confidence: 0.91 } as Record<string, unknown>),
  } as never);
  expect(camel).toEqual({
    id: 'alert-1',
    eventId: 'cv-pair-A-1-1',
    slot: 'A',
    durationMs: 3200,
    occurredAtMs: 1700000000000,
    createdAt: '2023-11-14T22:13:20.000Z',
  });
  expect(camel && 'confidence' in camel).toBe(false);

  const snake = toDeviceAlert({
    event_id: 'cv-pair-B-2-1',
    slot: 'B',
    duration_ms: 2800,
    occurred_at: 1700000001000,
    created_at: '2023-11-14T22:13:21.000Z',
  });
  expect(snake).toEqual({
    id: 'cv-pair-B-2-1',
    eventId: 'cv-pair-B-2-1',
    slot: 'B',
    durationMs: 2800,
    occurredAtMs: 1700000001000,
    createdAt: '2023-11-14T22:13:21.000Z',
  });

  expect(toDeviceAlert({})).toBeNull();
  expect(toDeviceAlert({ id: 'x', eventId: 'cv', slot: 'C' })).toBeNull();
});

test('alert reducer dedupes by id/eventId, dismisses, resets and caps history', () => {
  const make = (n: number): DeviceAlert => ({
    id: `alert-${n}`,
    eventId: `cv-pair-A-${n}-1`,
    slot: 'A',
    durationMs: 3000,
    occurredAtMs: n,
    createdAt: null,
  });
  let alerts = reduceDeviceAlerts([], { type: 'RECEIVE', alert: make(1) });
  alerts = reduceDeviceAlerts(alerts, { type: 'RECEIVE', alert: make(1) });
  expect(alerts).toHaveLength(1);
  alerts = reduceDeviceAlerts(alerts, { type: 'RECEIVE', alert: make(2) });
  expect(alerts.map((a) => a.id)).toEqual(['alert-2', 'alert-1']);
  alerts = reduceDeviceAlerts(alerts, { type: 'DISMISS', id: 'alert-2' });
  expect(alerts.map((a) => a.id)).toEqual(['alert-1']);
  expect(reduceDeviceAlerts(alerts, { type: 'RESET' })).toEqual([]);

  let capped: DeviceAlert[] = [];
  for (let i = 0; i < MAX_DEVICE_ALERTS + 5; i += 1) {
    capped = reduceDeviceAlerts(capped, { type: 'RECEIVE', alert: make(i) });
  }
  expect(capped).toHaveLength(MAX_DEVICE_ALERTS);
  expect(capped[0].id).toBe(`alert-${MAX_DEVICE_ALERTS + 4}`);
});
