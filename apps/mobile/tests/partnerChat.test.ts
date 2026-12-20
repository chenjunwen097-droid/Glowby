import { expect, test } from '@jest/globals';
import {
  EDIT_WINDOW_MS,
  MESSAGE_ACTION_LABELS,
  RECALL_WINDOW_MS,
  canDeleteForMe,
  canEditMessage,
  canRecallMessage,
  createDemoPartnerMessages,
  editMessage,
  formatMessageTime,
  getMessageActions,
  maMaiSheetHeight,
  maskMessageForViewer,
  quotePreviewFor,
  recallMessage,
  shouldTriggerQuoteReply,
  sortMessagesForInvertedList,
  type ChatMessage,
} from '../src/state/partnerChat';

// 2026-12-19 12:00:00 Asia/Shanghai == 04:00:00 UTC
const NOW = Date.UTC(2026, 11, 19, 4, 0, 0);
const ME = 'me';
const PARTNER = 'partner';

function textMsg(patch: Partial<ChatMessage> = {}): ChatMessage {
  return {
    id: 'm1',
    coupleId: 'c1',
    senderId: ME,
    messageType: 'text',
    content: '晚安',
    mediaUrl: null,
    source: 'chat',
    mediationSessionId: null,
    replyToId: null,
    createdAt: new Date(NOW).toISOString(),
    editedAt: null,
    recalledAt: null,
    favoriteAt: null,
    capsule: null,
    ...patch,
  };
}

function capsuleMsg(patch: Partial<ChatMessage> = {}): ChatMessage {
  return textMsg({
    id: 'cap1',
    messageType: 'capsule',
    content: '胶囊正文秘密',
    mediaUrl: 'file:///capsule.m4a',
    capsule: {
      capsuleSealed: true,
      scheduledDeliverAt: null,
      deliveredAt: new Date(NOW - 60 * 1000).toISOString(),
      capsuleOpenedAt: null,
      capsuleArchivedAt: null,
      emotion: 'missing',
      hasVoice: true,
      audioUrl: 'file:///capsule.m4a',
      transcript: '胶囊转写秘密',
    },
    ...patch,
  });
}

test('recall window: own text within 2 minutes inclusive, not after, never partner text', () => {
  expect(RECALL_WINDOW_MS).toBe(2 * 60 * 1000);
  const msg = textMsg();
  expect(canRecallMessage(msg, ME, NOW)).toBe(true);
  expect(canRecallMessage(msg, ME, NOW + RECALL_WINDOW_MS)).toBe(true);
  expect(canRecallMessage(msg, ME, NOW + RECALL_WINDOW_MS + 1)).toBe(false);
  expect(canRecallMessage(msg, PARTNER, NOW)).toBe(false);
  expect(canRecallMessage(textMsg({ senderId: PARTNER }), ME, NOW)).toBe(false);
  // Already recalled / invalid timestamp cannot be recalled again
  expect(
    canRecallMessage(textMsg({ recalledAt: new Date(NOW).toISOString() }), ME, NOW),
  ).toBe(false);
  expect(canRecallMessage(textMsg({ createdAt: 'not-a-date' }), ME, NOW)).toBe(false);
  // Clock skew: a message timestamped in the future is not recallable
  expect(canRecallMessage(textMsg(), ME, NOW - 1000)).toBe(false);

  const recalled = recallMessage(msg, ME, NOW + 1000);
  expect(recalled?.recalledAt).toBe(new Date(NOW + 1000).toISOString());
  expect(recalled?.content).toBeNull();
  expect(recallMessage(msg, ME, NOW + RECALL_WINDOW_MS + 1)).toBeNull();
});

test('edit window: own text within 15 minutes inclusive, marks edited, others excluded', () => {
  expect(EDIT_WINDOW_MS).toBe(15 * 60 * 1000);
  const msg = textMsg();
  expect(canEditMessage(msg, ME, NOW + EDIT_WINDOW_MS)).toBe(true);
  expect(canEditMessage(msg, ME, NOW + EDIT_WINDOW_MS + 1)).toBe(false);
  expect(canEditMessage(textMsg({ senderId: PARTNER }), ME, NOW)).toBe(false);
  expect(canEditMessage(textMsg({ messageType: 'voice' }), ME, NOW)).toBe(false);
  expect(canEditMessage(textMsg({ messageType: 'sticker' }), ME, NOW)).toBe(false);
  expect(
    canEditMessage(textMsg({ recalledAt: new Date(NOW).toISOString() }), ME, NOW),
  ).toBe(false);

  const edited = editMessage(msg, ME, '  晚安，好梦  ', NOW + 60 * 1000);
  expect(edited?.content).toBe('晚安，好梦');
  expect(edited?.editedAt).toBe(new Date(NOW + 60 * 1000).toISOString());
  expect(editMessage(msg, ME, '   ', NOW)).toBeNull();
  expect(editMessage(msg, ME, '太晚了', NOW + EDIT_WINDOW_MS + 1)).toBeNull();
});

