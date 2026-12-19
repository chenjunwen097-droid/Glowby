import { isCapsuleDelivered, type CapsuleRecord } from './capsule';
import type { ChatMessage } from './partnerChat';

export type HomeNoticeKind = 'mediation' | 'review_invite' | 'capsule' | 'message' | 'calm';

export interface HomeNoticeItem {
  kind: HomeNoticeKind;
  badge: string;
  body: string;
  route: '/mediation' | '/review' | '/emotion/capsule' | '/conversation' | '/room';
}

export interface HomeNoticeInput {
  tier: 'guest' | 'unpaired' | 'paired';
  partnerName?: string | null;
  hasConflictOverlay?: boolean;
  pendingReviewInviteId?: string | null;
  capsules: readonly CapsuleRecord[];
  latestPartnerMessage: ChatMessage | null;
  viewerUserId?: string | null;
  nowMs?: number;
}

/**
 * Pure priority selector for the Home「麦麦小纸条」single-card banner.
 *
 * Priority order (at most 1 item shown):
 * 1. Conflict mediation overlay or bilateral review share invite -> `/mediation` or `/review`
 * 2. Delivered but unopened sealed capsule (content strictly masked) -> `/emotion/capsule`
 * 3. Latest partner message (recalled / media masked) -> `/conversation`
 * 4. Calm fallback -> `/room`
 *
 * Guardrails:
 * - ADR-0003: never accepts or renders safety-event content or private MaMai chat.
 * - ADR-0005: never renders numeric relationship scores or percentages.
 */
export function selectHomeNotice(input: HomeNoticeInput): HomeNoticeItem {
  const nowMs = input.nowMs ?? Date.now();
  const partnerLabel = input.partnerName?.trim() || 'TA';

  if (input.tier === 'paired' && input.hasConflictOverlay) {
    return {
      kind: 'mediation',
      badge: '轻度缓冲',
      body: '麦麦准备了温和的双向沟通空间，愿意的话可以进去看看',
      route: '/mediation',
    };
  }

  if (input.tier === 'paired' && input.pendingReviewInviteId) {
    return {
      kind: 'review_invite',
      badge: '复盘邀请',
      body: `${partnerLabel} 邀请你一起看看一份新的矛盾复盘记录`,
      route: '/review',
    };
  }

  // Only show delivered & unopened received capsules; never reveal body/transcript/audioUrl.
  const sealedDelivered = input.capsules.find(
    (c) =>
      c.direction === 'received' &&
      c.capsuleOpenedAt === null &&
      isCapsuleDelivered(c, nowMs) &&
      (input.tier === 'guest' ? Boolean(c.isWelcomeDemo) : !c.isWelcomeDemo),
  );
  if (sealedDelivered) {
    return {
      kind: 'capsule',
      badge: '新的胶囊',
      body: sealedDelivered.isWelcomeDemo
        ? '麦麦放了一封示例胶囊，轻触体验拆封时刻'
        : `收到来自 ${partnerLabel} 的密封情感胶囊，轻触开启`,
      route: '/emotion/capsule',
    };
  }

  if (input.tier === 'paired' && input.latestPartnerMessage) {
    const msg = input.latestPartnerMessage;
    const isFromPartner =
      !input.viewerUserId || msg.senderId !== input.viewerUserId;
    if (isFromPartner) {
      let summary = '';
      if (msg.recalledAt) {
        summary = `${partnerLabel} 撤回了一条消息`;
      } else if (msg.messageType === 'image') {
        summary = `${partnerLabel} 发来了一张照片`;
      } else if (msg.messageType === 'voice') {
        summary = `${partnerLabel} 发来了一条语音消息`;
      } else if (msg.messageType === 'video') {
        summary = `${partnerLabel} 发来了一段视频`;
      } else if (msg.messageType === 'file') {
        summary = `${partnerLabel} 发来了一份文件`;
      } else if (msg.messageType === 'sticker') {
        summary = `${partnerLabel} 发来了一个表情`;
      } else if (msg.messageType === 'capsule') {
        summary = `${partnerLabel} 递来了一封情感胶囊`;
      } else if (msg.messageType === 'bilateral_invite') {
        summary = `${partnerLabel} 邀请你进入温和沟通`;
      } else {
        const text = (msg.content ?? '').trim();
        summary = text ? `${partnerLabel}：${text}` : `${partnerLabel} 发来了一条新消息`;
      }
      return {
        kind: 'message',
        badge: '新消息',
        body: summary,
        route: msg.messageType === 'bilateral_invite' ? '/mediation' : '/conversation',
      };
    }
  }

  return {
    kind: 'calm',
    badge: '麦麦小纸条',
    body: '今天氛围很平静，有空去小屋坐坐吧',
    route: '/room',
  };
}
