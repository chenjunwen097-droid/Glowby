import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  aggregateCommonMemories,
  createDemoFavoriteMessages,
  getCommonMemoriesStats,
  markFavoriteMessageRemovedFromMemories,
  type CommonMemoriesStats,
  type FavoriteMessageInput,
  type MemoryItem,
} from '../state/commonMemories';
import { useAuth } from './AuthProvider';
import { useCapsules } from './CapsuleProvider';
import { usePartnerChat } from './PartnerChatProvider';
import { useStatusCards } from './StatusCardProvider';

export interface CommonMemoriesContextValue {
  items: MemoryItem[];
  stats: CommonMemoriesStats;
  favoriteMessages: FavoriteMessageInput[];
  removeFromMemories: (memoryItem: MemoryItem) => void;
}

const CommonMemoriesContext = createContext<CommonMemoriesContextValue | null>(null);

export interface CommonMemoriesProviderProps {
  children: ReactNode;
}

export function CommonMemoriesProvider({ children }: CommonMemoriesProviderProps) {
  const { user, tier } = useAuth();
  const { myCard, partnerCard } = useStatusCards();
  const { capsules } = useCapsules();
  const { messages: partnerMessages, partnerName, viewerId } = usePartnerChat();

  const [demoFavorites, setDemoFavorites] = useState<FavoriteMessageInput[]>(() =>
    tier === 'guest' ? createDemoFavoriteMessages() : [],
  );
  const [removedMemoryIds, setRemovedMemoryIds] = useState<Record<string, string>>({});

  useEffect(() => {
    setRemovedMemoryIds({});
    setDemoFavorites(tier === 'guest' ? createDemoFavoriteMessages() : []);
  }, [user?.id, tier]);

  // For paired accounts, derive favorites directly from the live shared partner chat timeline
  // so favoriting a message immediately reflects in Common Memories and persists across restarts.
  const favoriteMessages = useMemo<FavoriteMessageInput[]>(() => {
    if (tier === 'guest') {
      return demoFavorites;
    }
    return partnerMessages
      .filter((m) => m.favoriteAt && !m.recalledAt && (m.content ?? '').trim().length > 0)
      .map((m) => ({
        id: m.id,
        senderLabel: m.senderId === viewerId ? '我' : partnerName,
        content: (m.content ?? '').trim(),
        createdAt: m.createdAt,
        favoriteAt: m.favoriteAt,
        memoryRemovedAt: removedMemoryIds[`fav:${m.id}`] ?? null,
      }));
  }, [tier, demoFavorites, partnerMessages, viewerId, partnerName, removedMemoryIds]);

  const items = useMemo(() => {
    const statusCards = [
      ...(myCard ? [{ card: myCard, authorLabel: '我' }] : []),
      ...(partnerCard ? [{ card: partnerCard, authorLabel: 'TA' }] : []),
    ];
    return aggregateCommonMemories({
      statusCards,
      capsules,
      favoriteMessages,
      removedMemoryIds,
    });
  }, [myCard, partnerCard, capsules, favoriteMessages, removedMemoryIds]);

  const stats = useMemo(() => getCommonMemoriesStats(items), [items]);

  /**
   * Non-destructive removal (`memory_removed_at`):
   * Hides the item from the Common Memories timeline ONLY; never deletes
   * the underlying chat message, status card, or capsule.
   */
  const removeFromMemories = useCallback((memoryItem: MemoryItem) => {
    const nowIso = new Date().toISOString();
    setRemovedMemoryIds((prev) => ({
      ...prev,
      [memoryItem.id]: nowIso,
    }));
    if (memoryItem.kind === 'favorite_message' && tier === 'guest') {
      setDemoFavorites((prev) =>
        markFavoriteMessageRemovedFromMemories(prev, memoryItem.sourceId, nowIso),
      );
    }
  }, [tier]);

  const value = useMemo<CommonMemoriesContextValue>(
    () => ({
      items,
      stats,
      favoriteMessages,
      removeFromMemories,
    }),
    [items, stats, favoriteMessages, removeFromMemories],
  );

  return (
    <CommonMemoriesContext.Provider value={value}>{children}</CommonMemoriesContext.Provider>
  );
}

export function useCommonMemories(): CommonMemoriesContextValue {
  const ctx = useContext(CommonMemoriesContext);
  if (!ctx) {
    throw new Error('useCommonMemories must be used inside CommonMemoriesProvider');
  }
  return ctx;
}
