import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  getConfiguredAuthClient,
  relationshipToCoupleInfo,
  type AuthClient,
} from '../auth/authClient';
import type {
  ConflictReviewDetailDto,
  ReviewFeedbackRating,
} from '../contracts/conflictReview';
import { createPreferenceClient, type PreferenceClient } from '../services/preferenceClient';
import { createReviewClient, type ReviewClient } from '../services/reviewClient';
import {
  buildNeutralGuardPauseNotice,
  createInitialConflictOverlayState,
  createInitialConflictReviewDetails,
  createInitialGuardReviewSeed,
  deriveGuardStatus,
  detailToReviewCard,
  reduceConflictOverlay,
  validatePreferenceInput,
  PREFERENCE_MAX_COUNT,
  type ConflictOverlayState,
  type ConflictReviewCard,
  type GuardStatus,
  type PersonalPreference,
  type PreferenceCategory,
  type RelationshipDiscreteState,
  type RelationshipEvaluation,
} from '../state/guardReview';
import { ApiError } from '../transport/apiClient';
import { useAuth } from './AuthProvider';
import { useCouple } from './CoupleProvider';
import { useGlobalRealtime } from './GlobalRealtimeProvider';
import { usePartnerChat } from './PartnerChatProvider';

export interface GuardReviewContextValue {
  guardStatus: GuardStatus;
  myGuardEnabled: boolean;
  vocalEmotionEnabled: boolean;
  guardNotice: string | null;
  toggleMyGuard: () => void;
  toggleVocalEmotion: () => void;
  /** True when the lists below are guest-sandbox examples, not real data. */
  isGuestExample: boolean;
  preferences: PersonalPreference[];
  preferenceError: string | null;
  addPreference: (category: PreferenceCategory, summary: string) => Promise<boolean>;
  updatePreference: (
    id: string,
    category: PreferenceCategory,
    summary: string,
  ) => Promise<boolean>;
  deletePreference: (id: string) => void;
  clearAllPreferences: () => void;
  evaluations: RelationshipEvaluation[];
  reviews: ConflictReviewCard[];
  reviewDetails: ConflictReviewDetailDto[];
  pendingShareInviteId: string | null;
  getReviewDetail: (id: string) => ConflictReviewDetailDto | null;
  /** Pulls the full detail (incl. curve series) for a list-loaded review. */
  refreshReviewDetail: (id: string) => void;
  voteReviewFeedback: (id: string, rating: ReviewFeedbackRating) => void;
  inviteReviewShare: (id: string) => Promise<{ ok: boolean; message: string }>;
  acceptReviewShare: (id: string) => Promise<{ ok: boolean; message: string }>;
  declineReviewShare: (id: string) => Promise<{ ok: boolean; message: string }>;
  revokeReviewShare: (id: string) => Promise<{ ok: boolean; message: string }>;
  archiveReviewRecord: (
    id: string,
    target: 'capsule' | 'memory',
  ) => Promise<{ ok: boolean; message: string }>;
  deleteReviewRecord: (id: string) => Promise<{ ok: boolean; message: string }>;
  generateReview: () => Promise<{ ok: boolean; message: string }>;
  overlayState: ConflictOverlayState;
  dismissConflictOverlay: () => void;
  enterMediationFromOverlay: () => void;
}

const GuardReviewContext = createContext<GuardReviewContextValue | null>(null);

interface RealtimeConflictPayload {
  evaluationId?: string;
  state?: RelationshipDiscreteState;
  summary?: string;
  isSafetyEvent?: boolean;
}

interface RealtimeBilateralInvitePayload {
  evaluationId?: string;
}

function reviewErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof ApiError) {
    if (err.status === 403) return '需双方同时开启沟通守护后，才能生成新的矛盾复盘。';
    if (err.status === 429) return '操作太频繁，请稍后再试。';
    if (err.status === 409) return '当前状态下不能这样操作，请刷新后再试。';
    if (err.status === 404) return '这条复盘记录已不存在或已被移除。';
    if (err.status === 503) return '服务端复盘模块暂不可用（503，可能尚未执行数据库迁移）';
    if (err.status === 422 || err.status === 400) return `请求参数异常（${err.status}）：${err.message}`;
    return `${fallback}（HTTP ${err.status}）`;
  }
  return fallback;
}

export function GuardReviewProvider({ children }: { children: ReactNode }) {
  const { user, tier, setCouple } = useAuth();
  const { couple, isPaired } = useCouple();
  const { subscribe } = useGlobalRealtime();
  const { partnerName } = usePartnerChat();

  const isGuestExample = tier === 'guest';
  // Guest-sandbox examples only; signed-in users get backend data or an
  // honest empty state (AUDIT-02). Seeds never enter account-scoped state.
  const guestSeed = useMemo(() => createInitialGuardReviewSeed(), []);
  const guestDetailSeed = useMemo(() => createInitialConflictReviewDetails(), []);

  const [myConsentAt, setMyConsentAt] = useState<string | null>(
    () => couple?.myMonitoringConsentAt ?? null,
  );
  const [partnerConsentAt, setPartnerConsentAt] = useState<string | null>(
    () => couple?.partnerMonitoringConsentAt ?? null,
  );
  const [vocalEmotionEnabled, setVocalEmotionEnabled] = useState<boolean>(
    () => user?.vocalEmotionEnabled ?? false,
  );
  const [guardNotice, setGuardNotice] = useState<string | null>(null);

  const [realPreferences, setRealPreferences] = useState<PersonalPreference[]>([]);
  const [preferenceError, setPreferenceError] = useState<string | null>(null);
  const [realReviewDetails, setRealReviewDetails] = useState<ConflictReviewDetailDto[]>([]);
  const [realEvaluations, setRealEvaluations] = useState<RelationshipEvaluation[]>([]);
  const [pendingShareInviteId, setPendingShareInviteId] = useState<string | null>(null);

  const [overlayState, dispatchOverlay] = useReducer(
    reduceConflictOverlay,
    undefined,
    createInitialConflictOverlayState,
  );

  const prevPartnerConsentRef = useRef<string | null>(
    couple?.partnerMonitoringConsentAt ?? null,
  );
  // Bumped on every auth identity change so realtime envelopes and async
  // loads captured under a previous account are dropped instead of surfacing
  // in the next account.
  const accountGenerationRef = useRef(0);
  const guardTogglePendingRef = useRef(false);
  const vocalTogglePendingRef = useRef(false);
  const idSeqRef = useRef(0);
  const nextId = (prefix: string) => {
    idSeqRef.current += 1;
    return `${prefix}-${Date.now().toString(36)}-${idSeqRef.current}`;
  };

  const clients = useCallback((): {
    auth: AuthClient;
    preferences: PreferenceClient;
    reviews: ReviewClient;
  } | null => {
    const auth = getConfiguredAuthClient();
    if (!auth) return null;
    return {
      auth,
      preferences: createPreferenceClient(auth.apiClient),
      reviews: createReviewClient(auth.apiClient),
    };
  }, []);

  // Sync consent when couple changes (e.g. login / unpair / partner toggle from server).
  useEffect(() => {
    const prevPartner = prevPartnerConsentRef.current;
    const nextMy = couple?.myMonitoringConsentAt ?? null;
    const nextPartner = couple?.partnerMonitoringConsentAt ?? null;
    prevPartnerConsentRef.current = nextPartner;
    setMyConsentAt(nextMy);
    setPartnerConsentAt(nextPartner);
    if (prevPartner && !nextPartner) {
      setGuardNotice(buildNeutralGuardPauseNotice());
      dispatchOverlay({ type: 'GUARD_PAUSED' });
    }
  }, [couple?.id, couple?.myMonitoringConsentAt, couple?.partnerMonitoringConsentAt]);

  useEffect(() => {
    if (user) {
      setVocalEmotionEnabled(user.vocalEmotionEnabled);
    }
  }, [user]);

  // Reset all account-scoped guard/review state on sign-out or account switch
  // so the previous account's preferences, reviews, notices, overlay history
  // and toggles never leak into guest mode or the next account. Declared after
  // the couple/vocal sync effects so it wins within the same commit (e.g. it
  // clears a spurious pause notice derived from the old partner's consent).
  // Consent/vocal values are re-derived from the incoming account, not kept.
  useEffect(() => {
    accountGenerationRef.current += 1;
    setRealPreferences([]);
    setRealReviewDetails([]);
    setRealEvaluations([]);
    setPendingShareInviteId(null);
    setPreferenceError(null);
    setGuardNotice(null);
    setMyConsentAt(couple?.myMonitoringConsentAt ?? null);
    setPartnerConsentAt(couple?.partnerMonitoringConsentAt ?? null);
    prevPartnerConsentRef.current = couple?.partnerMonitoringConsentAt ?? null;
    setVocalEmotionEnabled(user?.vocalEmotionEnabled ?? false);
    dispatchOverlay({ type: 'RESET' });
    // Intentionally keyed only on auth identity; couple/user are read from the
    // commit in which the identity changed (signIn/signOut set them together).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  // Load the signed-in user's real preferences. A fresh account honestly
  // starts empty; a load failure is surfaced, never masked with seed data.
  useEffect(() => {
    if (!user) return;
    const generation = accountGenerationRef.current;
    const bundle = clients();
    if (!bundle) {
      setPreferenceError('后端地址未配置，暂时无法加载你的个人沟通偏好。');
      return;
    }
    bundle.preferences
      .listPreferences()
      .then((items) => {
        if (generation !== accountGenerationRef.current) return;
        setRealPreferences(items);
        setPreferenceError(null);
      })
      .catch(() => {
        if (generation !== accountGenerationRef.current) return;
        setPreferenceError('个人沟通偏好加载失败，请检查网络后重新打开本页。');
      });
  }, [user?.id, clients]);

  // Load real conflict reviews once paired (list rows carry no curve series;
  // the detail screen refreshes its row on open).
  useEffect(() => {
    if (!user || tier !== 'paired') return;
    const generation = accountGenerationRef.current;
    const bundle = clients();
    if (!bundle) return;
    bundle.reviews
      .listEvaluations()
      .then((items) => {
        if (generation !== accountGenerationRef.current) return;
        setRealEvaluations(items);
      })
      .catch(() => {
        // Honest empty state stays; never mask with seed evaluations.
      });
    bundle.reviews
      .listReviews()
      .then((items) => {
        if (generation !== accountGenerationRef.current) return;
        setRealReviewDetails(items);
      })
      .catch((err) => {
        if (generation !== accountGenerationRef.current) return;
        setGuardNotice(
          reviewErrorMessage(err, '矛盾复盘加载失败，请检查网络后重新打开本页。'),
        );
      });
    // tier is read for the paired gate; reloads key on identity + pairing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, tier === 'paired', clients]);

  const guardStatus = useMemo(
    () =>
      deriveGuardStatus({
        isPaired: isPaired && tier === 'paired',
        myConsentAt,
        partnerConsentAt,
      }),
    [isPaired, tier, myConsentAt, partnerConsentAt],
  );

  // Immediately clear overlay whenever guard is not active.
  useEffect(() => {
    if (guardStatus !== 'active') {
      dispatchOverlay({ type: 'GUARD_PAUSED' });
    }
  }, [guardStatus]);

  // Subscribe to global realtime channel for conflict prompts and partner mediation invites.
  useEffect(() => {
    const generation = accountGenerationRef.current;
    return subscribe((envelope) => {
      // Drop envelopes delivered to a subscription from a previous account
      // (e.g. queued before sign-out/switch unsubscribed it).
      if (generation !== accountGenerationRef.current) {
        return;
      }
      if (envelope.type === 'review.share_invited') {
        const payload = (envelope.payload ?? {}) as { review_id?: string; reviewId?: string };
        const reviewId = payload.reviewId ?? payload.review_id;
        if (reviewId) {
          setPendingShareInviteId(reviewId);
        }
        return;
      }
      if (envelope.type === 'review.share_accepted') {
        const payload = (envelope.payload ?? {}) as { review_id?: string; reviewId?: string };
        const reviewId = payload.reviewId ?? payload.review_id;
        if (reviewId) {
          setPendingShareInviteId(null);
          setRealReviewDetails((prev) =>
            prev.map((item) =>
              item.id === reviewId
                ? {
                    ...item,
                    visibility: 'shared',
                    share: {
                      ...item.share,
                      status: 'accepted',
                      canViewDualSeries: item.sufficientEvidence,
                    },
                  }
                : item,
            ),
          );
        }
        return;
      }
      if (envelope.type === 'review.visibility_changed') {
        const payload = (envelope.payload ?? {}) as {
          review_id?: string;
          reviewId?: string;
          visibility?: string;
        };
        const reviewId = payload.reviewId ?? payload.review_id;
        if (reviewId && payload.visibility === 'private') {
          setRealReviewDetails((prev) =>
            prev.map((item) =>
              item.id === reviewId
                ? {
                    ...item,
                    visibility: 'private',
                    share: { ...item.share, status: 'revoked', canViewDualSeries: false },
                  }
                : item,
            ),
          );
        }
        return;
      }
      if (guardStatus !== 'active') {
        return;
      }
      if (envelope.type === 'relationship.conflict_prompt') {
        const payload = (envelope.payload ?? {}) as RealtimeConflictPayload & {
          evaluation_id?: string;
          is_safety_event?: boolean;
        };
        if (!payload.state) return;
        const evalId =
          payload.evaluationId ??
          payload.evaluation_id ??
          `conflict-${couple?.id ?? 'live'}-${Math.floor(Date.now() / 60000)}`;
        dispatchOverlay({
          type: 'RECEIVE_PROMPT',
          evaluationId: evalId,
          state: payload.state,
          isSafetyEvent: payload.isSafetyEvent ?? payload.is_safety_event,
          partnerName,
          summary:
            payload.summary ?? '麦麦感知到刚刚对话有些紧绷，要不要一起换个柔和方式聊聊？',
        });
      } else if (envelope.type === 'bilateral.invite') {
        const payload = (envelope.payload ?? {}) as RealtimeBilateralInvitePayload & {
          evaluation_id?: string;
          invitation_id?: string;
          invitationId?: string;
        };
        const evalId =
          payload.evaluationId ??
          payload.evaluation_id ??
          payload.invitation_id ??
          payload.invitationId;
        if (!evalId) return;
        dispatchOverlay({
          type: 'PARTNER_INVITED_MEDIATION',
          evaluationId: evalId,
          partnerName,
        });
      }
    });
  }, [subscribe, guardStatus, partnerName, user?.id]);

  const toggleMyGuard = useCallback(() => {
    if (!isPaired || tier !== 'paired' || guardTogglePendingRef.current) {
      return;
    }
    const bundle = clients();
    if (!bundle) {
      setGuardNotice('后端地址未配置，守护开关暂时无法同步。');
      return;
    }
    const generation = accountGenerationRef.current;
    const previousConsentAt = myConsentAt;
    const nextEnabled = !myConsentAt;
    guardTogglePendingRef.current = true;
    // Optimistic flip; rolled back below if the server does not confirm, so
    // the switch never claims consent the backend does not hold.
    setMyConsentAt(nextEnabled ? new Date().toISOString() : null);
    bundle.auth
      .setMonitoringConsent(nextEnabled)
      .then((relationship) => {
        if (generation !== accountGenerationRef.current) return;
        setMyConsentAt(relationship.monitoringConsentAt);
        setCouple(relationshipToCoupleInfo(relationship, couple));
        if (nextEnabled) {
          setGuardNotice(
            partnerConsentAt
              ? '沟通守护已生效，仅针对开启后的授权对话轻度感知。'
              : '已开启你的守护授权，等待伴侣同步开启后生效。',
          );
        } else {
          setGuardNotice(buildNeutralGuardPauseNotice());
          dispatchOverlay({ type: 'GUARD_PAUSED' });
        }
      })
      .catch(() => {
        if (generation !== accountGenerationRef.current) return;
        setMyConsentAt(previousConsentAt);
        setGuardNotice('守护开关同步失败，已恢复原状态，请检查网络后重试。');
      })
      .finally(() => {
        guardTogglePendingRef.current = false;
      });
  }, [isPaired, tier, myConsentAt, partnerConsentAt, clients, couple, setCouple]);

  const toggleVocalEmotion = useCallback(() => {
    if (vocalTogglePendingRef.current) return;
    const bundle = clients();
    if (!bundle || !user) {
      setGuardNotice('后端地址未配置，语音语气开关暂时无法同步。');
      return;
    }
    const generation = accountGenerationRef.current;
    const previous = vocalEmotionEnabled;
    const next = !previous;
    vocalTogglePendingRef.current = true;
    setVocalEmotionEnabled(next);
    bundle.auth
      .updateProfile({ vocalEmotionEnabled: next })
      .then((me) => {
        if (generation !== accountGenerationRef.current) return;
        setVocalEmotionEnabled(me.user.vocalEmotionEnabled);
      })
      .catch(() => {
        if (generation !== accountGenerationRef.current) return;
        setVocalEmotionEnabled(previous);
        setGuardNotice('语音语气开关同步失败，已恢复原状态，请检查网络后重试。');
      })
      .finally(() => {
        vocalTogglePendingRef.current = false;
      });
  }, [clients, user, vocalEmotionEnabled]);

  const addPreference = useCallback(
    async (category: PreferenceCategory, summary: string): Promise<boolean> => {
      const checked = validatePreferenceInput(summary);
      if (!checked.ok) {
        setPreferenceError(checked.error);
        return false;
      }
      if (realPreferences.length >= PREFERENCE_MAX_COUNT) {
        setPreferenceError(
          `个人沟通偏好最多保留 ${PREFERENCE_MAX_COUNT} 条，可先精简旧条目。`,
        );
        return false;
      }
      const bundle = clients();
      if (!bundle || !user) {
        setPreferenceError('后端地址未配置，偏好暂时无法保存。');
        return false;
      }
      const generation = accountGenerationRef.current;
      try {
        const created = await bundle.preferences.createPreference(category, checked.summary);
        if (generation !== accountGenerationRef.current) return false;
        setRealPreferences((prev) => [created, ...prev.filter((i) => i.id !== created.id)]);
        setPreferenceError(null);
        return true;
      } catch (err) {
        if (generation !== accountGenerationRef.current) return false;
        setPreferenceError(
          err instanceof ApiError && err.status === 409
            ? '这条偏好已经保存过了，或已达到 15 条上限。'
            : '偏好保存失败，请检查网络后重试。',
        );
        return false;
      }
    },
    [clients, user, realPreferences.length],
  );

  const updatePreference = useCallback(
    async (
      id: string,
      category: PreferenceCategory,
      summary: string,
    ): Promise<boolean> => {
      const checked = validatePreferenceInput(summary);
      if (!checked.ok) {
        setPreferenceError(checked.error);
        return false;
      }
      const bundle = clients();
      if (!bundle || !user) {
        setPreferenceError('后端地址未配置，偏好暂时无法保存。');
        return false;
      }
      const generation = accountGenerationRef.current;
      try {
        const updated = await bundle.preferences.updatePreference(id, category, checked.summary);
        if (generation !== accountGenerationRef.current) return false;
        setRealPreferences((prev) => prev.map((i) => (i.id === id ? updated : i)));
        setPreferenceError(null);
        return true;
      } catch (err) {
        if (generation !== accountGenerationRef.current) return false;
        setPreferenceError(
          err instanceof ApiError && err.status === 409
            ? '已有一条相同内容的偏好。'
            : '偏好保存失败，请检查网络后重试。',
        );
        return false;
      }
    },
    [clients, user],
  );

  const deletePreference = useCallback(
    (id: string) => {
      const bundle = clients();
      if (!bundle || !user) {
        setPreferenceError('后端地址未配置，偏好暂时无法删除。');
        return;
      }
      const generation = accountGenerationRef.current;
      bundle.preferences
        .deletePreference(id)
        .then(() => {
          if (generation !== accountGenerationRef.current) return;
          setRealPreferences((prev) => prev.filter((i) => i.id !== id));
          setPreferenceError(null);
        })
        .catch(() => {
          if (generation !== accountGenerationRef.current) return;
          setPreferenceError('偏好删除失败，请检查网络后重试。');
        });
    },
    [clients, user],
  );

  const clearAllPreferences = useCallback(() => {
    const bundle = clients();
    if (!bundle || !user) {
      setPreferenceError('后端地址未配置，偏好暂时无法清空。');
      return;
    }
    const generation = accountGenerationRef.current;
    bundle.preferences
      .clearPreferences()
      .then(() => {
        if (generation !== accountGenerationRef.current) return;
        setRealPreferences([]);
        setPreferenceError(null);
      })
      .catch(() => {
        if (generation !== accountGenerationRef.current) return;
        setPreferenceError('偏好清空失败，请检查网络后重试。');
      });
  }, [clients, user]);

  const generateReview = useCallback(async (): Promise<{ ok: boolean; message: string }> => {
    if (guardStatus !== 'active') {
      return {
        ok: false,
        message: '需双方同时开启沟通守护后，才能生成新的矛盾复盘。',
      };
    }
    const bundle = clients();
    if (!bundle) {
      return { ok: false, message: '后端地址未配置，暂时无法生成复盘。' };
    }
    const generation = accountGenerationRef.current;
    try {
      const detail = await bundle.reviews.generateReview(
        { triggerSource: 'manual' },
        nextId('review-generate'),
      );
      if (generation !== accountGenerationRef.current) {
        return { ok: false, message: '账号已切换，本次生成结果未载入。' };
      }
      setRealReviewDetails((prev) => [detail, ...prev.filter((i) => i.id !== detail.id)]);
      return {
        ok: true,
        message: detail.sufficientEvidence
          ? '已生成一条基于已授权对话的双视角复盘（仅你本人私密可见）。'
          : '当前证据不足以生成可靠双视角结论，已为你诚实列出信息缺口。',
      };
    } catch (err) {
      return {
        ok: false,
        message: reviewErrorMessage(err, '复盘生成失败，请检查网络后重试。'),
      };
    }
  }, [guardStatus, clients]);

  const preferences = isGuestExample ? guestSeed.preferences : realPreferences;
  // Real stage evaluations from GET /relationship-evaluations (F3 #61);
  // empty until the backend generation pipeline produces rows. Guests
  // see the labeled example only.
  const evaluations = isGuestExample ? guestSeed.evaluations : realEvaluations;
  const reviewDetails = isGuestExample ? guestDetailSeed : realReviewDetails;
  const reviews = useMemo(
    () => (isGuestExample ? guestSeed.reviews : realReviewDetails.map(detailToReviewCard)),
    [isGuestExample, guestSeed, realReviewDetails],
  );

  const getReviewDetail = useCallback(
    (id: string) => reviewDetails.find((item) => item.id === id) ?? null,
    [reviewDetails],
  );

  const refreshReviewDetail = useCallback(
    (id: string) => {
      if (isGuestExample) return;
      const bundle = clients();
      if (!bundle) return;
      const generation = accountGenerationRef.current;
      bundle.reviews
        .getReviewDetail(id)
        .then((detail) => {
          if (generation !== accountGenerationRef.current) return;
          setRealReviewDetails((prev) => {
            const exists = prev.some((i) => i.id === id);
            return exists
              ? prev.map((i) => (i.id === id ? detail : i))
              : [detail, ...prev];
          });
        })
        .catch(() => {
          // Keep the list-loaded row; the detail screen stays honest about
          // what it could load instead of fabricating a curve.
        });
    },
    [isGuestExample, clients],
  );

  const voteReviewFeedback = useCallback(
    (id: string, rating: ReviewFeedbackRating) => {
      const bundle = clients();
      if (!bundle || isGuestExample) return;
      const generation = accountGenerationRef.current;
      const previous = realReviewDetails.find((i) => i.id === id)?.myFeedback ?? null;
      setRealReviewDetails((prev) =>
        prev.map((item) => (item.id === id ? { ...item, myFeedback: rating } : item)),
      );
      bundle.reviews.submitFeedback(id, rating).catch(() => {
        if (generation !== accountGenerationRef.current) return;
        setRealReviewDetails((prev) =>
          prev.map((item) => (item.id === id ? { ...item, myFeedback: previous } : item)),
        );
        setGuardNotice('反馈同步失败，已恢复原选择，请检查网络后重试。');
      });
    },
    [clients, isGuestExample, realReviewDetails],
  );

  const shareAction = useCallback(
    async (
      id: string,
      action: 'invite' | 'accept' | 'decline' | 'revoke',
      successMessage: string,
    ): Promise<{ ok: boolean; message: string }> => {
      const bundle = clients();
      if (!bundle || isGuestExample) {
        return { ok: false, message: '后端地址未配置，暂时无法操作共享。' };
      }
      const generation = accountGenerationRef.current;
      try {
        const result = await bundle.reviews.updateShare(id, action);
        if (generation !== accountGenerationRef.current) {
          return { ok: false, message: '账号已切换，本次操作结果未载入。' };
        }
        if (action === 'accept' || action === 'decline') {
          setPendingShareInviteId((cur) => (cur === id ? null : cur));
        }
        setRealReviewDetails((prev) =>
          prev.map((item) =>
            item.id === id
              ? { ...item, visibility: result.visibility, share: result.share }
              : item,
          ),
        );
        if (action === 'accept') {
          // Unlocking dual series needs the full detail payload.
          refreshReviewDetail(id);
        }
        return { ok: true, message: successMessage };
      } catch (err) {
        return {
          ok: false,
          message: reviewErrorMessage(err, '共享操作失败，请检查网络后重试。'),
        };
      }
    },
    [clients, isGuestExample, refreshReviewDetail],
  );

  const inviteReviewShare = useCallback(
    (id: string) =>
      shareAction(id, 'invite', '已向对方发出共同查看邀请，对方同意后将解锁各自视角曲线。'),
    [shareAction],
  );

  const acceptReviewShare = useCallback(
    (id: string) => shareAction(id, 'accept', '双方已同意共享，现可切换查看各自视角温差。'),
    [shareAction],
  );

  const declineReviewShare = useCallback(
    (id: string) => shareAction(id, 'decline', '已暂不查看本次共享邀请。'),
    [shareAction],
  );

  const revokeReviewShare = useCallback(
    (id: string) => shareAction(id, 'revoke', '已切回仅自己私密可见。'),
    [shareAction],
  );

  const archiveReviewRecord = useCallback(
    async (
      id: string,
      target: 'capsule' | 'memory',
    ): Promise<{ ok: boolean; message: string }> => {
      const found = realReviewDetails.find((item) => item.id === id);
      if (!found) return { ok: false, message: '未找到该条复盘记录。' };
      if (target === 'memory' && found.visibility !== 'shared') {
        return { ok: false, message: '需双方同意共同查看后，才能存入共同记忆。' };
      }
      const bundle = clients();
      if (!bundle || isGuestExample) {
        return { ok: false, message: '后端地址未配置，暂时无法归档。' };
      }
      const generation = accountGenerationRef.current;
      try {
        const result = await bundle.reviews.archiveReview(id, target, nextId('review-archive'));
        if (generation !== accountGenerationRef.current) {
          return { ok: false, message: '账号已切换，本次操作结果未载入。' };
        }
        setRealReviewDetails((prev) =>
          prev.map((item) =>
            item.id === id ? { ...item, archivedMemoryId: result.archivedMemoryId } : item,
          ),
        );
        return {
          ok: true,
          message: target === 'capsule' ? '已整理至情绪胶囊草稿。' : '已留入双方共同记忆。',
        };
      } catch (err) {
        return {
          ok: false,
          message: reviewErrorMessage(err, '归档失败，请检查网络后重试。'),
        };
      }
    },
    [clients, isGuestExample, realReviewDetails],
  );

  const deleteReviewRecord = useCallback(
    async (id: string): Promise<{ ok: boolean; message: string }> => {
      const bundle = clients();
      if (!bundle || isGuestExample) {
        return { ok: false, message: '后端地址未配置，暂时无法删除。' };
      }
      const generation = accountGenerationRef.current;
      try {
        await bundle.reviews.deleteReview(id);
        if (generation !== accountGenerationRef.current) {
          return { ok: false, message: '账号已切换，本次操作结果未载入。' };
        }
        setRealReviewDetails((prev) => prev.filter((item) => item.id !== id));
        return { ok: true, message: '已删除这条复盘记录。' };
      } catch (err) {
        return {
          ok: false,
          message: reviewErrorMessage(err, '删除失败，请检查网络后重试。'),
        };
      }
    },
    [clients, isGuestExample],
  );

  const dismissConflictOverlay = useCallback(() => {
    dispatchOverlay({ type: 'DISMISS' });
  }, []);

  const enterMediationFromOverlay = useCallback(() => {
    dispatchOverlay({ type: 'ENTER_MEDIATION' });
  }, []);

  const value = useMemo<GuardReviewContextValue>(
    () => ({
      guardStatus,
      myGuardEnabled: Boolean(myConsentAt),
      vocalEmotionEnabled,
      guardNotice,
      toggleMyGuard,
      toggleVocalEmotion,
      isGuestExample,
      preferences,
      preferenceError,
      addPreference,
      updatePreference,
      deletePreference,
      clearAllPreferences,
      evaluations,
      reviews,
      reviewDetails,
      pendingShareInviteId,
      getReviewDetail,
      refreshReviewDetail,
      voteReviewFeedback,
      inviteReviewShare,
      acceptReviewShare,
      declineReviewShare,
      revokeReviewShare,
      archiveReviewRecord,
      deleteReviewRecord,
      generateReview,
      overlayState,
      dismissConflictOverlay,
      enterMediationFromOverlay,
    }),
    [
      guardStatus,
      myConsentAt,
      vocalEmotionEnabled,
      guardNotice,
      toggleMyGuard,
      toggleVocalEmotion,
      isGuestExample,
      preferences,
      preferenceError,
      addPreference,
      updatePreference,
      deletePreference,
      clearAllPreferences,
      evaluations,
      reviews,
      reviewDetails,
      pendingShareInviteId,
      getReviewDetail,
      refreshReviewDetail,
      voteReviewFeedback,
      inviteReviewShare,
      acceptReviewShare,
      declineReviewShare,
      revokeReviewShare,
      archiveReviewRecord,
      deleteReviewRecord,
      generateReview,
      overlayState,
      dismissConflictOverlay,
      enterMediationFromOverlay,
    ],
  );

  return (
    <GuardReviewContext.Provider value={value}>{children}</GuardReviewContext.Provider>
  );
}

export function useGuardReview(): GuardReviewContextValue {
  const ctx = useContext(GuardReviewContext);
  if (!ctx) {
    throw new Error('useGuardReview must be used inside GuardReviewProvider');
  }
  return ctx;
}
