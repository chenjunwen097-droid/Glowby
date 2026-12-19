import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { getConfiguredAuthClient } from '../auth/authClient';
import { createConfirmedMediationMessage } from '../state/mediation';
import { createDemoPartnerMessages, type ChatMessage } from '../state/partnerChat';
import {
  createDefaultChatCacheStorage,
  createPartnerChatClient,
  mapApiMessageToChatMessage,
  mergeMessagesById,
  type SendMessageOutcome,
} from '../state/partnerChatClient';
import { useAuth } from './AuthProvider';
import { useCouple } from './CoupleProvider';
import { useGlobalRealtime } from './GlobalRealtimeProvider';

let localMsgCounter = 0;
function nextChatMsgId(prefix: string): string {
  localMsgCounter += 1;
  return `${prefix}-${Date.now().toString(36)}-${localMsgCounter.toString(36)}`;
}

export interface PartnerChatContextValue {
  messages: ChatMessage[];
  viewerId: string;
  partnerId: string;
  partnerName: string;
  coupleId: string;
  syncing: boolean;
  lastSyncError: string | null;
  appendMessage: (message: ChatMessage) => void;
  replaceMessage: (next: ChatMessage) => void;
  refreshMessages: () => Promise<void>;
  sendTextMessage: (input: {
    content: string;
    replyToId?: string | null;
    idempotencyKey?: string;
  }) => Promise<SendMessageOutcome | null>;
  markMessageRead: (messageId: string) => Promise<void>;
  sendConfirmedMediationMessage: (input: {
    content: string;
    mediationSessionId: string;
  }) => ChatMessage;
  sendBilateralInviteMessage: () => ChatMessage;
}

const PartnerChatContext = createContext<PartnerChatContextValue | null>(null);

export interface PartnerChatProviderProps {
  children: ReactNode;
}

/**
 * Shared single source of truth for the partner main chat timeline (`ADR-0002`).
 * Mounted once at app root so `/conversation` and `/mediation` render and mutate
 * the exact same message stream with zero isolation.
 */
