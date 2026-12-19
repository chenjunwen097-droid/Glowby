import { describe, expect, it } from '@jest/globals';
import { selectHomeNotice } from '../src/state/homeNotice';
import type { CapsuleRecord } from '../src/state/capsule';
import type { ChatMessage } from '../src/state/partnerChat';

const NOW_MS = Date.parse('2026-12-20T02:00:00+08:00');
const PAST_ISO = new Date(NOW_MS - 10 * 60 * 1000).toISOString();
const FUTURE_ISO = new Date(NOW_MS + 60 * 60 * 1000).toISOString();

function makeCapsule(overrides: Partial<CapsuleRecord> = {}): CapsuleRecord {
  return {
    id: 'cap-1',
    senderId: 'partner',
    recipientId: 'me',
    direction: 'received',
    senderLabel: '林林',
    emotion: 'cozy',
    content: 'SECRET_BODY_MUST_NOT_LEAK',
    audioUrl: 'https://example.com/secret.m4a',
    audioDurationSec: 12,
    transcript: 'SECRET_TRANSCRIPT',
    scheduledDeliverAt: PAST_ISO,
    deliveredAt: PAST_ISO,
    capsuleOpenedAt: null,
    capsuleArchivedAt: null,
    createdAt: PAST_ISO,
    ...overrides,
  };
}

function makeMessage(overrides: Partial<ChatMessage> = {}): ChatMessage {
  return {
    id: 'msg-1',
    coupleId: 'couple-1',
    senderId: 'partner',
    recipientId: 'me',
    messageType: 'text',
    content: '晚点一起散步吗？',
    createdAt: PAST_ISO,
    recalledAt: null,
    editedAt: null,
    ...overrides,
  } as ChatMessage;
}

describe('selectHomeNotice', () => {
  it('prioritizes conflict overlay mediation over everything else', () => {
    const notice = selectHomeNotice({
      tier: 'paired',
      partnerName: '林林',
      hasConflictOverlay: true,
      pendingReviewInviteId: 'rev-1',
      capsules: [makeCapsule()],
      latestPartnerMessage: makeMessage(),
      viewerUserId: 'me',
      nowMs: NOW_MS,
    });
    expect(notice.kind).toBe('mediation');
    expect(notice.route).toBe('/mediation');
    expect(notice.body).not.toMatch(/\d+%/);
  });

  it('shows review share invite when no conflict overlay is visible', () => {
    const notice = selectHomeNotice({
      tier: 'paired',
      partnerName: '林林',
      hasConflictOverlay: false,
      pendingReviewInviteId: 'rev-1',
      capsules: [makeCapsule()],
      latestPartnerMessage: makeMessage(),
      viewerUserId: 'me',
      nowMs: NOW_MS,
    });
    expect(notice.kind).toBe('review_invite');
    expect(notice.route).toBe('/review');
    expect(notice.body).toContain('林林');
  });

  it('shows delivered sealed capsule with strictly masked body', () => {
    const notice = selectHomeNotice({
      tier: 'paired',
      partnerName: '林林',
      capsules: [makeCapsule()],
      latestPartnerMessage: makeMessage(),
      viewerUserId: 'me',
      nowMs: NOW_MS,
    });
    expect(notice.kind).toBe('capsule');
    expect(notice.route).toBe('/emotion/capsule');
    expect(notice.body).not.toContain('SECRET_BODY_MUST_NOT_LEAK');
    expect(notice.body).not.toContain('SECRET_TRANSCRIPT');
    expect(notice.body).not.toContain('secret.m4a');
  });

  it('hides undelivered future scheduled capsules', () => {
    const notice = selectHomeNotice({
      tier: 'paired',
      partnerName: '林林',
      capsules: [makeCapsule({ scheduledDeliverAt: FUTURE_ISO, deliveredAt: null })],
      latestPartnerMessage: makeMessage({ content: '我到家啦' }),
      viewerUserId: 'me',
      nowMs: NOW_MS,
    });
    expect(notice.kind).toBe('message');
    expect(notice.body).toContain('我到家啦');
  });

  it('masks recalled partner messages', () => {
    const notice = selectHomeNotice({
      tier: 'paired',
      partnerName: '林林',
      capsules: [],
      latestPartnerMessage: makeMessage({ recalledAt: PAST_ISO, content: '已撤回原文' }),
      viewerUserId: 'me',
      nowMs: NOW_MS,
    });
    expect(notice.kind).toBe('message');
    expect(notice.body).toContain('撤回了一条消息');
    expect(notice.body).not.toContain('已撤回原文');
  });

  it('ignores my own latest message and falls back to calm room prompt', () => {
    const notice = selectHomeNotice({
      tier: 'paired',
      partnerName: '林林',
      capsules: [],
      latestPartnerMessage: makeMessage({ senderId: 'me', content: '我刚发的消息' }),
      viewerUserId: 'me',
      nowMs: NOW_MS,
    });
    expect(notice.kind).toBe('calm');
    expect(notice.route).toBe('/room');
  });

  it('shows guest welcome capsule for guest tier only', () => {
    const notice = selectHomeNotice({
      tier: 'guest',
      capsules: [makeCapsule({ isWelcomeDemo: true })],
      latestPartnerMessage: null,
      nowMs: NOW_MS,
    });
    expect(notice.kind).toBe('capsule');
    expect(notice.body).toContain('示例胶囊');
  });
});
