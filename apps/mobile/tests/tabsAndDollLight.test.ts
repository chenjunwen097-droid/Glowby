import { expect, test } from '@jest/globals';
import {
  DOLL_LIGHT_MATRIX_ORDER,
  DOLL_LIGHT_META,
  DOLL_MISS_PULSE_WINDOW_MS,
  clampBrightnessPercent,
  shouldSuppressNonUrgentAlert,
} from '../src/state/dollLight';
import {
  formatConversationPreview,
  shouldShowPartnerConversation,
} from '../src/state/messagesSummary';
import { DOLL_LIGHT_COLORS } from '../src/theme/tokens';

test('doll light matrix covers all 8 canonical states using single-source colors', () => {
  expect(DOLL_LIGHT_MATRIX_ORDER).toEqual([
    'miss',
    'out',
    'presleep',
    'sleep',
    'home',
    'lost',
    'idle',
    'dnd',
  ]);
  for (const state of DOLL_LIGHT_MATRIX_ORDER) {
    expect(DOLL_LIGHT_META[state].color).toBe(DOLL_LIGHT_COLORS[state]);
    expect(DOLL_LIGHT_META[state].label).toBeTruthy();
  }
  expect(DOLL_LIGHT_META.dnd.label).toBe('守夜');
  expect(DOLL_LIGHT_META.dnd.color).toBe('#000000');
});

test('miss 8s double pulse, brightness clamping, and dnd suppression behave accurately', () => {
  expect(DOLL_MISS_PULSE_WINDOW_MS).toBe(8000);
  expect(clampBrightnessPercent(0)).toBe(10);
  expect(clampBrightnessPercent(10)).toBe(10);
  expect(clampBrightnessPercent(65.4)).toBe(65);
  expect(clampBrightnessPercent(150)).toBe(100);

  // 想念双脉波形（呼吸打底叠加）见 tests/dollBigHeart.test.ts。

  expect(shouldSuppressNonUrgentAlert(true, 'home')).toBe(true);
  expect(shouldSuppressNonUrgentAlert(false, 'dnd')).toBe(true);
  expect(shouldSuppressNonUrgentAlert(false, 'home')).toBe(false);
});

test('messages summary hides partner for guest/unpaired and formats draft & media tags', () => {
  expect(shouldShowPartnerConversation('guest')).toBe(false);
  expect(shouldShowPartnerConversation('unpaired')).toBe(false);
  expect(shouldShowPartnerConversation('paired')).toBe(true);

  expect(
    formatConversationPreview({
      draft: '晚点打给你',
      lastMessage: { messageType: 'image', content: null },
    }),
  ).toBe('[草稿] 晚点打给你');

  expect(
    formatConversationPreview({
      draft: '   ',
      lastMessage: { messageType: 'voice', content: null },
    }),
  ).toBe('[语音]');

  expect(
    formatConversationPreview({
      draft: null,
      lastMessage: { messageType: 'image', content: null },
    }),
  ).toBe('[图片]');

  expect(
    formatConversationPreview({
      draft: null,
      lastMessage: { messageType: 'capsule', content: '绝对不能泄露的正文' },
    }),
  ).toBe('[情感胶囊]');

  expect(
    formatConversationPreview({
      draft: null,
      lastMessage: { messageType: 'text', content: '今天也想你' },
    }),
  ).toBe('今天也想你');

  expect(formatConversationPreview({ draft: null, lastMessage: null })).toBe('还没有消息');
});
