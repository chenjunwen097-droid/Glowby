import type { CapsuleMetadata, MessageDto, MessageType } from '../contracts/api';

/**
 * Partner-chat domain rules (`spec.md` §2.3.7, ADR-0002/0003/0005).
 *
 * Pure, framework-free logic so the time windows and capsule masking can be
 * unit-tested under TZ=Asia/Shanghai and reused 1:1 by the bilateral
 * mediation room (FE-09). No typing/polishing state, no vocal emotion tags
 * and no numeric relationship score ever enter this model.
 */

export const RECALL_WINDOW_MS = 2 * 60 * 1000;
export const EDIT_WINDOW_MS = 15 * 60 * 1000;
export const QUOTE_SWIPE_THRESHOLD_PX = 56;
export const MAMAI_SHEET_MIN_FRACTION = 0.85;
export const MAMAI_SHEET_MAX_FRACTION = 0.9;
export const MAMAI_SHEET_DEFAULT_FRACTION = 0.88;

/**
 * Local view model: the FE-02 `MessageDto` contract plus presentation-only
 * fields the DTO does not carry yet (voice duration/transcript, file meta,
 * bilateral invite). `bilateral_invite` is a local kind until the backend
 * contract grows one; it must never be fabricated as a server message type.
 */
export type ChatMessageKind = MessageType | 'bilateral_invite';

export interface ChatMessage extends Omit<MessageDto, 'messageType'> {
  messageType: ChatMessageKind;
  voiceDurationSec?: number | null;
  /** On-demand STT transcript for voice bubbles; null until requested. */
  transcript?: string | null;
  fileName?: string | null;
  fileSizeBytes?: number | null;
  deletedForViewerIds?: readonly string[];
  understandingFeedback?: string | null;
}

export type MessageAction =
  | 'mamai_chat'
  | 'response_guidance'
  | 'reply'
  | 'copy'
  | 'edit'
  | 'favorite'
  | 'recall'
  | 'delete'
  | 'understanding_feedback';

export const MESSAGE_ACTION_LABELS: Record<MessageAction, string> = {
  mamai_chat: '跟麦麦聊这句',
  response_guidance: '回应引导',
  reply: '回复',
  copy: '复制',
  edit: '编辑',
  favorite: '收藏到共同回忆',
  recall: '撤回',
  delete: '删除',
  understanding_feedback: '理解反馈',
};

/** Qualitative labels only — never a numeric score (ADR-0005). */
export const UNDERSTANDING_FEEDBACK_LABELS = [
  '我懂你的意思了',
  '还想多听你说说',
  '谢谢你告诉我',
] as const;

function parseMs(iso: string | null | undefined): number | null {
  if (!iso) {
    return null;
  }
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? null : ms;
}

/** A capsule counts as delivered only once its delivery instant has passed. */
export function isCapsuleDeliveredAt(
  capsule: CapsuleMetadata | null,
  nowMs: number,
): boolean {
  if (!capsule) {
    return false;
  }
  const scheduledMs = parseMs(capsule.scheduledDeliverAt);
  if (scheduledMs !== null && nowMs < scheduledMs) {
    return false;
  }
  const deliveredMs = parseMs(capsule.deliveredAt);
  return deliveredMs !== null && deliveredMs <= nowMs;
}

export function isDeliveredCapsule(message: ChatMessage, nowMs: number): boolean {
  return message.messageType === 'capsule' && isCapsuleDeliveredAt(message.capsule, nowMs);
}

/**
 * Recall: own message within 2 minutes. Delivered capsules can never be
 * recalled; an undelivered scheduled capsule may still be cancelled by its
 * sender before delivery (`spec.md` §2.3.10), with no 2-minute limit.
 */
export function canRecallMessage(
  message: ChatMessage,
  viewerId: string,
  nowMs: number,
): boolean {
  if (message.senderId !== viewerId || message.recalledAt) {
    return false;
  }
  if (message.messageType === 'capsule') {
    return !isCapsuleDeliveredAt(message.capsule, nowMs);
  }
  const createdMs = parseMs(message.createdAt);
  if (createdMs === null) {
    return false;
  }
  const ageMs = nowMs - createdMs;
  return ageMs >= 0 && ageMs <= RECALL_WINDOW_MS;
}

/** Edit: own ordinary text only, within 15 minutes. Capsules never edit. */
export function canEditMessage(
  message: ChatMessage,
  viewerId: string,
  nowMs: number,
): boolean {
  if (message.senderId !== viewerId || message.recalledAt) {
    return false;
  }
  if (message.messageType !== 'text') {
    return false;
  }
  const createdMs = parseMs(message.createdAt);
  if (createdMs === null) {
    return false;
  }
  const ageMs = nowMs - createdMs;
  return ageMs >= 0 && ageMs <= EDIT_WINDOW_MS;
}