test('single-side delete is always available, including old and partner messages', () => {
  const old = textMsg({ createdAt: new Date(NOW - 30 * 24 * 3600 * 1000).toISOString() });
  expect(canDeleteForMe(old, ME, NOW)).toBe(true);
  expect(canDeleteForMe(textMsg({ senderId: PARTNER }), ME, NOW)).toBe(true);
  expect(canDeleteForMe(capsuleMsg(), PARTNER, NOW)).toBe(true);
  expect(canDeleteForMe(textMsg({ deletedForViewerIds: [ME] }), ME, NOW)).toBe(false);
});

test('delivered capsule can never be recalled or edited, even inside the time windows', () => {
  const delivered = capsuleMsg(); // created at NOW, delivered 1 minute ago
  expect(canRecallMessage(delivered, ME, NOW)).toBe(false);
  expect(canEditMessage(delivered, ME, NOW)).toBe(false);
  expect(recallMessage(delivered, ME, NOW)).toBeNull();
  expect(editMessage(delivered, ME, '改一下', NOW)).toBeNull();
  // Delivered exactly at now (Asia/Shanghai boundary instant) is delivered
  const atBoundary = capsuleMsg({
    capsule: {
      capsuleSealed: true,
      scheduledDeliverAt: new Date(NOW).toISOString(),
      deliveredAt: new Date(NOW).toISOString(),
      capsuleOpenedAt: null,
      capsuleArchivedAt: null,
      emotion: null,
      hasVoice: false,
      audioUrl: null,
      transcript: null,
    },
  });
  expect(canRecallMessage(atBoundary, ME, NOW)).toBe(false);
});

test('undelivered scheduled capsule may be cancelled by sender before delivery only', () => {
  const scheduled = capsuleMsg({
    createdAt: new Date(NOW - 3600 * 1000).toISOString(),
    capsule: {
      capsuleSealed: true,
      scheduledDeliverAt: new Date(NOW + 3600 * 1000).toISOString(),
      deliveredAt: null,
      capsuleOpenedAt: null,
      capsuleArchivedAt: null,
      emotion: null,
      hasVoice: true,
      audioUrl: 'file:///capsule.m4a',
      transcript: '秘密',
    },
  });
  expect(canRecallMessage(scheduled, ME, NOW)).toBe(true);
  expect(canRecallMessage(scheduled, PARTNER, NOW)).toBe(false);
  expect(canEditMessage(scheduled, ME, NOW)).toBe(false);
});

test('unsealed or undelivered capsule is masked for recipient: no body, audio, transcript', () => {
  const fromPartner = capsuleMsg({ senderId: PARTNER });
  const masked = maskMessageForViewer(fromPartner, ME, NOW);
  expect(masked.content).toBeNull();
  expect(masked.mediaUrl).toBeNull();
  expect(masked.capsule?.audioUrl).toBeNull();
  expect(masked.capsule?.transcript).toBeNull();
  expect(masked.capsule?.hasVoice).toBe(true); // existence of voice is not secret
  expect(quotePreviewFor(fromPartner, ME, NOW)).toBe('[情感胶囊]');

  // Not yet delivered (scheduled in the future) is masked even if openedAt forged
  const future = capsuleMsg({
    senderId: PARTNER,
    capsule: {
      capsuleSealed: true,
      scheduledDeliverAt: new Date(NOW + 3600 * 1000).toISOString(),
      deliveredAt: null,
      capsuleOpenedAt: new Date(NOW).toISOString(),
      capsuleArchivedAt: null,
      emotion: null,
      hasVoice: true,
      audioUrl: 'file:///capsule.m4a',
      transcript: '秘密',
    },
  });
  expect(maskMessageForViewer(future, ME, NOW).content).toBeNull();

  // Delivered AND opened: recipient may see the content
  const opened = capsuleMsg({
    senderId: PARTNER,
    capsule: {
      capsuleSealed: false,
      scheduledDeliverAt: null,
      deliveredAt: new Date(NOW - 3600 * 1000).toISOString(),
      capsuleOpenedAt: new Date(NOW - 60 * 1000).toISOString(),
      capsuleArchivedAt: null,
      emotion: null,
      hasVoice: true,
      audioUrl: 'file:///capsule.m4a',
      transcript: '可以看的转写',
    },
  });
  expect(maskMessageForViewer(opened, ME, NOW).content).toBe('胶囊正文秘密');
  expect(maskMessageForViewer(opened, ME, NOW).capsule?.audioUrl).toBe('file:///capsule.m4a');

  // Recalled messages expose nothing to anyone
  const recalled = textMsg({ recalledAt: new Date(NOW).toISOString(), content: '撤回秘密' });
  expect(maskMessageForViewer(recalled, PARTNER, NOW).content).toBeNull();
  expect(quotePreviewFor(recalled, PARTNER, NOW)).toBe('[已撤回的消息]');
});

