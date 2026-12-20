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
import { AppState } from 'react-native';
import { removePushRegistration } from '../push/pushRegistration';
import {
  deriveAccessTier,
  evaluateAccess,
  type AccessDecision,
  type AccessTier,
  type ProtectedAction,
} from '../auth/permissions';
import {
  getConfiguredAuthClient,
  registerAuthExpiredHandler,
  relationshipToCoupleInfo,
} from '../auth/authClient';
import { ApiError } from '../transport/apiClient';
import { restoreSession } from '../auth/sessionRestore';
import type { AuthTokens, CoupleInfo, UserProfile } from '../contracts/api';
import { createGuestSandboxStore, type GuestSandboxStore } from '../state/guestSandbox';
import { createSecureTokenStorage } from '../transport/secureTokenStorage';

export interface GatePrompt {
  action: ProtectedAction;
  outcome: 'redirect_login' | 'redirect_pair';
  route: string;
  title: string;
  message: string;
}

export interface AuthContextValue {
  user: UserProfile | null;
  couple: CoupleInfo | null;
  tier: AccessTier;
  /** True until cold-start session restore settles; tier is not final yet. */
  restoring: boolean;
  /** True when stored tokens exist but the backend was unreachable during restore. */
  sessionUnreachable: boolean;
  guestSandbox: GuestSandboxStore;
  gatePrompt: GatePrompt | null;
  requestAccess: (action: ProtectedAction, nextPath?: string | null) => AccessDecision;
  dismissGate: () => void;
  signIn: (user: UserProfile, tokens: AuthTokens, couple?: CoupleInfo | null) => Promise<void>;
  signOut: () => Promise<void>;
  refreshRelationship: () => Promise<CoupleInfo | null>;
  setCouple: (couple: CoupleInfo | null) => void;
  updateProfile: (
    patch: Partial<Pick<UserProfile, 'nickname' | 'avatarUrl' | 'avatarKey' | 'gender'>>,
  ) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export interface AuthProviderProps {
  children: ReactNode;
}

export function AuthProvider({ children }: AuthProviderProps) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [couple, setCouple] = useState<CoupleInfo | null>(null);
  const coupleRef = useRef<CoupleInfo | null>(null);
  coupleRef.current = couple;
  const [gatePrompt, setGatePrompt] = useState<GatePrompt | null>(null);
  const [restoring, setRestoring] = useState(true);
  const [sessionUnreachable, setSessionUnreachable] = useState(false);
  // Bumped by signIn/signOut so a slow cold-start restore can never
  // overwrite a newer explicit auth action (account switch safety).
  const authGenerationRef = useRef(0);

  const guestSandboxRef = useRef<GuestSandboxStore | null>(null);
  if (!guestSandboxRef.current) {
    guestSandboxRef.current = createGuestSandboxStore();
  }
  const guestSandbox = guestSandboxRef.current;

  const tokenStorageRef = useRef(createSecureTokenStorage());

  // Session revoked/expired mid-use (refresh 401): drop the in-memory login
  // state immediately instead of showing a fake logged-in UI (AUDIT-08 F-1).
  useEffect(
    () =>
      registerAuthExpiredHandler(() => {
        authGenerationRef.current += 1;
        guestSandbox.reset();
        setUser(null);
        setCouple(null);
        coupleRef.current = null;
        setGatePrompt(null);
        setSessionUnreachable(false);
      }),
    [guestSandbox],
  );