/** Single-side delete is always available, for either side's messages. */
export function canDeleteForMe(
  message: ChatMessage,
  viewerId: string,
  _nowMs: number,
): boolean {
  return !(message.deletedForViewerIds ?? []).includes(viewerId);
}

export function recallMessage(
  message: ChatMessage,
  viewerId: string,
  nowMs: number,
): ChatMessage | null {
  if (!canRecallMessage(message, viewerId, nowMs)) {
    return null;
  }
  return {
    ...message,
    content: null,
    mediaUrl: null,
    transcript: null,
    recalledAt: new Date(nowMs).toISOString(),
    capsule: message.capsule
      ? { ...message.capsule, audioUrl: null, transcript: null }
      : null,
  };
}

export function editMessage(
  message: ChatMessage,
  viewerId: string,
  nextContent: string,
  nowMs: number,
): ChatMessage | null {
  const trimmed = nextContent.trim();
  if (!trimmed || !canEditMessage(message, viewerId, nowMs)) {
    return null;
  }
  return {
    ...message,
    content: trimmed,
    editedAt: new Date(nowMs).toISOString(),
  };
}

export function deleteMessageForMe(
  message: ChatMessage,
  viewerId: string,
): ChatMessage {
  const existing = message.deletedForViewerIds ?? [];
  if (existing.includes(viewerId)) {
    return message;
  }
  return { ...message, deletedForViewerIds: [...existing, viewerId] };
}

export function toggleFavoriteMessage(
  message: ChatMessage,
  nowMs: number,
): ChatMessage {
  return {
    ...message,
    favoriteAt: message.favoriteAt ? null : new Date(nowMs).toISOString(),
  };
}

/**
 * Privacy masking (`spec.md` §6.6, ADR-0003): a recipient must never receive
 * an undelivered or unopened capsule's body, audio URL or transcript, and a
 * recalled message exposes nothing to anyone. Applied inside the bubble
 * component as well, so FE-09 reuse cannot accidentally leak content.
 */
export function maskMessageForViewer(
  message: ChatMessage,
  viewerId: string,
  nowMs: number,
): ChatMessage {
  if (message.recalledAt) {
    return {
      ...message,
      content: null,
      mediaUrl: null,
      transcript: null,
      capsule: message.capsule
        ? { ...message.capsule, audioUrl: null, transcript: null }
        : null,
    };
  }
  if (message.messageType !== 'capsule' || message.senderId === viewerId) {
    return message;
  }
  const delivered = isCapsuleDeliveredAt(message.capsule, nowMs);
  const opened = parseMs(message.capsule?.capsuleOpenedAt) !== null;
  if (delivered && opened) {
    return message;
  }
  return {
    ...message,
    content: null,
    mediaUrl: null,
    transcript: null,
    capsule: message.capsule
      ? { ...message.capsule, audioUrl: null, transcript: null }
      : null,
  };
}

const QUOTE_LABELS: Partial<Record<ChatMessageKind, string>> = {
  voice: '[语音]',
  image: '[图片]',
  video: '[视频]',
  file: '[文件]',
  sticker: '[表情]',
  capsule: '[情感胶囊]',
  bilateral_invite: '[双边沟通邀请]',
};

/** Quote/reply preview that can never leak a sealed capsule or recall. */
export function quotePreviewFor(
  message: ChatMessage,
  viewerId: string,
  nowMs: number,
): string {
  if (message.recalledAt) {
    return '[已撤回的消息]';
  }
  const masked = maskMessageForViewer(message, viewerId, nowMs);
  if (masked.messageType !== 'text') {
    return QUOTE_LABELS[masked.messageType] ?? '[消息]';
  }
  const text = masked.content?.trim() ?? '';
  if (!text) {
    return '[消息]';
  }
  return text.length > 40 ? `${text.slice(0, 40)}…` : text;
}

export function getMessageActions(
  message: ChatMessage,
  viewerId: string,
  nowMs: number,
): MessageAction[] {
  if (message.recalledAt) {
    return canDeleteForMe(message, viewerId, nowMs) ? ['delete'] : [];
  }
  const masked = maskMessageForViewer(message, viewerId, nowMs);
  const isOwn = message.senderId === viewerId;
  const actions: MessageAction[] = [];
  if (!isOwn && masked.messageType !== 'capsule') {
    actions.push('mamai_chat', 'response_guidance');
  }
  actions.push('reply');
  if (masked.messageType === 'text' && masked.content?.trim()) {
    actions.push('copy');
  }
  if (canEditMessage(message, viewerId, nowMs)) {
    actions.push('edit');
  }
  actions.push('favorite');
  if (canRecallMessage(message, viewerId, nowMs)) {
    actions.push('recall');
  }
  if (canDeleteForMe(message, viewerId, nowMs)) {
    actions.push('delete');
  }
  if (!isOwn && masked.messageType !== 'capsule') {
    actions.push('understanding_feedback');
  }
  return actions;
}

