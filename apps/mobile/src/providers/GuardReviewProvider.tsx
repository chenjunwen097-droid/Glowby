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
import type {
  ConflictReviewDetailDto,
  ReviewFeedbackRating,
} from '../contracts/conflictReview';
import {
  buildNeutralGuardPauseNotice,
  createInitialConflictOverlayState,
  createInitialConflictReviewDetails,
  createInitialGuardReviewSeed,
  deriveGuardStatus,
  evaluateEvidenceGate,
  reduceConflictOverlay,
  reducePreferences,
  type ConflictOverlayState,
  type ConflictReviewCard,
  type GuardStatus,
  type PersonalPreference,
  type PreferenceCategory,
  type RelationshipDiscreteState,
  type RelationshipEvaluation,
} from '../state/guardReview';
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
  preferences: PersonalPreference[];
  preferenceError: string | null;
  addPreference: (category: PreferenceCategory, summary: string) => boolean;
  updatePreference: (id: string, category: PreferenceCategory, summary: string) => boolean;
  deletePreference: (id: string) => void;
  clearAllPreferences: () => void;
  evaluations: RelationshipEvaluation[];
  reviews: ConflictReviewCard[];
  reviewDetails: ConflictReviewDetailDto[];
  pendingShareInviteId: string | null;
  getReviewDetail: (id: string) => ConflictReviewDetailDto | null;
  voteReviewFeedback: (id: string, rating: ReviewFeedbackRating) => void;
  inviteReviewShare: (id: string) => { ok: boolean; message: string };
  acceptReviewShare: (id: string) => { ok: boolean; message: string };
  declineReviewShare: (id: string) => { ok: boolean; message: string };
  revokeReviewShare: (id: string) => { ok: boolean; message: string };
  archiveReviewRecord: (id: string, target: 'capsule' | 'memory') => { ok: boolean; message: string };
  deleteReviewRecord: (id: string) => void;
  generateReview: () => { ok: boolean; message: string };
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

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

