import { expect, test } from '@jest/globals';
import {
  camelToSnakeKeys,
  isoToUnixSeconds,
  msToUnixSeconds,
  snakeToCamelKeys,
  unixSecondsToIso,
  unixSecondsToMs,
} from '../src/transport/contract';
import { parseSseChunk } from '../src/transport/sseClient';
import { parseWsEnvelope } from '../src/transport/wsEnvelope';

test('snake_case keys convert to camelCase recursively, values untouched', () => {
  const input = {
    access_token: 'tok',
    user_id: 'u1',
    relationship: {
      couple_id: 'c1',
      unlinked_at: 1766102400,
      monitoring_consent_at: null,
    },
    messages: [{ sender_id: 'u1', content: 'hello_world 你好', read_by: ['u2'] }],
    nickname: 'snake_case_name',
  };
  expect(snakeToCamelKeys(input)).toEqual({
    accessToken: 'tok',
    userId: 'u1',
    relationship: { coupleId: 'c1', unlinkedAt: 1766102400, monitoringConsentAt: null },
    messages: [{ senderId: 'u1', content: 'hello_world 你好', readBy: ['u2'] }],
    nickname: 'snake_case_name',
  });
});

test('camelCase keys convert back to snake_case (Id -> id)', () => {
  expect(
    camelToSnakeKeys({
      clientRequestId: 'r1',
      confirmRelease: 'c-old',
      avatarUrl: null,
      scheduledDeliverAt: 1766102400,
    }),
  ).toEqual({
    client_request_id: 'r1',
    confirm_release: 'c-old',
    avatar_url: null,
    scheduled_deliver_at: 1766102400,
  });
});

test('preserveSubtreeKeys leaves user-defined key spaces untouched', () => {
  const input = {
    metadata_json: { my_custom_key: 1, nested_value: { another_key: 2 } },
    message_type: 'text',
  };
  expect(snakeToCamelKeys(input, { preserveSubtreeKeys: ['metadata_json'] })).toEqual({
    metadataJson: { my_custom_key: 1, nested_value: { another_key: 2 } },
    messageType: 'text',
  });
});

test('unix whole seconds convert to/from ISO and ms, null-safe', () => {
  expect(unixSecondsToIso(1766102400)).toBe('2025-12-19T00:00:00.000Z');
  expect(unixSecondsToIso(null)).toBeNull();
  expect(unixSecondsToIso(undefined)).toBeNull();
  expect(isoToUnixSeconds('2025-12-19T00:00:00.000Z')).toBe(1766102400);
  expect(isoToUnixSeconds(null)).toBeNull();
  expect(unixSecondsToMs(1766102400)).toBe(1766102400000);
  expect(msToUnixSeconds(1766102400999)).toBe(1766102400);
  expect(() => unixSecondsToIso(Number.NaN)).toThrow();
});

test('parseSseChunk supports backend event: lines with snake_case data', () => {
  const wire =
    'event: meta\ndata: {}\n\n' +
    'event: delta\ndata: {"content":"你好"}\n\n' +
    'event: done\ndata: {"content":"你好","structured_blocks":[],"safety_card":false}\n\n';
  const { events, remainder } = parseSseChunk('', wire);
  expect(remainder).toBe('');
  expect(events).toEqual([
    { type: 'meta', conversationId: null, messageId: null, clientRequestId: null },
    { type: 'delta', text: '你好' },
    { type: 'done', text: '你好', structuredBlocks: [] },
  ]);
});

test('parseSseChunk handles event: frames split across chunks and support card', () => {
  const step1 = parseSseChunk('', 'event: del');
  expect(step1.events).toEqual([]);
  const step2 = parseSseChunk(step1.remainder, 'ta\ndata: {"type":"support"}\n\n');
  expect(step2.events).toEqual([{ type: 'delta', text: '', safetyCard: true }]);
});

test('parseSseChunk keeps legacy data-only frames working', () => {
  const { events } = parseSseChunk('', 'data: {"type":"delta","text":"hi"}\n\n');
  expect(events).toEqual([{ type: 'delta', text: 'hi' }]);
});

test('parseWsEnvelope parses {seq,type,data} and converts data keys', () => {
  const event = parseWsEnvelope(
    JSON.stringify({
      seq: 7,
      type: 'message.new',
      data: { id: 'm1', couple_id: 'c1', sender_id: 'u1', content: 'hi_there', created_at: 1766102400 },
    }),
  );
  expect(event).toEqual({
    seq: 7,
    type: 'message.new',
    data: { id: 'm1', coupleId: 'c1', senderId: 'u1', content: 'hi_there', createdAt: 1766102400 },
  });
});

test('parseWsEnvelope accepts resync without data and rejects malformed frames', () => {
  expect(parseWsEnvelope('{"type":"resync","seq":0}')).toEqual({ seq: 0, type: 'resync' });
  expect(() => parseWsEnvelope('{"type":"message.new"}')).toThrow();
  expect(() => parseWsEnvelope('{"seq":-1,"type":"message.new","data":{}}')).toThrow();
  expect(() => parseWsEnvelope('not json')).toThrow();
  expect(() => parseWsEnvelope('{"seq":1.5,"type":"message.new","data":{}}')).toThrow();
});

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { EMOTION_KEYS } from '../src/assets/placeholderSpec';

test('12 心情枚举跨栈一致：前端 EMOTION_KEYS 与后端 shared.EMOTIONS 相同（S1）', () => {
  const sharedPy = readFileSync(
    join(__dirname, '..', '..', 'api', 'app', 'shared.py'),
    'utf8',
  );
  const block = sharedPy.match(/EMOTIONS=\(([^)]*)\)/);
  expect(block).not.toBeNull();
  const backendEmotions = [...(block?.[1].matchAll(/'([a-z_]+)'/g) ?? [])].map(
    (m) => m[1],
  );
  expect(backendEmotions).toEqual([...EMOTION_KEYS]);
  expect(EMOTION_KEYS).toHaveLength(12);
});
