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
import {
  canCancelScheduledCapsule,
  createCapsuleFromDraft,
  createWelcomeDemoCapsule,
  isCapsuleDelivered,
  type CapsuleDraft,
  type CapsuleRecord,
} from '../state/capsule';
import { buildCapsuleMessageBody } from '../state/capsuleSend';
import { useAuth } from './AuthProvider';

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

  // Welcome demo capsule is strictly guest-only (`#69`); never seed for paired accounts.
  useEffect(() => {
    setCapsules(tier === 'guest' ? [createWelcomeDemoCapsule()] : []);
    setDraft(null);
  }, [user?.id, tier]);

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
          const created = await authClient.apiClient.request<{
            id?: string;
            delivered_at?: number | null;
            scheduled_deliver_at?: number | null;
          }>({
            method: 'POST',
            path: '/api/v1/messages',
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
    },
    [tier, guestSandbox],
  );

  const archiveCapsule = useCallback((capsuleId: string) => {
    const nowIso = new Date().toISOString();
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
  }, []);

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
