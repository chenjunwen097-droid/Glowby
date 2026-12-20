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
import {
  canCancelScheduledCapsule,
  createCapsuleFromDraft,
  createWelcomeDemoCapsule,
  isCapsuleDelivered,
  type CapsuleDraft,
  type CapsuleRecord,
} from '../state/capsule';
import { buildCapsuleMessageBody } from '../state/capsuleSend';
import { unixSecondsToIso } from '../transport/contract';
import { useAuth } from './AuthProvider';

function mapServerCapsuleRow(
  row: Record<string, unknown>,
  viewerId: string,
  partnerLabel: string,
): CapsuleRecord | null {
  const id = typeof row.id === 'string' ? row.id : '';
  const senderId = String(row.sender_id ?? row.senderId ?? '');
  if (!id || !senderId) return null;
  const toIso = (val: unknown): string | null => {
    if (typeof val === 'number') return unixSecondsToIso(val);
    if (typeof val === 'string' && val.trim()) return val;
    return null;
  };
  const createdAt = toIso(row.created_at ?? row.createdAt) ?? new Date().toISOString();
  const isSent = senderId === viewerId;
  const emotionRaw = row.capsule_emotion ?? row.capsuleEmotion;
  const audioDurRaw = row.capsule_audio_duration_sec ?? row.capsuleAudioDurationSec;
  return {
    id,
    senderId,
    recipientId: String(row.recipient_id ?? row.recipientId ?? ''),
    direction: isSent ? 'sent' : 'received',
    senderLabel: isSent ? '我' : partnerLabel,
    emotion: typeof emotionRaw === 'string' ? (emotionRaw as EmotionKey) : null,
    content: typeof row.content === 'string' ? row.content : null,
    audioUrl: null,
    audioDurationSec: typeof audioDurRaw === 'number' ? audioDurRaw : null,
    transcript:
      typeof (row.capsule_transcript ?? row.capsuleTranscript) === 'string'
        ? String(row.capsule_transcript ?? row.capsuleTranscript)
        : null,
    scheduledDeliverAt: toIso(row.scheduled_deliver_at ?? row.scheduledDeliverAt),
    deliveredAt: toIso(row.delivered_at ?? row.deliveredAt),
    capsuleOpenedAt: toIso(row.capsule_opened_at ?? row.capsuleOpenedAt),
    capsuleArchivedAt: toIso(row.capsule_archived_at ?? row.capsuleArchivedAt),
    createdAt,
    isWelcomeDemo: false,
    isLocalSimulated: false,
  };
}

export interface CapsuleContextValue {
  capsules: CapsuleRecord[];
  draft: CapsuleDraft | null;
  setDraft: (draft: CapsuleDraft | null) => void;
  /** Paired: real backend send (null on failure, draft kept). Unpaired: local simulated. */
  sendDraft: (input?: CapsuleDraft) => Promise<CapsuleRecord | null>;
  unsealCapsule: (capsuleId: string) => void;
  archiveCapsule: (capsuleId: string) => void;
  cancelScheduledCapsule: (capsuleId: string) => boolean;
}

const CapsuleContext = createContext<CapsuleContextValue | null>(null);

export interface CapsuleProviderProps {
  children: ReactNode;
}

