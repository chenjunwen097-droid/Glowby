import { expect, test } from '@jest/globals';
import { EMOTION_KEYS, type EmotionKey } from '../src/assets/placeholderSpec';
import {
  EMOTION_LABELS,
  STATUS_CARD_MAX_NOTE_LENGTH,
  STATUS_CARD_TTL_MS,
  createStatusCard,
  getHomeStatusLayout,
  getRemainingHoursLabel,
  isStatusCardActive,
  validateStatusCardNote,
} from '../src/state/statusCard';

test('EMOTION_LABELS covers all 12 EMOTION_KEYS with canonical Chinese labels', () => {
  expect(Object.keys(EMOTION_LABELS)).toHaveLength(12);
  for (const key of EMOTION_KEYS) {
    expect(EMOTION_LABELS[key]).toBeTruthy();
  }
  const expectedSubset: Partial<Record<EmotionKey, string>> = {
    joy: '开心',
    excited: '兴奋',
    missing: '想念',
    calm: '平静',
    expecting: '期待',
    cozy: '惬意',
    tired: '疲惫',
    sad: '委屈',
    heartbroken: '伤心',
    anxious: '焦虑',
    angry: '生气',
    confused: '迷茫',
  };
  expect(EMOTION_LABELS).toEqual(expectedSubset);
});

test('validateStatusCardNote enforces 1..120 character limit', () => {
  expect(STATUS_CARD_MAX_NOTE_LENGTH).toBe(120);
  expect(validateStatusCardNote('')).toEqual({
    valid: false,
    remaining: 120,
    error: '写点此刻的心情吧',
  });
  expect(validateStatusCardNote('   ')).toEqual({
    valid: false,
    remaining: 117,
    error: '写点此刻的心情吧',
  });

  const exact120 = '心'.repeat(120);
  expect(validateStatusCardNote(exact120)).toEqual({
    valid: true,
    remaining: 0,
    error: null,
  });

  const over121 = '心'.repeat(121);
  expect(validateStatusCardNote(over121)).toEqual({
    valid: false,
    remaining: -1,
    error: '最多输入 120 字',
  });
});

test('createStatusCard sets 48h TTL and tracks expiry and layout states', () => {
  expect(STATUS_CARD_TTL_MS).toBe(48 * 60 * 60 * 1000);
  const nowMs = Date.UTC(2026, 11, 19, 2, 0, 0);

  const card = createStatusCard({
    authorId: 'u-1',
    emotion: 'missing',
    note: '想你了',
    photoUrl: null,
    nowMs,
  });

  expect(isStatusCardActive(card, nowMs)).toBe(true);
  expect(isStatusCardActive(card, nowMs + STATUS_CARD_TTL_MS - 1)).toBe(true);
  expect(isStatusCardActive(card, nowMs + STATUS_CARD_TTL_MS)).toBe(false);

  expect(getRemainingHoursLabel(card, nowMs)).toBe('剩余 48 小时');
  expect(getRemainingHoursLabel(card, nowMs + 47 * 60 * 60 * 1000 + 30 * 60 * 1000)).toBe(
    '即将下线',
  );
  expect(getRemainingHoursLabel(card, nowMs + STATUS_CARD_TTL_MS)).toBe('已下线');

  expect(getHomeStatusLayout(null, null, nowMs)).toBe('empty');
  expect(getHomeStatusLayout(card, null, nowMs)).toBe('single');
  expect(getHomeStatusLayout(null, card, nowMs)).toBe('single');
  expect(getHomeStatusLayout(card, card, nowMs)).toBe('pair');
  expect(getHomeStatusLayout(card, null, nowMs + STATUS_CARD_TTL_MS)).toBe('empty');
});