export function GuardReviewProvider({ children }: { children: ReactNode }) {
  const { user, tier } = useAuth();
  const { couple, isPaired } = useCouple();
  const { subscribe } = useGlobalRealtime();
  const { messages, viewerId, partnerName } = usePartnerChat();

  const seed = useMemo(() => createInitialGuardReviewSeed(), []);
  const detailSeed = useMemo(() => createInitialConflictReviewDetails(), []);

  // Local optimistic consent state initialized from couple metadata (synced once BE handshake lands).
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

  const [preferences, setPreferences] = useState<PersonalPreference[]>(seed.preferences);
  const [preferenceError, setPreferenceError] = useState<string | null>(null);
  const [evaluations, setEvaluations] = useState<RelationshipEvaluation[]>(seed.evaluations);
  const [reviews, setReviews] = useState<ConflictReviewCard[]>(seed.reviews);
  const [reviewDetails, setReviewDetails] = useState<ConflictReviewDetailDto[]>(detailSeed);
  const [pendingShareInviteId, setPendingShareInviteId] = useState<string | null>(null);

  const [overlayState, dispatchOverlay] = useReducer(
    reduceConflictOverlay,
    undefined,
    createInitialConflictOverlayState,
  );

  const prevPartnerConsentRef = useRef<string | null>(
    couple?.partnerMonitoringConsentAt ?? null,
  );
  // Bumped on every auth identity change so realtime envelopes captured under
  // a previous account are dropped instead of surfacing in the next account.
  const accountGenerationRef = useRef(0);
  const idSeqRef = useRef(0);
  const nextId = (prefix: string) => {
    idSeqRef.current += 1;
    return `${prefix}-${Date.now().toString(36)}-${idSeqRef.current}`;
  };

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
    const freshSeed = createInitialGuardReviewSeed();
    setPreferences(freshSeed.preferences);
    setEvaluations(freshSeed.evaluations);
    setReviews(freshSeed.reviews);
    setReviewDetails(createInitialConflictReviewDetails());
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
      if (guardStatus !== 'active') {
        return;
      }
      if (envelope.type === 'relationship.conflict_prompt') {
        const payload = (envelope.payload ?? {}) as RealtimeConflictPayload;
        if (!payload.evaluationId || !payload.state) return;
        dispatchOverlay({
          type: 'RECEIVE_PROMPT',
          evaluationId: payload.evaluationId,
          state: payload.state,
          isSafetyEvent: payload.isSafetyEvent,
          partnerName,
          summary:
            payload.summary ?? '麦麦感知到刚刚对话有些紧绷，要不要一起换个柔和方式聊聊？',
        });
      } else if (envelope.type === 'bilateral.invite') {
        const payload = (envelope.payload ?? {}) as RealtimeBilateralInvitePayload;
        if (!payload.evaluationId) return;
        dispatchOverlay({
          type: 'PARTNER_INVITED_MEDIATION',
          evaluationId: payload.evaluationId,
          partnerName,
        });
      } else if (envelope.type === 'review.share_invited') {
        const payload = (envelope.payload ?? {}) as { review_id?: string };
        if (payload.review_id) {
          setPendingShareInviteId(payload.review_id);
        }
      } else if (envelope.type === 'review.share_accepted') {
        const payload = (envelope.payload ?? {}) as { review_id?: string };
        if (payload.review_id) {
          setPendingShareInviteId(null);
          setReviewDetails((prev) =>
            prev.map((item) =>
              item.id === payload.review_id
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
      } else if (envelope.type === 'review.visibility_changed') {
        const payload = (envelope.payload ?? {}) as { review_id?: string; visibility?: string };
        if (payload.review_id && payload.visibility === 'private') {
          setReviewDetails((prev) =>
            prev.map((item) =>
              item.id === payload.review_id
                ? {
                    ...item,
                    visibility: 'private',
                    share: { ...item.share, status: 'revoked', canViewDualSeries: false },
                  }
                : item,
            ),
          );
        }
      }
    });
  }, [subscribe, guardStatus, partnerName, user?.id]);

  const toggleMyGuard = useCallback(() => {
    if (!isPaired || tier !== 'paired') {
      return;
    }
    if (myConsentAt) {
      setMyConsentAt(null);
      setGuardNotice(buildNeutralGuardPauseNotice());
      dispatchOverlay({ type: 'GUARD_PAUSED' });
    } else {
      setMyConsentAt(new Date().toISOString());
      setGuardNotice(
        partnerConsentAt
          ? '本机演示：守护开关只保存在这台设备，不会同步给对方，也不会真正生效。'
          : '本机演示：已在本机打开守护开关，不会同步给对方，也不会真正生效。',
      );
    }
  }, [isPaired, tier, myConsentAt, partnerConsentAt]);

  const toggleVocalEmotion = useCallback(() => {
    setVocalEmotionEnabled((prev) => !prev);
  }, []);

  const addPreference = useCallback((category: PreferenceCategory, summary: string) => {
    const result = reducePreferences(preferences, {
      type: 'ADD',
      id: nextId('pref'),
      category,
      summary,
      nowMs: Date.now(),
    });
    setPreferenceError(result.error);
    if (!result.error) {
      setPreferences(result.items);
      return true;
    }
    return false;
  }, [preferences]);

  const updatePreference = useCallback(
    (id: string, category: PreferenceCategory, summary: string) => {
      const result = reducePreferences(preferences, {
        type: 'UPDATE',
        id,
        category,
        summary,
      });
      setPreferenceError(result.error);
      if (!result.error) {
        setPreferences(result.items);
        return true;
      }
      return false;
    },
    [preferences],
  );

  const deletePreference = useCallback((id: string) => {
    setPreferenceError(null);
    setPreferences((prev) => reducePreferences(prev, { type: 'DELETE', id }).items);
  }, []);

  const clearAllPreferences = useCallback(() => {
    setPreferenceError(null);
    setPreferences((prev) => reducePreferences(prev, { type: 'CLEAR_ALL' }).items);
  }, []);

  const generateReview = useCallback(() => {
    if (guardStatus !== 'active') {
      return {
        ok: false,
        message: '需双方同时开启沟通守护后，才能生成新的矛盾复盘。',
      };
    }

    const nowMs = Date.now();
    // Spec §2.3.6 & §3.3.5 / ADR-0005: never backfill pre-consent messages.
    const consentCutoffMs = Math.max(
      Date.parse(myConsentAt ?? '') || 0,
      Date.parse(partnerConsentAt ?? '') || 0,
    );
    const windowStartMs = Math.max(nowMs - SEVEN_DAYS_MS, consentCutoffMs);
    const recent = messages.filter((m) => {
      if (m.recalledAt) return false;
      if (m.messageType !== 'text' && m.messageType !== 'voice') return false;
      const ts = Date.parse(m.createdAt);
      return Number.isFinite(ts) && ts >= windowStartMs;
    });

    const myContributions = recent.filter((m) => m.senderId === viewerId).length;
    const partnerContributions = recent.filter((m) => m.senderId !== viewerId).length;
    let bidirectionalTurns = 0;
    for (let i = 1; i < recent.length; i += 1) {
      if (recent[i].senderId !== recent[i - 1].senderId) {
        bidirectionalTurns += 1;
      }
    }
    const substantiveContributions = recent.filter(
      (m) => (m.content?.trim().length ?? 0) >= 6,
    ).length;

    const gate = evaluateEvidenceGate({
      windowDays: 7,
      bidirectionalTurns,
      myContributions,
      partnerContributions,
      substantiveContributions,
    });

    const reviewId = nextId('rev');
    const createdIso = new Date(nowMs).toISOString();
    const expiresIso = new Date(nowMs + 30 * 24 * 60 * 60 * 1000).toISOString();
    const evidenceCounts = {
      rounds: Math.floor(bidirectionalTurns / 2),
      myCount: myContributions,
      partnerCount: partnerContributions,
      substantial: substantiveContributions,
    };
    if (!gate.sufficient) {
      const gapCard: ConflictReviewCard = {
        id: reviewId,
        evaluationId: evaluations[0]?.id ?? 'eval-latest',
        createdAt: createdIso,
        sufficientEvidence: false,
        evidenceGapReasons: gate.gapReasons,
      };
      const gapDetail: ConflictReviewDetailDto = {
        id: reviewId,
        evaluationId: gapCard.evaluationId,
        createdAt: createdIso,
        expiresAt: expiresIso,
        windowStartAt: new Date(windowStartMs).toISOString(),
        windowEndAt: createdIso,
        durationSec: 0,
        triggerSource: 'manual',
        visibility: 'private',
        share: { status: 'none', role: 'owner', canViewDualSeries: false },
        sufficientEvidence: false,
        evidenceCounts,
        evidenceGapReasons: gate.gapReasons,
        tensionMode: 'band',
        peakBand: null,
        summaryText: '当前授权窗口内的有效互动尚不足以生成曲线与双视角分析。',
        series: null,
        effectiveness: null,
        reviewCard: null,
        myFeedback: null,
        archivedMemoryId: null,
      };
      setReviews((prev) => [gapCard, ...prev]);
      setReviewDetails((prev) => [gapDetail, ...prev]);
      return {
        ok: true,
        message: '当前证据不足以生成可靠双视角结论，已为你诚实列出信息缺口。',
      };
    }

    const card: ConflictReviewCard = {
      id: reviewId,
      evaluationId: evaluations[0]?.id ?? 'eval-latest',
      createdAt: createdIso,
      sufficientEvidence: true,
      evidenceGapReasons: [],
      myPerspective: {
        feeling: '希望彼此放慢一点节奏，先接住真实感受。',
        need: '被听见与被回应的安全感。',
      },
      partnerPerspective: {
        possibleView: '也许正忙于处理眼前的事，或一时不知道怎么用更柔和的语气开口。',
        uncertaintyNote: '仅基于近 7 天已授权对话的温和推测，不作为定论。',
      },
      misunderstandingPoint: '双方都在表达关心，只是切入点和节奏暂时错位。',
      icebreakers: [
        '刚才我只是有点想确认你的想法，没有要责怪你的意思。',
        '如果我们各自先歇十分钟，再慢慢把心里话说明白好吗？',
      ],
    };
    const detailTemplate = createInitialConflictReviewDetails(nowMs)[0];
    const generatedDetail: ConflictReviewDetailDto = {
      ...detailTemplate,
      id: reviewId,
      evaluationId: card.evaluationId,
      createdAt: createdIso,
      expiresAt: expiresIso,
      triggerSource: 'manual',
      visibility: 'private',
      share: { status: 'none', role: 'owner', canViewDualSeries: false },
      evidenceCounts,
      evidenceGapReasons: [],
      myFeedback: null,
      archivedMemoryId: null,
    };
    setReviews((prev) => [card, ...prev]);
    setReviewDetails((prev) => [generatedDetail, ...prev]);
    return {
      ok: true,
      message: '已生成一条基于已授权对话的双视角复盘（仅你本人私密可见）。',
    };
  }, [guardStatus, myConsentAt, partnerConsentAt, messages, viewerId, evaluations]);

  const getReviewDetail = useCallback(
    (id: string) => reviewDetails.find((item) => item.id === id) ?? null,
    [reviewDetails],
  );

  const voteReviewFeedback = useCallback((id: string, rating: ReviewFeedbackRating) => {
    setReviewDetails((prev) =>
      prev.map((item) => (item.id === id ? { ...item, myFeedback: rating } : item)),
    );
  }, []);

  const inviteReviewShare = useCallback((id: string) => {
    setReviewDetails((prev) =>
      prev.map((item) =>
        item.id === id
          ? {
              ...item,
              share: {
                ...item.share,
                status: 'pending',
                role: 'owner',
                canViewDualSeries: false,
              },
            }
          : item,
      ),
    );
    return { ok: true, message: '已向对方发出共同查看邀请，对方同意后将解锁各自视角曲线。' };
  }, []);

  const acceptReviewShare = useCallback((id: string) => {
    setPendingShareInviteId((cur) => (cur === id ? null : cur));
    setReviewDetails((prev) =>
      prev.map((item) =>
        item.id === id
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
    return { ok: true, message: '双方已同意共享，现可切换查看各自视角温差。' };
  }, []);

  const declineReviewShare = useCallback((id: string) => {
    setPendingShareInviteId((cur) => (cur === id ? null : cur));
    setReviewDetails((prev) =>
      prev.map((item) =>
        item.id === id
          ? {
              ...item,
              visibility: 'private',
              share: {
                ...item.share,
                status: 'declined',
                canViewDualSeries: false,
              },
            }
          : item,
      ),
    );
    return { ok: true, message: '已暂不查看本次共享邀请。' };
  }, []);

  const revokeReviewShare = useCallback((id: string) => {
    setReviewDetails((prev) =>
      prev.map((item) =>
        item.id === id
          ? {
              ...item,
              visibility: 'private',
              share: {
                ...item.share,
                status: 'revoked',
                canViewDualSeries: false,
              },
            }
          : item,
      ),
    );
    return { ok: true, message: '已切回仅自己私密可见。' };
  }, []);

  const archiveReviewRecord = useCallback(
    (id: string, target: 'capsule' | 'memory') => {
      const found = reviewDetails.find((item) => item.id === id);
      if (!found) return { ok: false, message: '未找到该条复盘记录。' };
      if (target === 'memory' && found.visibility !== 'shared') {
        return { ok: false, message: '需双方同意共同查看后，才能存入共同记忆。' };
      }
      const archivedId = found.archivedMemoryId ?? `${target}-${Date.now().toString(36)}`;
      setReviewDetails((prev) =>
        prev.map((item) => (item.id === id ? { ...item, archivedMemoryId: archivedId } : item)),
      );
      return {
        ok: true,
        message: target === 'capsule' ? '已整理至情绪胶囊草稿。' : '已留入双方共同记忆。',
      };
    },
    [reviewDetails],
  );

  const deleteReviewRecord = useCallback((id: string) => {
    setReviewDetails((prev) => prev.filter((item) => item.id !== id));
    setReviews((prev) => prev.filter((item) => item.id !== id));
  }, []);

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