  // Cold-start restore (BUG-014): stored tokens + GET /me decide the
  // initial tier. Children stay gated while restoring so a logged-in
  // user never flashes the guest UI; a safety timeout releases the gate
  // on a hung network while the restore itself may still land later.
  useEffect(() => {
    const generation = authGenerationRef.current;
    let cancelled = false;
    const gateTimer = setTimeout(() => {
      if (!cancelled) {
        setRestoring(false);
      }
    }, 6000);
    restoreSession({
      tokenStorage: tokenStorageRef.current,
      client: getConfiguredAuthClient(),
    })
      .then((outcome) => {
        if (cancelled || authGenerationRef.current !== generation) {
          return;
        }
        if (outcome.status === 'restored') {
          guestSandbox.reset();
          setUser(outcome.user);
          setCouple(outcome.couple);
          setGatePrompt(null);
          setSessionUnreachable(false);
        } else if (outcome.status === 'unreachable') {
          setSessionUnreachable(true);
        } else {
          setSessionUnreachable(false);
        }
        // guest / expired / unreachable: stay at guest tier. Expired
        // already cleared tokens; unreachable keeps them for next launch/retry.
      })
      .catch(() => {})
      .finally(() => {
        clearTimeout(gateTimer);
        if (!cancelled) {
          setRestoring(false);
        }
      });
    return () => {
      cancelled = true;
      clearTimeout(gateTimer);
    };
    // Runs once on mount; guestSandbox is a stable ref-backed store.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Retry cold-start restore when the app returns to foreground after an unreachable boot.
  useEffect(() => {
    if (!sessionUnreachable || user !== null) {
      return;
    }
    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState !== 'active') return;
      const generation = authGenerationRef.current;
      void restoreSession({
        tokenStorage: tokenStorageRef.current,
        client: getConfiguredAuthClient(),
      })
        .then((outcome) => {
          if (authGenerationRef.current !== generation) return;
          if (outcome.status === 'restored') {
            guestSandbox.reset();
            setUser(outcome.user);
            setCouple(outcome.couple);
            setGatePrompt(null);
            setSessionUnreachable(false);
          } else if (outcome.status !== 'unreachable') {
            setSessionUnreachable(false);
          }
        })
        .catch(() => {});
    });
    return () => sub.remove();
  }, [sessionUnreachable, user, guestSandbox]);

  // Hydrate the short-lived presigned avatar URL whenever a signed-in user has
  // an avatarKey without a resolved avatarUrl (e.g. cold start / sign-in).
  const userId = user?.id ?? null;
  const userAvatarKey = user?.avatarKey ?? null;
  const userAvatarUrl = user?.avatarUrl ?? null;
  useEffect(() => {
    if (!userId || !userAvatarKey || userAvatarUrl) return;
    const client = getConfiguredAuthClient();
    if (!client) return;
    let cancelled = false;
    client
      .fetchAvatarUrl()
      .then((url) => {
        if (cancelled || !url) return;
        setUser((prev) =>
          prev && prev.id === userId && prev.avatarKey === userAvatarKey
            ? { ...prev, avatarUrl: url }
            : prev,
        );
      })
      .catch(() => {
        // Keep letter fallback on transient presign failure.
      });
    return () => {
      cancelled = true;
    };
  }, [userId, userAvatarKey, userAvatarUrl]);

  const tier = deriveAccessTier({
    isAuthenticated: user !== null,
    isPaired: couple !== null,
  });

  const requestAccess = useCallback(
    (action: ProtectedAction, nextPath?: string | null): AccessDecision => {
      const decision = evaluateAccess(tier, action, nextPath);
      if (
        (decision.outcome === 'redirect_login' || decision.outcome === 'redirect_pair') &&
        decision.route &&
        decision.title &&
        decision.message
      ) {
        setGatePrompt({
          action: decision.action,
          outcome: decision.outcome,
          route: decision.route,
          title: decision.title,
          message: decision.message,
        });
      }
      return decision;
    },
    [tier],
  );

  const dismissGate = useCallback(() => {
    setGatePrompt(null);
  }, []);

  const signIn = useCallback(
    async (nextUser: UserProfile, tokens: AuthTokens, nextCouple: CoupleInfo | null = null) => {
      authGenerationRef.current += 1;
      // Guest sandbox data is strictly ephemeral and never migrates on login.
      guestSandbox.reset();
      await tokenStorageRef.current.setTokens(tokens);
      setUser(nextUser);
      setCouple(nextCouple);
      setGatePrompt(null);
      setSessionUnreachable(false);
      setRestoring(false);
    },
    [guestSandbox],
  );

  const signOut = useCallback(async () => {
    authGenerationRef.current += 1;
    guestSandbox.reset();
    // Best-effort server-side refresh-family revocation; local sign-out
    // proceeds even when the backend is unreachable.
    const client = getConfiguredAuthClient();
    if (client) {
      // Detach push registration while the access token is still valid.
      await removePushRegistration(client.apiClient).catch(() => {});
    }
    const tokens = await tokenStorageRef.current.getTokens().catch(() => null);
    if (client && tokens?.refreshToken) {
      await client.logout(tokens.refreshToken).catch(() => {});
    }
    await tokenStorageRef.current.clearTokens().catch(() => {});
    setUser(null);
    setCouple(null);
    setGatePrompt(null);
    setSessionUnreachable(false);
    setRestoring(false);
  }, [guestSandbox]);

  const refreshRelationship = useCallback(async (): Promise<CoupleInfo | null> => {
    const client = getConfiguredAuthClient();
    if (!client) return null;
    const generation = authGenerationRef.current;
    try {
      const me = await client.me();
      if (authGenerationRef.current !== generation) return null;
      const nextCouple = me.relationship
        ? relationshipToCoupleInfo(me.relationship, coupleRef.current)
        : null;
      setUser((prev) => {
        const preservedAvatarUrl =
          prev &&
          prev.id === me.user.id &&
          prev.avatarKey === me.user.avatarKey &&
          prev.avatarUrl
            ? prev.avatarUrl
            : me.user.avatarUrl;
        return { ...me.user, avatarUrl: preservedAvatarUrl };
      });
      setSessionUnreachable(false);
      setCouple(nextCouple);
      coupleRef.current = nextCouple;
      return nextCouple;
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        // Session is gone server-side; do not keep a fake login state.
        setUser(null);
        setCouple(null);
        coupleRef.current = null;
        return null;
      }
      // Transient network errors never clear an active session.
      return null;
    }
  }, []);

  const updateProfile = useCallback(
    (patch: Partial<Pick<UserProfile, 'nickname' | 'avatarUrl' | 'avatarKey' | 'gender'>>) => {
      setUser((prev) => (prev ? { ...prev, ...patch } : null));
    },
    [],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      couple,
      tier,
      restoring,
      sessionUnreachable,
      guestSandbox,
      gatePrompt,
      requestAccess,
      dismissGate,
      signIn,
      signOut,
      refreshRelationship,
      setCouple,
      updateProfile,
    }),
    [
      user,
      couple,
      tier,
      restoring,
      sessionUnreachable,
      guestSandbox,
      gatePrompt,
      requestAccess,
      dismissGate,
      signIn,
      signOut,
      refreshRelationship,
      updateProfile,
    ],
  );

  return (
    <AuthContext.Provider value={value}>{restoring ? null : children}</AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
