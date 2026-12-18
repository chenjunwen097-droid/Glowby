import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type { EmotionKey } from '../assets/placeholderSpec';
import type { StatusCardDto } from '../contracts/api';
import { createStatusCard } from '../state/statusCard';
import { useAuth } from './AuthProvider';

export interface StatusCardDraft {
  emotion: EmotionKey;
  note: string;
  photoUrl: string | null;
}

export interface StatusCardContextValue {
  myCard: StatusCardDto | null;
  partnerCard: StatusCardDto | null;
  draft: StatusCardDraft | null;
  setDraft: (draft: StatusCardDraft | null) => void;
  publishCard: (input: StatusCardDraft) => StatusCardDto;
  removeMyCard: () => void;
}

const StatusCardContext = createContext<StatusCardContextValue | null>(null);

export interface StatusCardProviderProps {
  children: ReactNode;
}

export function StatusCardProvider({ children }: StatusCardProviderProps) {
  const { user, tier, guestSandbox } = useAuth();
  const [myCard, setMyCard] = useState<StatusCardDto | null>(null);
  const [partnerCard, setPartnerCard] = useState<StatusCardDto | null>(null);
  const [draft, setDraft] = useState<StatusCardDraft | null>(null);

  // Clear cards and drafts on auth identity change so guest sandbox never migrates.
  useEffect(() => {
    setMyCard(null);
    setPartnerCard(null);
    setDraft(null);
  }, [user?.id]);

  const publishCard = useCallback(
    (input: StatusCardDraft): StatusCardDto => {
      const card = createStatusCard({
        authorId: user?.id ?? 'guest-sandbox',
        emotion: input.emotion,
        note: input.note,
        photoUrl: tier === 'paired' ? input.photoUrl : null,
      });
      setMyCard(card);
      if (tier === 'guest') {
        guestSandbox.setDemoStatusCard({
          emotion: input.emotion,
          note: input.note,
        });
      }
      return card;
    },
    [user?.id, tier, guestSandbox],
  );

  const removeMyCard = useCallback(() => {
    setMyCard(null);
    if (tier === 'guest') {
      guestSandbox.clearDemoStatusCard();
    }
  }, [tier, guestSandbox]);

  const value = useMemo<StatusCardContextValue>(
    () => ({
      myCard,
      partnerCard,
      draft,
      setDraft,
      publishCard,
      removeMyCard,
    }),
    [myCard, partnerCard, draft, publishCard, removeMyCard],
  );

  return <StatusCardContext.Provider value={value}>{children}</StatusCardContext.Provider>;
}

export function useStatusCards(): StatusCardContextValue {
  const ctx = useContext(StatusCardContext);
  if (!ctx) {
    throw new Error('useStatusCards must be used inside StatusCardProvider');
  }
  return ctx;
}