/** Newest first, as an inverted FlatList expects. Stable for equal times. */
export function sortMessagesForInvertedList(
  messages: readonly ChatMessage[],
): ChatMessage[] {
  return messages
    .map((message, index) => ({ message, index }))
    .sort((a, b) => {
      const aMs = parseMs(a.message.createdAt) ?? 0;
      const bMs = parseMs(b.message.createdAt) ?? 0;
      return bMs - aMs || a.index - b.index;
    })
    .map(({ message }) => message);
}

/** Left-swipe-to-quote trigger (translationX is negative when swiping left). */
export function shouldTriggerQuoteReply(translationX: number): boolean {
  return Number.isFinite(translationX) && translationX <= -QUOTE_SWIPE_THRESHOLD_PX;
}

/** MaMaiSheet height: 85%–90% of screen, leaving the partner header visible. */
export function maMaiSheetHeight(
  screenHeight: number,
  fraction: number = MAMAI_SHEET_DEFAULT_FRACTION,
): number {
  if (!Number.isFinite(screenHeight) || screenHeight <= 0) {
    return 0;
  }
  const clamped = Math.min(
    MAMAI_SHEET_MAX_FRACTION,
    Math.max(MAMAI_SHEET_MIN_FRACTION, fraction),
  );
  return Math.round(screenHeight * clamped);
}

export function formatMessageTime(iso: string): string {
  const ms = parseMs(iso);
  if (ms === null) {
    return '';
  }
  return new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date(ms));
}

export function formatFileSize(bytes: number | null | undefined): string {
  if (bytes == null || !Number.isFinite(bytes) || bytes < 0) {
    return '';
  }
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Replaceable local/demo datasource. There is no partner-chat backend
 * contract wired yet, so the page seeds from here and labels itself as a
 * local demo; swapping in the real API means replacing this factory (and
 * the page's local mutations) without touching the bubble components.
 * Demo media intentionally has no playable URL — nothing is fabricated as
 * a real server asset.
 */
export function createDemoPartnerMessages(
  nowMs: number,
  viewerId: string = 'me',
  partnerId: string = 'partner',
): ChatMessage[] {
  const at = (offsetMs: number) => new Date(nowMs + offsetMs).toISOString();
  const base = {
    coupleId: 'demo-couple',
    source: 'chat' as const,
    mediationSessionId: null,
    replyToId: null,
    editedAt: null,
    recalledAt: null,
    favoriteAt: null,
    capsule: null,
    mediaUrl: null,
  };
  return [
    {
      ...base,
      id: 'demo-invite',
      senderId: partnerId,
      messageType: 'bilateral_invite',
      content: '想和你一起把刚才没说完的话，慢慢说清楚。',
      createdAt: at(-2 * 60 * 1000),
    },
    {
      ...base,
      id: 'demo-capsule-sealed',
      senderId: partnerId,
      messageType: 'capsule',
      content: '（演示占位，拆封前不应被看到）',
      createdAt: at(-9 * 60 * 1000),
      capsule: {
        capsuleSealed: true,
        scheduledDeliverAt: null,
        deliveredAt: at(-9 * 60 * 1000),
        capsuleOpenedAt: null,
        capsuleArchivedAt: null,
        emotion: 'missing',
        hasVoice: true,
        audioUrl: null,
        transcript: null,
      },
    },
    {
      ...base,
      id: 'demo-sticker',
      senderId: viewerId,
      messageType: 'sticker',
      content: '🥰',
      createdAt: at(-14 * 60 * 1000),
    },
    {
      ...base,
      id: 'demo-file',
      senderId: partnerId,
      messageType: 'file',
      content: null,
      fileName: '我们的小清单.pdf',
      fileSizeBytes: 248 * 1024,
      createdAt: at(-21 * 60 * 1000),
    },
    {
      ...base,
      id: 'demo-video',
      senderId: viewerId,
      messageType: 'video',
      content: null,
      createdAt: at(-28 * 60 * 1000),
    },
    {
      ...base,
      id: 'demo-image',
      senderId: partnerId,
      messageType: 'image',
      content: null,
      createdAt: at(-35 * 60 * 1000),
    },
    {
      ...base,
      id: 'demo-voice',
      senderId: partnerId,
      messageType: 'voice',
      content: null,
      voiceDurationSec: 12,
      transcript: '今天下班路上看到晚霞，第一个就想拍给你看。',
      createdAt: at(-42 * 60 * 1000),
    },
    {
      ...base,
      id: 'demo-text-partner',
      senderId: partnerId,
      messageType: 'text',
      content: '到家啦，今天有点累，但想到晚上能和你聊聊就好多了。',
      createdAt: at(-50 * 60 * 1000),
    },
    {
      ...base,
      id: 'demo-text-me',
      senderId: viewerId,
      messageType: 'text',
      content: '辛苦啦，先喝点热水，我陪你慢慢说。',
      replyToId: 'demo-text-partner',
      createdAt: at(-48 * 60 * 1000),
    },
  ];
}