test('long-press actions respect ownership, windows, capsule and privacy rules', () => {
  const partnerText = textMsg({ senderId: PARTNER });
  const partnerActions = getMessageActions(partnerText, ME, NOW);
  // Partner menu: quote/copy/favorite/delete, MaMai entry last. No
  // response-guidance or understanding-feedback entries in the menu.
  expect(partnerActions).toEqual([
    'reply',
    'copy',
    'favorite',
    'delete',
    'mamai_chat',
  ]);

  const ownActions = getMessageActions(textMsg(), ME, NOW);
  expect(ownActions).toEqual([
    'reply',
    'copy',
    'favorite',
    'edit',
    'recall',
    'delete',
  ]);

  // Voice messages offer transcription instead of copy, on both sides.
  const partnerVoice = textMsg({
    senderId: PARTNER,
    messageType: 'voice',
    content: null,
    voiceDurationSec: 8,
  });
  expect(getMessageActions(partnerVoice, ME, NOW)).toEqual([
    'reply',
    'transcribe',
    'favorite',
    'delete',
    'mamai_chat',
  ]);
  const ownVoice = textMsg({
    messageType: 'voice',
    content: null,
    voiceDurationSec: 8,
  });
  expect(getMessageActions(ownVoice, ME, NOW)).toContain('transcribe');
  expect(getMessageActions(ownVoice, ME, NOW)).not.toContain('copy');

  expect(MESSAGE_ACTION_LABELS.reply).toBe('引用');
  expect(MESSAGE_ACTION_LABELS.favorite).toBe('收藏');
  expect(MESSAGE_ACTION_LABELS.transcribe).toBe('转文字');

  const oldOwn = getMessageActions(textMsg(), ME, NOW + EDIT_WINDOW_MS + 1);
  expect(oldOwn).not.toContain('edit');
  expect(oldOwn).not.toContain('recall');
  expect(oldOwn).toContain('delete');

  // Sealed capsule from partner: no copy of hidden body, no edit/recall
  const sealed = getMessageActions(capsuleMsg({ senderId: PARTNER }), ME, NOW);
  expect(sealed).not.toContain('copy');
  expect(sealed).not.toContain('edit');
  expect(sealed).not.toContain('recall');
  expect(sealed).toContain('delete');
});

test('inverted list ordering, quote swipe threshold, sheet height and Shanghai time', () => {
  const a = textMsg({ id: 'a', createdAt: new Date(NOW - 2000).toISOString() });
  const b = textMsg({ id: 'b', createdAt: new Date(NOW).toISOString() });
  const c = textMsg({ id: 'c', createdAt: new Date(NOW - 1000).toISOString() });
  expect(sortMessagesForInvertedList([a, b, c]).map((m) => m.id)).toEqual(['b', 'c', 'a']);

  expect(shouldTriggerQuoteReply(-56)).toBe(true);
  expect(shouldTriggerQuoteReply(-55)).toBe(false);
  expect(shouldTriggerQuoteReply(80)).toBe(false);
  expect(shouldTriggerQuoteReply(Number.NaN)).toBe(false);

  // MaMaiSheet occupies 85%–90% of screen height, leaving the partner header visible
  expect(maMaiSheetHeight(800)).toBeGreaterThanOrEqual(680);
  expect(maMaiSheetHeight(800)).toBeLessThanOrEqual(720);
  expect(maMaiSheetHeight(800, 0.5)).toBe(680);
  expect(maMaiSheetHeight(800, 1)).toBe(720);
  expect(maMaiSheetHeight(0)).toBe(0);

  // 04:00 UTC is 12:00 in Asia/Shanghai
  expect(formatMessageTime(new Date(NOW).toISOString())).toBe('12:00');
  expect(formatMessageTime('not-a-date')).toBe('');
});

test('demo seed covers every rich-media kind and keeps sealed capsule masked', () => {
  const demo = createDemoPartnerMessages(NOW);
  const kinds = new Set(demo.map((m) => m.messageType));
  for (const kind of [
    'text',
    'voice',
    'image',
    'video',
    'file',
    'sticker',
    'capsule',
    'bilateral_invite',
  ] as const) {
    expect(kinds.has(kind)).toBe(true);
  }
  const sealed = demo.find((m) => m.messageType === 'capsule' && m.senderId !== ME);
  expect(sealed).toBeDefined();
  if (sealed) {
    expect(maskMessageForViewer(sealed, ME, NOW).content).toBeNull();
  }
  // No numeric relationship score / emotion tag leaks in the seed payload
  const serialized = JSON.stringify(demo);
  expect(serialized).not.toMatch(/亲密度|emotionTag|intimacyScore/);
});
