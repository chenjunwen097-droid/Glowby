import { expect, test } from '@jest/globals';
import {
  REALTIME_HEARTBEAT,
  buildRealtimeUrl,
  computeReconnectDelayMs,
} from '../src/transport/realtimeClient';
import { parseSseChunk } from '../src/transport/sseClient';

test('buildRealtimeUrl appends coupleId and optional since_seq', () => {
  expect(buildRealtimeUrl('wss://api.example.com/api/v1/messages/live', 'c1', null)).toBe(
    'wss://api.example.com/api/v1/messages/live/c1',
  );
  expect(buildRealtimeUrl('wss://api.example.com/api/v1/messages/live/', 'c1', 42)).toBe(
    'wss://api.example.com/api/v1/messages/live/c1?since_seq=42',
  );
});

test('computeReconnectDelayMs grows exponentially and caps at 30s', () => {
  expect(REALTIME_HEARTBEAT).toEqual({
    pingIntervalMs: 25000,
    pongTimeoutMs: 10000,
    ringBufferSize: 128,
  });
  expect(computeReconnectDelayMs(0)).toBe(1000);
  expect(computeReconnectDelayMs(1)).toBe(2000);
  expect(computeReconnectDelayMs(2)).toBe(4000);
  expect(computeReconnectDelayMs(10)).toBe(30000);
});

test('parseSseChunk handles split TCP chunks cleanly', () => {
  const chunk1 = 'data: {"type":"delta","text":"hi"}\n\ndata: {"type":"do';
  const step1 = parseSseChunk('', chunk1);
  expect(step1.events).toEqual([{ type: 'delta', text: 'hi' }]);
  expect(step1.remainder).toBe('data: {"type":"do');

  const chunk2 = 'ne"}\n\n';
  const step2 = parseSseChunk(step1.remainder, chunk2);
  expect(step2.events).toEqual([{ type: 'done' }]);
  expect(step2.remainder).toBe('');
});
