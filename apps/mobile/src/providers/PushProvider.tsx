import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useRouter } from 'expo-router';

import { getConfiguredAuthClient } from '../auth/authClient';
import { addPushOpenedListener } from '../push/jpushBridge';
import { parsePushRoute } from '../push/pushClient';
import { ensurePushRegistration, removePushRegistration } from '../push/pushRegistration';
import { useAuth } from './AuthProvider';

export interface PushContextValue {
  registrationId: string | null;
  setRegistrationId: (id: string | null) => void;
}

const PushContext = createContext<PushContextValue | null>(null);

export interface PushProviderProps {
  children: ReactNode;
}

export function PushProvider({ children }: PushProviderProps) {
  const [registrationId, setRegistrationId] = useState<string | null>(null);
  const { user } = useAuth();
  const router = useRouter();
  const registeredForRef = useRef<string | null>(null);

  // Login (or cold-start restore) -> report this phone's JPush
  // registration_id; logout -> best-effort detach (backend ownership
  // transfer on the next login is the backstop).
  useEffect(() => {
    const apiClient = getConfiguredAuthClient()?.apiClient;
    if (!apiClient) return;
    if (user && registeredForRef.current !== user.id) {
      registeredForRef.current = user.id;
      void ensurePushRegistration(apiClient).then((result) => {
        if (result.status === 'registered') setRegistrationId(result.registrationId);
      });
    } else if (!user && registeredForRef.current) {
      registeredForRef.current = null;
      setRegistrationId(null);
      void removePushRegistration(apiClient);
    }
  }, [user]);

  // Notification tap -> whitelisted in-app route only.
  useEffect(() => {
    const unsubscribe = addPushOpenedListener((extras) => {
      const route = parsePushRoute(extras);
      if (route) router.push(route as never);
    });
    return () => unsubscribe?.();
  }, [router]);

  const value = useMemo(() => ({ registrationId, setRegistrationId }), [registrationId]);
  return <PushContext.Provider value={value}>{children}</PushContext.Provider>;
}

export function usePush(): PushContextValue {
  const ctx = useContext(PushContext);
  if (!ctx) {
    throw new Error('usePush must be used inside PushProvider');
  }
  return ctx;
}
