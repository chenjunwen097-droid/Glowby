import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { getConfiguredAuthClient } from '../auth/authClient';
import type { EmotionKey } from '../assets/placeholderSpec';
import type { StatusCardDto } from '../contracts/api';
import { createStatusCard } from '../state/statusCard';
import { unixSecondsToIso } from '../transport/contract';
import { useAuth } from './AuthProvider';
import { useGlobalRealtime } from './GlobalRealtimeProvider';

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

function mapStatusCardRow(row: Record<string, unknown>): StatusCardDto | null {
  const id = typeof row.id === 'string' ? row.id : '';
  const authorId = String(row.user_id ?? row.userId ?? '');
  if (!id || !authorId) return null;
  const createdAtRaw = row.created_at ?? row.createdAt;
  const expiresAtRaw = row.expires_at ?? row.expiresAt;
  const createdAt =
    typeof createdAtRaw === 'number'
      ? (unixSecondsToIso(createdAtRaw) ?? new Date().toISOString())
      : typeof createdAtRaw === 'string'
        ? createdAtRaw
        : new Date().toISOString();
  const expiresAt =
    typeof expiresAtRaw === 'number'
      ? (unixSecondsToIso(expiresAtRaw) ?? createdAt)
      : typeof expiresAtRaw === 'string'
        ? expiresAtRaw
        : createdAt;
  return {
    id,
    authorId,
    emotion: (typeof row.emotion === 'string' ? row.emotion : 'calm') as EmotionKey,
    note: typeof row.note === 'string' ? row.note : '',
    photoUrl: null,
    createdAt,
    expiresAt,
  };
}

const StatusCardContext = createContext<StatusCardContextValue | null>(null);

export interface StatusCardProviderProps {
  children: ReactNode;
}

export function StatusCardProvider({ children }: StatusCardProviderProps) {
  const { user, tier, guestSandbox } = useAuth();
  const { subscribe } = useGlobalRealtime();
  const [myCard, setMyCard] = useState<StatusCardDto | null>(null);
  const [partnerCard, setPartnerCard] = useState<StatusCardDto | null>(null);
  const [draft, setDraft] = useState<StatusCardDraft | null>(null);

  const authClient = getConfiguredAuthClient();
  const liveEnabled = Boolean(authClient && tier === 'paired' && user);

  const refreshStatusCards = useCallback(async () => {
    if (!liveEnabled || !authClient || !user) return;
    try {
      const rows = await authClient.apiClient.request<Array<Record<string, unknown>>>({
        method: 'GET',
        path: '/api/v1/status-cards',
      });
      if (!Array.isArray(rows)) return;
      let nextMine: StatusCardDto | null = null;
      let nextPartner: StatusCardDto | null = null;
      for (const row of rows) {
        const mapped = mapStatusCardRow(row);
        if (!mapped) continue;
        if (mapped.authorId === user.id) {
          nextMine = mapped;
        } else {
          nextPartner = mapped;
        }
      }
      setMyCard(nextMine);
      setPartnerCard(nextPartner);
    } catch {
      // Keep current snapshot on transient failure.
    }
  }, [liveEnabled, authClient, user]);

  // Clear cards and drafts on auth identity change so guest sandbox never migrates.
  useEffect(() => {
    setMyCard(null);
    setPartnerCard(null);
    setDraft(null);
    if (liveEnabled) {
      void refreshStatusCards();
    }
  }, [user?.id, liveEnabled, refreshStatusCards]);

  // Live partner/self status card updates over WS (`#69`).
  useEffect(() => {
    if (!liveEnabled || !user) return;
    return subscribe((event) => {
      if ((event.type as string) === 'resync') {
        void refreshStatusCards();
        return;
      }
      if (event.type !== 'relationship.state_card') return;
      const payload = event.payload as Record<string, unknown> | null;
      if (!payload) return;
      const ownerId = String(payload.userId ?? payload.user_id ?? '');
      if (payload.removed === true) {
        if (ownerId === user.id) setMyCard(null);
        else if (ownerId) setPartnerCard(null);
        return;
      }
      const mapped = mapStatusCardRow(payload);
      if (!mapped) return;
      if (mapped.authorId === user.id) setMyCard(mapped);
      else setPartnerCard(mapped);
    });
  }, [liveEnabled, user, subscribe, refreshStatusCards]);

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
      } else if (liveEnabled && authClient) {
        void authClient.apiClient
          .request<Record<string, unknown>>({
            method: 'POST',
            path: '/api/v1/status-cards',
            body: {
              note: input.note,
              emotion: input.emotion,
            },
          })
          .then((res) => {
            if (res && res.type !== 'support') {
              const mapped = mapStatusCardRow(res);
              if (mapped) {
                setMyCard({ ...mapped, photoUrl: mapped.photoUrl ?? input.photoUrl });
              }
            }
          })
          .catch(() => {
            // Keep optimistic card; next refresh reconciles.
          });
      }
      return card;
    },
    [user?.id, tier, guestSandbox, liveEnabled, authClient],
  );

  const removeMyCard = useCallback(() => {
    setMyCard(null);
    if (tier === 'guest') {
      guestSandbox.clearDemoStatusCard();
    } else if (liveEnabled && authClient) {
      void authClient.apiClient
        .request({
          method: 'POST',
          path: '/api/v1/status-cards',
          body: { remove: true },
        })
        .catch(() => {
          // Ignore transient delete error; next refresh reconciles.
        });
    }
  }, [tier, guestSandbox, liveEnabled, authClient]);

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
