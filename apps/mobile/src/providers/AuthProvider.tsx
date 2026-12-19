import {
  createContext,
  useCallback,
  useContext,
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

  const guestSandboxRef = useRef<GuestSandboxStore | null>(null);
  if (!guestSandboxRef.current) {
    guestSandboxRef.current = createGuestSandboxStore();
  }
  const guestSandbox = guestSandboxRef.current;

  const tokenStorageRef = useRef(createSecureTokenStorage());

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
      // Guest sandbox data is strictly ephemeral and never migrates on login.
      guestSandbox.reset();
      await tokenStorageRef.current.setTokens(tokens).catch(() => {});
      setUser(nextUser);
      setCouple(nextCouple);
      setGatePrompt(null);
    },
    [guestSandbox],
  );

  const signOut = useCallback(async () => {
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
      guestSandbox,
      gatePrompt,
      requestAccess,
      dismissGate,
      signIn,
      signOut,
      updateProfile,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