export function PartnerChatProvider({ children }: PartnerChatProviderProps) {
  const { user } = useAuth();
  const { couple, isPaired } = useCouple();
  const { status: realtimeStatus, subscribe } = useGlobalRealtime();

  const viewerId = user?.id ?? 'me';
  const partnerId = couple?.partnerId ?? 'partner';
  const partnerName = couple?.partnerNickname ?? '你的伴侣';
  const coupleId = couple?.id ?? 'demo-couple';

  const authClient = getConfiguredAuthClient();
  const liveEnabled = Boolean(authClient && isPaired && user && couple);

  const cacheRef = useRef(createDefaultChatCacheStorage());
  const chatClient = useMemo(
    () => (authClient ? createPartnerChatClient(authClient.apiClient) : null),
    [authClient],
  );

  const [messages, setMessages] = useState<ChatMessage[]>(() =>
    liveEnabled ? [] : createDemoPartnerMessages(Date.now(), viewerId, partnerId),
  );
  const [syncing, setSyncing] = useState(false);
  const [lastSyncError, setLastSyncError] = useState<string | null>(null);

  const refreshMessages = useCallback(async () => {
    if (!liveEnabled || !chatClient) {
      return;
    }
    setSyncing(true);
    try {
      const rows = await chatClient.listMessages({ limit: 100 });
      setMessages((prev) => {
        const merged = mergeMessagesById(prev, rows);
        void cacheRef.current.save(viewerId, coupleId, merged);
        return merged;
      });
      setLastSyncError(null);
    } catch (err) {
      setLastSyncError(err instanceof Error ? err.message : '消息同步失败');
    } finally {
      setSyncing(false);
    }
  }, [liveEnabled, chatClient, viewerId, coupleId]);

  // Reset timeline on user / couple identity change and hydrate isolated cache when live.
  useEffect(() => {
    if (!liveEnabled) {
      setMessages(createDemoPartnerMessages(Date.now(), viewerId, partnerId));
      setLastSyncError(null);
      return;
    }
    let cancelled = false;
    setMessages([]);
    void cacheRef.current.load(viewerId, coupleId).then((cached) => {
      if (cancelled || cached.length === 0) return;
      setMessages((prev) => mergeMessagesById(prev, cached));
    });
    void refreshMessages();
    return () => {
      cancelled = true;
    };
  }, [liveEnabled, viewerId, partnerId, coupleId, refreshMessages]);

  // Subscribe to live WS events (`message.new`, `message.updated`, `message.read`, `resync`).
  useEffect(() => {
    if (!liveEnabled) {
      return;
    }
    return subscribe((event) => {
      if (event.type === 'resync') {
        void refreshMessages();
        return;
      }
      if (event.type === 'message.new' || event.type === 'message.updated') {
        const payload = event.payload as Record<string, unknown> | null;
        if (!payload || typeof payload !== 'object') return;
        const incoming = mapApiMessageToChatMessage(payload);
        if (!incoming.id) return;
        setMessages((prev) => {
          const next = mergeMessagesById(prev, [incoming]);
          void cacheRef.current.save(viewerId, coupleId, next);
          return next;
        });
        return;
      }
      if (event.type === 'message.read') {
        void refreshMessages();
      }
    });
  }, [liveEnabled, subscribe, refreshMessages, viewerId, coupleId]);

  // Safety-net HTTP poll while WS is not connected so partner messages still arrive.
  useEffect(() => {
    if (!liveEnabled || realtimeStatus === 'connected') {
      return;
    }
    const timer = setInterval(() => {
      void refreshMessages();
    }, 5000);
    return () => clearInterval(timer);
  }, [liveEnabled, realtimeStatus, refreshMessages]);

  const appendMessage = useCallback(
    (message: ChatMessage) => {
      setMessages((prev) => {
        const next = mergeMessagesById(prev, [message]);
        if (liveEnabled) {
          void cacheRef.current.save(viewerId, coupleId, next);
        }
        return next;
      });
    },
    [liveEnabled, viewerId, coupleId],
  );

  const replaceMessage = useCallback(
    (nextMsg: ChatMessage) => {
      setMessages((prev) => {
        const next = prev.map((m) => (m.id === nextMsg.id ? nextMsg : m));
        if (liveEnabled) {
          void cacheRef.current.save(viewerId, coupleId, next);
        }
        return next;
      });
    },
    [liveEnabled, viewerId, coupleId],
  );

  const sendTextMessage = useCallback(
    async (input: {
      content: string;
      replyToId?: string | null;
      idempotencyKey?: string;
    }): Promise<SendMessageOutcome | null> => {
      if (!liveEnabled || !chatClient) {
        return null;
      }
      const outcome = await chatClient.sendMessage({
        content: input.content,
        messageType: 'text',
        replyToId: input.replyToId,
        idempotencyKey: input.idempotencyKey,
      });
      if (outcome.kind === 'message') {
        setMessages((prev) => {
          const next = mergeMessagesById(prev, [outcome.message]);
          void cacheRef.current.save(viewerId, coupleId, next);
          return next;
        });
      }
      return outcome;
    },
    [liveEnabled, chatClient, viewerId, coupleId],
  );

  const markMessageRead = useCallback(
    async (messageId: string) => {
      if (!liveEnabled || !chatClient) {
        return;
      }
      try {
        await chatClient.markRead(messageId);
      } catch {
        // Non-fatal; next resync/refresh reconciles receipts.
      }
    },
    [liveEnabled, chatClient],
  );

  const sendConfirmedMediationMessage = useCallback(
    (input: { content: string; mediationSessionId: string }): ChatMessage => {
      const msg = createConfirmedMediationMessage({
        id: nextChatMsgId('local-med'),
        coupleId,
        senderId: viewerId,
        content: input.content,
        mediationSessionId: input.mediationSessionId,
      });
      setMessages((prev) => [...prev, msg]);
      if (liveEnabled && chatClient) {
        void chatClient
          .sendMessage({
            content: input.content,
            messageType: 'text',
            source: 'mediation',
            confirmed: true,
          })
          .then((outcome) => {
            if (outcome.kind === 'message') {
              setMessages((prev) => {
                const withoutOptimistic = prev.filter((m) => m.id !== msg.id);
                const next = mergeMessagesById(withoutOptimistic, [outcome.message]);
                void cacheRef.current.save(viewerId, coupleId, next);
                return next;
              });
            }
          })
          .catch(() => {
            // Keep optimistic bubble visible until retry/resync.
          });
      }
      return msg;
    },
    [coupleId, viewerId, liveEnabled, chatClient],
  );

  const sendBilateralInviteMessage = useCallback((): ChatMessage => {
    const msg: ChatMessage = {
      id: nextChatMsgId('local-invite'),
      coupleId,
      senderId: viewerId,
      messageType: 'bilateral_invite',
      content: '想和你一起把刚才没说完的话，慢慢说清楚。',
      mediaUrl: null,
      source: 'chat',
      mediationSessionId: null,
      replyToId: null,
      createdAt: new Date().toISOString(),
      editedAt: null,
      recalledAt: null,
      favoriteAt: null,
      capsule: null,
    };
    setMessages((prev) => [...prev, msg]);
    return msg;
  }, [coupleId, viewerId]);

  const value = useMemo<PartnerChatContextValue>(
    () => ({
      messages,
      viewerId,
      partnerId,
      partnerName,
      coupleId,
      syncing,
      lastSyncError,
      appendMessage,
      replaceMessage,
      refreshMessages,
      sendTextMessage,
      markMessageRead,
      sendConfirmedMediationMessage,
      sendBilateralInviteMessage,
    }),
    [
      messages,
      viewerId,
      partnerId,
      partnerName,
      coupleId,
      syncing,
      lastSyncError,
      appendMessage,
      replaceMessage,
      refreshMessages,
      sendTextMessage,
      markMessageRead,
      sendConfirmedMediationMessage,
      sendBilateralInviteMessage,
    ],
  );

  return <PartnerChatContext.Provider value={value}>{children}</PartnerChatContext.Provider>;
}

export function usePartnerChat(): PartnerChatContextValue {
  const ctx = useContext(PartnerChatContext);
  if (!ctx) {
    throw new Error('usePartnerChat must be used inside PartnerChatProvider');
  }
  return ctx;
}
