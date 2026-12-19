import type { AccessTier } from '../auth/permissions';
import type { MessageType } from '../contracts/api';

const MEDIA_SUMMARY_LABELS: Record<Exclude<MessageType, 'text'>, string> = {
  voice: '[语音]',
  image: '[图片]',
  video: '[视频]',
  file: '[文件]',
  sticker: '[表情]',
  capsule: '[情感胶囊]',
};

export function shouldShowPartnerConversation(tier: AccessTier): boolean {
  return tier === 'paired';
}

/**
 * Formats the partner conversation preview row in `(tabs)/messages`:
 * - Draft takes precedence with `[草稿]` prefix.
 * - Capsules and non-text media never leak raw content in the list summary.
 */
export function formatConversationPreview(input: {
  draft: string | null | undefined;
  lastMessage: { messageType: MessageType; content: string | null } | null;
}): string {
  const trimmedDraft = input.draft?.trim() ?? '';
  if (trimmedDraft.length > 0) {
    return `[草稿] ${trimmedDraft}`;
  }
  if (!input.lastMessage) {
    return '还没有消息';
  }
  if (input.lastMessage.messageType !== 'text') {
    return MEDIA_SUMMARY_LABELS[input.lastMessage.messageType];
  }
  const trimmedContent = input.lastMessage.content?.trim() ?? '';
  return trimmedContent.length > 0 ? trimmedContent : '还没有消息';
}
