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
import {
  deriveAccessTier,
  evaluateAccess,
  type AccessDecision,
  type AccessTier,
  type ProtectedAction,
} from '../auth/permissions';
import { getConfiguredAuthClient } from '../auth/authClient';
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
  guestSandbox: GuestSandboxStore;
  gatePrompt: GatePrompt | null;
  requestAccess: (action: ProtectedAction, nextPath?: string | null) => AccessDecision;
  dismissGate: () => void;
  signIn: (user: UserProfile, tokens: AuthTokens, couple?: CoupleInfo | null) => Promise<void>;
  signOut: () => Promise<void>;
  setCouple: (couple: CoupleInfo | null) => void;
  updateProfile: (patch: Partial<Pick<UserProfile, 'nickname' | 'avatarUrl'>>) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export interface AuthProviderProps {
  children: ReactNode;
}

export function AuthProvider({ children }: AuthProviderProps) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [couple, setCouple] = useState<CoupleInfo | null>(null);
  const [gatePrompt, setGatePrompt] = useState<GatePrompt | null>(null);
  const [restoring, setRestoring] = useState(true);
  // Bumped by signIn/signOut so a slow cold-start restore can never
  // overwrite a newer explicit auth action (account switch safety).
  const authGenerationRef = useRef(0);

  const guestSandboxRef = useRef<GuestSandboxStore | null>(null);
  if (!guestSandboxRef.current) {
    guestSandboxRef.current = createGuestSandboxStore();
  }
  const guestSandbox = guestSandboxRef.current;

  const tokenStorageRef = useRef(createSecureTokenStorage());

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
        }
        // guest / expired / unreachable: stay at guest tier. Expired
        // already cleared tokens; unreachable keeps them for next launch.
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
      await tokenStorageRef.current.setTokens(tokens).catch(() => {});
      setUser(nextUser);
      setCouple(nextCouple);
      setGatePrompt(null);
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
    const tokens = await tokenStorageRef.current.getTokens().catch(() => null);
    if (client && tokens?.refreshToken) {
      await client.logout(tokens.refreshToken).catch(() => {});
    }
    await tokenStorageRef.current.clearTokens().catch(() => {});
    setUser(null);
    setCouple(null);
    setGatePrompt(null);
    setRestoring(false);
  }, [guestSandbox]);

  const updateProfile = useCallback(
    (patch: Partial<Pick<UserProfile, 'nickname' | 'avatarUrl'>>) => {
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
      guestSandbox,
      gatePrompt,
      requestAccess,
      dismissGate,
      signIn,
      signOut,
      setCouple,
      updateProfile,
    }),
    [
      user,
      couple,
      tier,
      restoring,
      guestSandbox,
      gatePrompt,
      requestAccess,
      dismissGate,
      signIn,
      signOut,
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
