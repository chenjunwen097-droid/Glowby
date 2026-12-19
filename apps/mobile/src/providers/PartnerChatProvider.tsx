import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { createConfirmedMediationMessage } from '../state/mediation';
import { createDemoPartnerMessages, type ChatMessage } from '../state/partnerChat';
import { useAuth } from './AuthProvider';
import { useCouple } from './CoupleProvider';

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
  appendMessage: (message: ChatMessage) => void;
  replaceMessage: (next: ChatMessage) => void;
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
  const { couple } = useCouple();

  const viewerId = user?.id ?? 'me';
  const partnerId = couple?.partnerId ?? 'partner';
  const partnerName = couple?.partnerNickname ?? '你的伴侣';
  const coupleId = couple?.id ?? 'demo-couple';

  const [messages, setMessages] = useState<ChatMessage[]>(() =>
    createDemoPartnerMessages(Date.now(), viewerId, partnerId),
  );

  // Reset shared timeline on user / couple identity change.
  useEffect(() => {
    setMessages(createDemoPartnerMessages(Date.now(), viewerId, partnerId));
  }, [viewerId, partnerId, coupleId]);

  const appendMessage = useCallback((message: ChatMessage) => {
    setMessages((prev) => [...prev, message]);
  }, []);

  const replaceMessage = useCallback((next: ChatMessage) => {
    setMessages((prev) => prev.map((m) => (m.id === next.id ? next : m)));
  }, []);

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
      return msg;
    },
    [coupleId, viewerId],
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
      appendMessage,
      replaceMessage,
      sendConfirmedMediationMessage,
      sendBilateralInviteMessage,
    }),
    [
      messages,
      viewerId,
      partnerId,
      partnerName,
      coupleId,
      appendMessage,
      replaceMessage,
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
