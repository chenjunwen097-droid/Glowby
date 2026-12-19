import { expect, test } from '@jest/globals';
import { createCapsuleFromDraft, createWelcomeDemoCapsule } from '../src/state/capsule';
import {
  aggregateCommonMemories,
  filterCommonMemories,
  getCommonMemoriesStats,
  isCapsuleEligibleForMemory,
  markFavoriteMessageRemovedFromMemories,
} from '../src/state/commonMemories';
import { createStatusCard } from '../src/state/statusCard';

test('capsule visibility redline admits only delivered AND opened capsules', () => {
  const nowMs = Date.UTC(2026, 11, 19, 3, 0, 0);
  const futureIso = new Date(nowMs + 2 * 60 * 60 * 1000).toISOString();

  // Undelivered scheduled capsule
  const scheduled = createCapsuleFromDraft(
    {
      emotion: 'missing',
      content: '未到点秘密',
      audioUrl: null,
      audioDurationSec: null,
      transcript: null,
      scheduleMode: 'scheduled',
      scheduledDeliverAt: futureIso,
    },
    { senderId: 'u-1', recipientId: 'u-2', nowMs },
  );
  expect(isCapsuleEligibleForMemory(scheduled, nowMs)).toBe(false);

  // Anomalously early deliveredAt before scheduledDeliverAt is still excluded
  expect(
    isCapsuleEligibleForMemory(
      {
        ...scheduled,
        deliveredAt: new Date(nowMs).toISOString(),
        capsuleOpenedAt: new Date(nowMs).toISOString(),
      },
      nowMs,
    ),
  ).toBe(false);

  // Delivered but unopened capsule
  const welcomeSealed = createWelcomeDemoCapsule(nowMs);
  expect(isCapsuleEligibleForMemory(welcomeSealed, nowMs)).toBe(false);

  // Delivered AND opened capsule
  const welcomeOpened = {
    ...welcomeSealed,
    capsuleOpenedAt: new Date(nowMs + 1000).toISOString(),
  };
  expect(isCapsuleEligibleForMemory(welcomeOpened, nowMs + 1000)).toBe(true);
});

test('aggregation, filtering, stats, and non-destructive memory_removed_at work cleanly', () => {
  const t1 = Date.UTC(2026, 11, 18, 10, 0, 0);
  const t2 = Date.UTC(2026, 11, 19, 1, 0, 0);
  const t3 = Date.UTC(2026, 11, 19, 2, 0, 0);

  const statusCard = createStatusCard({
    authorId: 'u-1',
    emotion: 'cozy',
    note: '午后阳光很好',
    photoUrl: null,
    nowMs: t2,
  });

  const openedCapsule = {
    ...createWelcomeDemoCapsule(t1),
    capsuleOpenedAt: new Date(t1 + 5000).toISOString(),
  };
  const sealedCapsule = {
    ...createWelcomeDemoCapsule(t3),
    id: 'cap-sealed',
    capsuleOpenedAt: null,
  };

  const favoriteMessages = [
    {
      id: 'msg-1',
      senderLabel: 'TA',
      content: '回家路上注意安全，我一直都在',
      createdAt: new Date(t3).toISOString(),
      favoriteAt: new Date(t3).toISOString(),
      memoryRemovedAt: null,
    },
  ];

  const items = aggregateCommonMemories({
    statusCards: [{ card: statusCard, authorLabel: '我' }],
    capsules: [openedCapsule, sealedCapsule],
    favoriteMessages,
    removedMemoryIds: {},
    nowMs: t3 + 1000,
  });

  // Sealed capsule MUST be excluded
  expect(items).toHaveLength(3);
  // Sorted newest-first: favorite message (t3), status card (t2), opened capsule (t1)
  expect(items.map((item) => item.kind)).toEqual([
    'favorite_message',
    'status_card',
    'capsule',
  ]);

  expect(filterCommonMemories(items, 'all')).toHaveLength(3);
  expect(filterCommonMemories(items, 'status_card')).toHaveLength(1);
  expect(filterCommonMemories(items, 'capsule')).toHaveLength(1);
  expect(filterCommonMemories(items, 'favorite_message')).toHaveLength(1);

  const stats = getCommonMemoriesStats(items);
  expect(stats.total).toBe(3);
  expect(stats.statusCardCount).toBe(1);
  expect(stats.capsuleCount).toBe(1);
  expect(stats.favoriteCount).toBe(1);
  expect(stats.latestItem?.id).toBe('favorite_message:msg-1');

  // Removing from memories sets memoryRemovedAt without deleting original message
  const updatedMessages = markFavoriteMessageRemovedFromMemories(
    favoriteMessages,
    'msg-1',
    new Date(t3 + 2000).toISOString(),
  );
  expect(updatedMessages).toHaveLength(1);
  expect(updatedMessages[0].content).toBe('回家路上注意安全，我一直都在');
  expect(updatedMessages[0].memoryRemovedAt).toBeTruthy();

  const afterRemove = aggregateCommonMemories({
    statusCards: [{ card: statusCard, authorLabel: '我' }],
    capsules: [openedCapsule, sealedCapsule],
    favoriteMessages: updatedMessages,
    removedMemoryIds: { [`status_card:${statusCard.id}`]: new Date(t3 + 2000).toISOString() },
    nowMs: t3 + 3000,
  });
  expect(afterRemove).toHaveLength(1);
  expect(afterRemove[0].kind).toBe('capsule');
  // Original message content and status card remain intact
  expect(statusCard.note).toBe('午后阳光很好');
});
