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
  sendMediaMessage: (input: {
    kind: 'voice' | 'image' | 'video' | 'file';
    uri: string;
    filename?: string;
    durationSec?: number;
    fileSizeBytes?: number | null;
    replyToId?: string | null;
  }) => Promise<boolean>;
  editMessageLive: (messageId: string, content: string) => Promise<boolean>;
  recallMessageLive: (messageId: string) => Promise<boolean>;
  favoriteMessageLive: (messageId: string, enabled: boolean) => Promise<boolean>;
  markMessageRead: (messageId: string) => Promise<void>;
  /**
   * Resolves only after the server confirms (`sent`), in local demo mode
   * (`demo`), or honestly reports `failed` / `support` with the optimistic
   * bubble removed — never claims a send the server did not accept.
   */
  sendConfirmedMediationMessage: (input: {
    content: string;
    mediationSessionId: string;
    idempotencyKey?: string;
  }) => Promise<'sent' | 'demo' | 'support' | 'failed'>;
  sendBilateralInviteMessage: () => Promise<boolean>;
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
    async (input: {
      content: string;
      mediationSessionId: string;
      idempotencyKey?: string;
    }): Promise<'sent' | 'demo' | 'support' | 'failed'> => {
      const msg = createConfirmedMediationMessage({
        id: nextChatMsgId('local-med'),
        coupleId,
        senderId: viewerId,
        content: input.content,
        mediationSessionId: input.mediationSessionId,
      });
      setMessages((prev) => [...prev, msg]);
      if (!liveEnabled || !chatClient) {
        return 'demo';
      }
      try {
        const outcome = await chatClient.sendMessage({
          content: input.content,
          messageType: 'text',
          source: 'mediation',
          confirmed: true,
          idempotencyKey: input.idempotencyKey,
        });
        if (outcome.kind === 'message') {
          setMessages((prev) => {
            const withoutOptimistic = prev.filter((m) => m.id !== msg.id);
            const next = mergeMessagesById(withoutOptimistic, [outcome.message]);
            void cacheRef.current.save(viewerId, coupleId, next);
            return next;
          });
          return 'sent';
        }
        // Safety support card: nothing was delivered to the partner.
        setMessages((prev) => prev.filter((m) => m.id !== msg.id));
        return 'support';
      } catch {
        // Honest failure: remove the optimistic bubble so the stream never
        // shows a message the partner did not receive. The caller keeps
        // the private choice panel for retry (same idempotency key).
        setMessages((prev) => prev.filter((m) => m.id !== msg.id));
        return 'failed';
      }
    },
    [coupleId, viewerId, liveEnabled, chatClient],
  );

  const sendBilateralInviteMessage = useCallback(async (): Promise<boolean> => {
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
    if (!liveEnabled || !authClient) {
      return true;
    }
    try {
      await authClient.apiClient.request({
        method: 'POST',
        path: '/api/v1/bilateral/invite',
        idempotent: true,
        idempotencyKey: `bilat-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
        body: {},
      });
      return true;
    } catch {
      // Honest failure: the invite never reached the partner, so the
      // "已发出邀请" bubble must not stay up.
      setMessages((prev) => prev.filter((m) => m.id !== msg.id));
      return false;
    }
  }, [coupleId, viewerId, liveEnabled, authClient]);

  const sendMediaMessage = useCallback(
    async (input: {
      kind: 'voice' | 'image' | 'video' | 'file';
      uri: string;
      filename?: string;
      durationSec?: number;
      fileSizeBytes?: number | null;
      replyToId?: string | null;
    }): Promise<boolean> => {
      if (!liveEnabled || !authClient) {
        return false;
      }
      const extFromName = (input.filename ?? input.uri.split('?')[0])
        .split('.')
        .pop()
        ?.toLowerCase();
      const defaultExt =
        input.kind === 'voice'
          ? 'm4a'
          : input.kind === 'video'
            ? 'mp4'
            : input.kind === 'file'
              ? 'pdf'
              : 'jpg';
      const safeExt =
        extFromName && /^[a-z0-9]{2,5}$/.test(extFromName) ? extFromName : defaultExt;
      const filename = input.filename?.trim() || `${input.kind}.${safeExt}`;
      try {
        const blob = await (await fetch(input.uri)).blob();
        const presigned = await authClient.apiClient.request<{
          object_key?: string;
          url?: string;
        }>({
          method: 'POST',
          path: '/api/v1/media/presign',
          body: {
            kind: input.kind,
            filename,
            size: input.fileSizeBytes ?? blob.size,
            ...(input.kind === 'voice' || input.kind === 'video'
              ? { duration: Math.max(1, Math.min(60, Math.round(input.durationSec ?? 1))) }
              : {}),
          },
        });
        if (!presigned?.object_key || !presigned?.url) return false;
        const put = await fetch(presigned.url, { method: 'PUT', body: blob });
        if (!put.ok) return false;
        const created = await authClient.apiClient.request<Record<string, unknown>>({
          method: 'POST',
          path: '/api/v1/messages',
          idempotent: true,
          idempotencyKey: `media-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
          body: {
            message_type: input.kind,
            content: presigned.object_key,
            ...(input.replyToId ? { reply_to_id: input.replyToId } : {}),
          },
        });
        if (!created || created.type === 'support') return false;
        const mapped = mapApiMessageToChatMessage(created);
        if (mapped) {
          appendMessage({
            ...mapped,
            mediaUrl: input.uri,
            ...(input.durationSec ? { voiceDurationSec: input.durationSec } : {}),
            ...(input.filename ? { fileName: input.filename } : {}),
            ...(input.fileSizeBytes ? { fileSizeBytes: input.fileSizeBytes } : {}),
          });
        }
        return true;
      } catch {
        return false;
      }
    },
    [liveEnabled, authClient, appendMessage],
  );

  const editMessageLive = useCallback(
    async (messageId: string, content: string): Promise<boolean> => {
      if (!liveEnabled || !authClient) return false;
      try {
        await authClient.apiClient.request({
          method: 'POST',
          path: `/api/v1/messages/${encodeURIComponent(messageId)}/edit`,
          body: { content },
        });
        return true;
      } catch {
        return false;
      }
    },
    [liveEnabled, authClient],
  );

  const recallMessageLive = useCallback(
    async (messageId: string): Promise<boolean> => {
      if (!liveEnabled || !authClient) return false;
      try {
        await authClient.apiClient.request({
          method: 'POST',
          path: `/api/v1/messages/${encodeURIComponent(messageId)}/recall`,
          body: {},
        });
        return true;
      } catch {
        return false;
      }
    },
    [liveEnabled, authClient],
  );

  const favoriteMessageLive = useCallback(
    async (messageId: string, enabled: boolean): Promise<boolean> => {
      if (!liveEnabled || !authClient) return false;
      try {
        await authClient.apiClient.request({
          method: 'POST',
          path: `/api/v1/messages/${encodeURIComponent(messageId)}/favorite`,
          body: { enabled },
        });
        return true;
      } catch {
        return false;
      }
    },
    [liveEnabled, authClient],
  );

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
      sendMediaMessage,
      editMessageLive,
      recallMessageLive,
      favoriteMessageLive,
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
      sendMediaMessage,
      editMessageLive,
      recallMessageLive,
      favoriteMessageLive,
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