export function CapsuleProvider({ children }: CapsuleProviderProps) {
  const { user, couple, tier, guestSandbox } = useAuth();
  const [capsules, setCapsules] = useState<CapsuleRecord[]>(() =>
    tier === 'guest' ? [createWelcomeDemoCapsule()] : [],
  );
  const [draft, setDraft] = useState<CapsuleDraft | null>(null);

  // Welcome demo capsule is strictly guest-only (`#69`); paired accounts hydrate from backend.
  useEffect(() => {
    setDraft(null);
    if (tier === 'guest') {
      setCapsules([createWelcomeDemoCapsule()]);
      return;
    }
    setCapsules([]);
    const authClient = getConfiguredAuthClient();
    if (tier !== 'paired' || !authClient || !user) return;
    let cancelled = false;
    const partnerLabel = couple?.partnerNickname?.trim() || 'TA';
    void Promise.all([
      authClient.apiClient
        .request<Array<Record<string, unknown>>>({
          method: 'GET',
          path: '/api/v1/messages?limit=100',
        })
        .catch(() => []),
      authClient.apiClient
        .request<Array<Record<string, unknown>>>({
          method: 'GET',
          path: '/api/v1/capsules/pending',
        })
        .catch(() => []),
    ]).then(([msgRows, pendingRows]) => {
      if (cancelled) return;
      const byId = new Map<string, CapsuleRecord>();
      if (Array.isArray(msgRows)) {
        for (const row of msgRows) {
          const type = row.message_type ?? row.messageType;
          if (type !== 'capsule') continue;
          const mapped = mapServerCapsuleRow(row, user.id, partnerLabel);
          if (mapped) byId.set(mapped.id, mapped);
        }
      }
      if (Array.isArray(pendingRows)) {
        for (const row of pendingRows) {
          const mapped = mapServerCapsuleRow(row, user.id, partnerLabel);
          if (mapped) byId.set(mapped.id, mapped);
        }
      }
      const hydrated = Array.from(byId.values()).sort(
        (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt),
      );
      setCapsules(hydrated);
    });
    return () => {
      cancelled = true;
    };
  }, [user?.id, tier, couple?.partnerNickname]);

  const sendDraft = useCallback(
    async (input?: CapsuleDraft): Promise<CapsuleRecord | null> => {
      const targetDraft = input ?? draft;
      if (!targetDraft || tier === 'guest') {
        return null;
      }
      const authClient = getConfiguredAuthClient();
      if (tier === 'paired' && authClient) {
        try {
          let audioObjectKey: string | null = null;
          if (targetDraft.audioUrl) {
            const blob = await (await fetch(targetDraft.audioUrl)).blob();
            const presigned = await authClient.apiClient.request<{
              object_key?: string;
              url?: string;
            }>({
              method: 'POST',
              path: '/api/v1/media/presign',
              body: {
                kind: 'capsule',
                filename: 'capsule.m4a',
                size: blob.size,
                duration: Math.max(
                  1,
                  Math.min(60, Math.round(targetDraft.audioDurationSec ?? 1)),
                ),
              },
            });
            if (!presigned?.object_key || !presigned?.url) return null;
            const put = await fetch(presigned.url, { method: 'PUT', body: blob });
            if (!put.ok) return null;
            audioObjectKey = presigned.object_key;
          }
          const idempotencyKey = `cap-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
          const created = await authClient.apiClient.request<{
            id?: string;
            delivered_at?: number | null;
            scheduled_deliver_at?: number | null;
          }>({
            method: 'POST',
            path: '/api/v1/messages',
            idempotent: true,
            idempotencyKey,
            body: buildCapsuleMessageBody(targetDraft, audioObjectKey),
          });
          if (!created?.id) return null;
          const record: CapsuleRecord = {
            ...createCapsuleFromDraft(targetDraft, {
              senderId: user?.id ?? 'local-user',
              recipientId: couple?.partnerId ?? 'partner',
              isLocalSimulated: false,
            }),
            id: created.id,
            deliveredAt: created.delivered_at
              ? new Date(created.delivered_at * 1000).toISOString()
              : null,
            scheduledDeliverAt: created.scheduled_deliver_at
              ? new Date(created.scheduled_deliver_at * 1000).toISOString()
              : null,
          };
          setCapsules((prev) => [record, ...prev]);
          setDraft(null);
          return record;
        } catch {
          return null; // Draft kept; result screen surfaces the failure.
        }
      }
      const record = createCapsuleFromDraft(targetDraft, {
        senderId: user?.id ?? 'local-user',
        recipientId: couple?.partnerId ?? 'local-sandbox',
        isLocalSimulated: true,
      });
      setCapsules((prev) => [record, ...prev]);
      setDraft(null);
      return record;
    },
    [draft, tier, user?.id, couple?.partnerId],
  );

  const unsealCapsule = useCallback(
    (capsuleId: string) => {
      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();
      const target = capsules.find((item) => item.id === capsuleId);
      setCapsules((prev) =>
        prev.map((item) => {
          if (item.id !== capsuleId) return item;
          if (!isCapsuleDelivered(item, nowMs)) return item;
          if (item.isWelcomeDemo && tier === 'guest') {
            guestSandbox.markWelcomeCapsuleOpened();
          }
          if (item.capsuleOpenedAt !== null) return item;
          return {
            ...item,
            capsuleOpenedAt: nowIso,
          };
        }),
      );
      const authClient = getConfiguredAuthClient();
      if (
        tier === 'paired' &&
        authClient &&
        target &&
        !target.isLocalSimulated &&
        !target.isWelcomeDemo
      ) {
        void authClient.apiClient
          .request({
            method: 'POST',
            path: `/api/v1/messages/${encodeURIComponent(capsuleId)}/open`,
            body: {},
          })
          .catch(() => {
            // Keep optimistic opened state; next refresh reconciles.
          });
      }
    },
    [capsules, tier, guestSandbox],
  );

  const archiveCapsule = useCallback(
    (capsuleId: string) => {
      const nowIso = new Date().toISOString();
      const target = capsules.find((item) => item.id === capsuleId);
      setCapsules((prev) =>
        prev.map((item) => {
          if (item.id !== capsuleId || item.capsuleOpenedAt === null) {
            return item;
          }
          return {
            ...item,
            capsuleArchivedAt: item.capsuleArchivedAt ?? nowIso,
          };
        }),
      );
      const authClient = getConfiguredAuthClient();
      if (
        tier === 'paired' &&
        authClient &&
        target &&
        !target.isLocalSimulated &&
        !target.isWelcomeDemo
      ) {
        void authClient.apiClient
          .request({
            method: 'POST',
            path: `/api/v1/messages/${encodeURIComponent(capsuleId)}/archive`,
            body: { enabled: true },
          })
          .catch(() => {
            // Non-fatal; next refresh reconciles.
          });
      }
    },
    [capsules, tier],
  );

  const cancelScheduledCapsule = useCallback(
    (capsuleId: string): boolean => {
      const target = capsules.find((c) => c.id === capsuleId);
      if (!target || !canCancelScheduledCapsule(target)) {
        return false;
      }
      setCapsules((prev) => prev.filter((c) => c.id !== capsuleId));
      const authClient = getConfiguredAuthClient();
      if (tier === 'paired' && authClient && !target.isLocalSimulated) {
        void authClient.apiClient
          .request({
            method: 'POST',
            path: `/api/v1/messages/${encodeURIComponent(capsuleId)}/recall`,
            body: {},
          })
          .catch(() => {
            // Non-fatal optimistic removal; next refresh reconciles server state.
          });
      }
      return true;
    },
    [capsules, tier],
  );

  const value = useMemo<CapsuleContextValue>(
    () => ({
      capsules,
      draft,
      setDraft,
      sendDraft,
      unsealCapsule,
      archiveCapsule,
      cancelScheduledCapsule,
    }),
    [capsules, draft, sendDraft, unsealCapsule, archiveCapsule, cancelScheduledCapsule],
  );

  return <CapsuleContext.Provider value={value}>{children}</CapsuleContext.Provider>;
}

export function useCapsules(): CapsuleContextValue {
  const ctx = useContext(CapsuleContext);
  if (!ctx) {
    throw new Error('useCapsules must be used inside CapsuleProvider');
  }
  return ctx;
}
