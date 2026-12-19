import type { EmotionKey } from '../assets/placeholderSpec';
import type { StatusCardDto } from '../contracts/api';
import { isCapsuleDelivered, type CapsuleRecord } from './capsule';

export type MemoryKind = 'status_card' | 'capsule' | 'favorite_message';
export type MemoryFilter = 'all' | MemoryKind;

export interface FavoriteMessageInput {
  id: string;
  senderLabel: string;
  content: string;
  createdAt: string;
  favoriteAt: string | null;
  memoryRemovedAt: string | null;
}

export interface MemoryItem {
  id: string;
  sourceId: string;
  kind: MemoryKind;
  title: string;
  body: string;
  emotion: EmotionKey | null;
  photoUrl: string | null;
  createdAt: string;
  authorLabel: string;
  memoryRemovedAt: string | null;
  isWelcomeDemo?: boolean;
  isLocalSimulated?: boolean;
}

export interface CommonMemoriesStats {
  total: number;
  statusCardCount: number;
  capsuleCount: number;
  favoriteCount: number;
  latestItem: MemoryItem | null;
}

export const MEMORY_FILTER_OPTIONS: readonly { key: MemoryFilter; label: string }[] = [
  { key: 'all', label: '全部' },
  { key: 'status_card', label: '状态卡片' },
  { key: 'capsule', label: '情感胶囊' },
  { key: 'favorite_message', label: '收藏的话' },
] as const;

export const MEMORY_KIND_LABELS: Record<MemoryKind, string> = {
  status_card: '状态卡片',
  capsule: '情感胶囊',
  favorite_message: '收藏的话',
};

/**
 * Common Memories visibility redline (`spec.md` §2.3.11 & Issue #21):
 * ONLY capsules that are both delivered (`delivered_at IS NOT NULL` and past
 * `scheduled_deliver_at`) AND opened (`capsule_opened_at IS NOT NULL`) appear.
 */
export function isCapsuleEligibleForMemory(
  capsule: CapsuleRecord,
  nowMs: number = Date.now(),
): boolean {
  if (!isCapsuleDelivered(capsule, nowMs) || !capsule.capsuleOpenedAt) {
    return false;
  }
  return !Number.isNaN(Date.parse(capsule.capsuleOpenedAt));
}

export function markFavoriteMessageRemovedFromMemories(
  messages: readonly FavoriteMessageInput[],
  messageId: string,
  removedAtIso: string = new Date().toISOString(),
): FavoriteMessageInput[] {
  return messages.map((msg) =>
    msg.id === messageId
      ? {
          ...msg,
          memoryRemovedAt: msg.memoryRemovedAt ?? removedAtIso,
        }
      : msg,
  );
}

export function aggregateCommonMemories(input: {
  statusCards: ReadonlyArray<{ card: StatusCardDto; authorLabel: string }>;
  capsules: readonly CapsuleRecord[];
  favoriteMessages: readonly FavoriteMessageInput[];
  removedMemoryIds: Record<string, string>;
  nowMs?: number;
}): MemoryItem[] {
  const nowMs = input.nowMs ?? Date.now();
  const items: MemoryItem[] = [];

  for (const { card, authorLabel } of input.statusCards) {
    const id = `status_card:${card.id}`;
    if (input.removedMemoryIds[id]) {
      continue;
    }
    items.push({
      id,
      sourceId: card.id,
      kind: 'status_card',
      title: `${authorLabel}的状态卡片`,
      body: card.note,
      emotion: card.emotion,
      photoUrl: card.photoUrl,
      createdAt: card.createdAt,
      authorLabel,
      memoryRemovedAt: null,
    });
  }

  for (const capsule of input.capsules) {
    if (!isCapsuleEligibleForMemory(capsule, nowMs)) {
      continue;
    }
    const id = `capsule:${capsule.id}`;
    if (input.removedMemoryIds[id]) {
      continue;
    }
    items.push({
      id,
      sourceId: capsule.id,
      kind: 'capsule',
      title: capsule.senderLabel,
      body:
        capsule.content ??
        capsule.transcript ??
        (capsule.audioUrl ? '一段封存的原声' : '已拆封的情感胶囊'),
      emotion: capsule.emotion,
      photoUrl: null,
      createdAt: capsule.capsuleOpenedAt ?? capsule.createdAt,
      authorLabel: capsule.senderLabel,
      memoryRemovedAt: null,
      isWelcomeDemo: Boolean(capsule.isWelcomeDemo),
      isLocalSimulated: Boolean(capsule.isLocalSimulated),
    });
  }

  for (const msg of input.favoriteMessages) {
    if (!msg.favoriteAt || msg.memoryRemovedAt !== null) {
      continue;
    }
    const id = `favorite_message:${msg.id}`;
    if (input.removedMemoryIds[id]) {
      continue;
    }
    items.push({
      id,
      sourceId: msg.id,
      kind: 'favorite_message',
      title: `${msg.senderLabel}说的话`,
      body: msg.content,
      emotion: null,
      photoUrl: null,
      createdAt: msg.favoriteAt,
      authorLabel: msg.senderLabel,
      memoryRemovedAt: null,
    });
  }

  return items.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
}

export function filterCommonMemories(
  items: readonly MemoryItem[],
  filter: MemoryFilter,
): MemoryItem[] {
  if (filter === 'all') {
    return [...items];
  }
  return items.filter((item) => item.kind === filter);
}

export function getCommonMemoriesStats(items: readonly MemoryItem[]): CommonMemoriesStats {
  let statusCardCount = 0;
  let capsuleCount = 0;
  let favoriteCount = 0;

  for (const item of items) {
    if (item.kind === 'status_card') statusCardCount += 1;
    else if (item.kind === 'capsule') capsuleCount += 1;
    else favoriteCount += 1;
  }

  return {
    total: items.length,
    statusCardCount,
    capsuleCount,
    favoriteCount,
    latestItem: items[0] ?? null,
  };
}

export function createDemoFavoriteMessages(nowMs: number = Date.now()): FavoriteMessageInput[] {
  const iso = new Date(nowMs - 3600 * 1000).toISOString();
  return [
    {
      id: 'demo-fav-1',
      senderLabel: '示例珍藏',
      content: '“不用每一次都立刻想好怎么回答，先照顾好此刻的自己。”',
      createdAt: iso,
      favoriteAt: iso,
      memoryRemovedAt: null,
    },
  ];
}
