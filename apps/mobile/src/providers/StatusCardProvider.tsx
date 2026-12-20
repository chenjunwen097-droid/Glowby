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

interface MappedStatusCard {
  card: StatusCardDto;
  photoObjectKey: string | null;
}

function mapStatusCardRow(row: Record<string, unknown>): MappedStatusCard | null {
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
  const photoKeyRaw = row.photo_object_key ?? row.photoObjectKey;
  const photoObjectKey =
    typeof photoKeyRaw === 'string' && photoKeyRaw.trim().length > 0
      ? photoKeyRaw.trim()
      : null;
  const directPhotoUrlRaw = row.photo_url ?? row.photoUrl;
  const directPhotoUrl =
    typeof directPhotoUrlRaw === 'string' && directPhotoUrlRaw.trim().length > 0
      ? directPhotoUrlRaw.trim()
      : null;
  return {
    card: {
      id,
      authorId,
      emotion: (typeof row.emotion === 'string' ? row.emotion : 'calm') as EmotionKey,
      note: typeof row.note === 'string' ? row.note : '',
      photoUrl: directPhotoUrl,
      createdAt,
      expiresAt,
    },
    photoObjectKey,
  };
}

function guessImageFilename(uri: string): string {
  const ext = (uri.split('?')[0].split('.').pop() ?? 'jpg').toLowerCase();
  const safeExt = ['jpg', 'jpeg', 'png', 'webp'].includes(ext) ? ext : 'jpg';
  return `status.${safeExt}`;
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
  const photoUrlCacheRef = useRef<Map<string, string>>(new Map());

  const userId = user?.id ?? null;
  const authClient = getConfiguredAuthClient();
  const liveEnabled = Boolean(authClient && tier === 'paired' && userId);
  const prevSessionKeyRef = useRef<string | null>(null);

  const resolveCardPhotoUrl = useCallback(
    async (cardId: string, isOwn: boolean) => {
      if (!liveEnabled || !authClient) return;
      try {
        const res = await authClient.apiClient.request<{ url?: string }>({
          method: 'POST',
          path: '/api/v1/media/presign',
          body: { status_card_id: cardId },
        });
        const signedUrl = typeof res?.url === 'string' && res.url.trim() ? res.url.trim() : null;
        if (!signedUrl) return;
        photoUrlCacheRef.current.set(cardId, signedUrl);
        const patch = (prev: StatusCardDto | null) =>
          prev && prev.id === cardId ? { ...prev, photoUrl: signedUrl } : prev;
        if (isOwn) setMyCard(patch);
        else setPartnerCard(patch);
      } catch {
        // Keep cached/local photo if presign fails transiently.
      }
    },
    [liveEnabled, authClient],
  );

  const applyMappedCard = useCallback(
    (mapped: MappedStatusCard, isOwn: boolean, fallbackUrl?: string | null) => {
      const cached = photoUrlCacheRef.current.get(mapped.card.id) ?? null;
      const nextUrl = mapped.card.photoUrl ?? cached ?? fallbackUrl ?? null;
      if (nextUrl) {
        photoUrlCacheRef.current.set(mapped.card.id, nextUrl);
      }
      const nextCard: StatusCardDto = { ...mapped.card, photoUrl: nextUrl };
      if (isOwn) setMyCard(nextCard);
      else setPartnerCard(nextCard);
      // Fetch presigned URL whenever backend reports a photo_object_key and we don't have a URL yet.
      if (mapped.photoObjectKey && !nextUrl) {
        void resolveCardPhotoUrl(mapped.card.id, isOwn);
      }
    },
    [resolveCardPhotoUrl],
  );

  const refreshStatusCards = useCallback(async () => {
    if (!liveEnabled || !authClient || !userId) return;
    try {
      const rows = await authClient.apiClient.request<Array<Record<string, unknown>>>({
        method: 'GET',
        path: '/api/v1/status-cards',
      });
      if (!Array.isArray(rows)) return;
      let nextMine: MappedStatusCard | null = null;
      let nextPartner: MappedStatusCard | null = null;
      for (const row of rows) {
        const mapped = mapStatusCardRow(row);
        if (!mapped) continue;
        if (mapped.card.authorId === userId) {
          nextMine = mapped;
        } else {
          nextPartner = mapped;
        }
      }
      if (nextMine) applyMappedCard(nextMine, true);
      else setMyCard(null);
      if (nextPartner) applyMappedCard(nextPartner, false);
      else setPartnerCard(null);
    } catch {
      // Keep current snapshot on transient failure.
    }
  }, [liveEnabled, authClient, userId, applyMappedCard]);

  // Clear cards and drafts only when the actual auth identity or pairing mode
  // changes (not when `user` gets a new object reference from refreshRelationship).
  useEffect(() => {
    const sessionKey = `${userId ?? ''}:${liveEnabled ? '1' : '0'}`;
    if (prevSessionKeyRef.current !== sessionKey) {
      prevSessionKeyRef.current = sessionKey;
      photoUrlCacheRef.current.clear();
      setMyCard(null);
      setPartnerCard(null);
      setDraft(null);
    }
    if (liveEnabled) {
      void refreshStatusCards();
    }
  }, [userId, liveEnabled, refreshStatusCards]);

  // Live partner/self status card updates over WS (`#69`).
  useEffect(() => {
    if (!liveEnabled || !userId) return;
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
        if (ownerId === userId) setMyCard(null);
        else if (ownerId) setPartnerCard(null);
        return;
      }
      const mapped = mapStatusCardRow(payload);
      if (!mapped) return;
      applyMappedCard(mapped, mapped.card.authorId === userId);
    });
  }, [liveEnabled, userId, subscribe, refreshStatusCards, applyMappedCard]);

  const publishCard = useCallback(
    (input: StatusCardDraft): StatusCardDto => {
      const localPhotoUrl = tier === 'paired' ? input.photoUrl : null;
      const card = createStatusCard({
        authorId: user?.id ?? 'guest-sandbox',
        emotion: input.emotion,
        note: input.note,
        photoUrl: localPhotoUrl,
      });
      if (localPhotoUrl) {
        photoUrlCacheRef.current.set(card.id, localPhotoUrl);
      }
      setMyCard(card);
      if (tier === 'guest') {
        guestSandbox.setDemoStatusCard({
          emotion: input.emotion,
          note: input.note,
        });
      } else if (liveEnabled && authClient) {
        void (async () => {
          let photoObjectKey: string | null = null;
          if (localPhotoUrl) {
            try {
              const blob = await (await fetch(localPhotoUrl)).blob();
              const presigned = await authClient.apiClient.request<{
                object_key?: string;
                url?: string;
              }>({
                method: 'POST',
                path: '/api/v1/media/presign',
                body: {
                  kind: 'image',
                  filename: guessImageFilename(localPhotoUrl),
                  size: blob.size,
                },
              });
              if (presigned?.object_key && presigned?.url) {
                const put = await fetch(presigned.url, { method: 'PUT', body: blob });
                if (put.ok) {
                  photoObjectKey = presigned.object_key;
                }
              }
            } catch {
              // Proceed without server photo key; sender still sees optimistic local photo.
            }
          }
          try {
            const res = await authClient.apiClient.request<Record<string, unknown>>({
              method: 'POST',
              path: '/api/v1/status-cards',
              body: {
                note: input.note,
                emotion: input.emotion,
                ...(photoObjectKey ? { photo_object_key: photoObjectKey } : {}),
              },
            });
            if (res && res.type !== 'support') {
              const mapped = mapStatusCardRow(res);
              if (mapped) {
                applyMappedCard(mapped, true, localPhotoUrl);
              }
            }
          } catch {
            // Keep optimistic card; next refresh reconciles.
          }
        })();
      }
      return card;
    },
    [user?.id, tier, guestSandbox, liveEnabled, authClient, applyMappedCard],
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
