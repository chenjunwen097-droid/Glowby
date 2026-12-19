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
import {
  createMockRealtimeClient,
  createWebSocketRealtimeClient,
  httpBaseUrlToWsLiveUrl,
  type RealtimeClient,
  type RealtimeListener,
  type RealtimeStatus,
} from '../transport/realtimeClient';
import { createSecureTokenStorage } from '../transport/secureTokenStorage';
import { useCouple } from './CoupleProvider';

export interface GlobalRealtimeContextValue {
  client: RealtimeClient;
  status: RealtimeStatus;
  lastSeq: number | null;
  subscribe: (listener: RealtimeListener) => () => void;
}

const GlobalRealtimeContext = createContext<GlobalRealtimeContextValue | null>(null);

export interface GlobalRealtimeProviderProps {
  client?: RealtimeClient;
  children: ReactNode;
}

function createDefaultRealtimeClient(): RealtimeClient {
  const baseUrl = process.env.EXPO_PUBLIC_API_BASE_URL?.trim();
  if (!baseUrl) {
    return createMockRealtimeClient();
  }
  const tokenStorage = createSecureTokenStorage();
  return createWebSocketRealtimeClient({
    baseWsUrl: httpBaseUrlToWsLiveUrl(baseUrl, '/api/v1/messages/live'),
    getAccessToken: async () => (await tokenStorage.getTokens())?.accessToken ?? null,
  });
}

export function GlobalRealtimeProvider({
  client: providedClient,
  children,
}: GlobalRealtimeProviderProps) {
  const { couple, isPaired } = useCouple();
  const fallbackClientRef = useRef<RealtimeClient | null>(null);
  if (!fallbackClientRef.current) {
    fallbackClientRef.current = createDefaultRealtimeClient();
  }
  const client = providedClient ?? fallbackClientRef.current;

  const [status, setStatus] = useState<RealtimeStatus>(() => client.getStatus());
  const [lastSeq, setLastSeq] = useState<number | null>(() => client.getLastSeq());

  useEffect(() => {
    return client.subscribeStatus((nextStatus, nextSeq) => {
      setStatus(nextStatus);
      setLastSeq(nextSeq);
    });
  }, [client]);

  useEffect(() => {
    if (!isPaired || !couple) {
      client.disconnect();
      return;
    }
    client.connect(couple.id, client.getLastSeq());
    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active' && client.getStatus() === 'disconnected') {
        client.connect(couple.id, client.getLastSeq());
      }
    });
    return () => {
      sub.remove();
      client.disconnect();
    };
  }, [client, isPaired, couple]);

  const subscribe = useCallback(
    (listener: RealtimeListener) => client.subscribe(listener),
    [client],
  );

  const value = useMemo<GlobalRealtimeContextValue>(
    () => ({
      client,
      status,
      lastSeq,
      subscribe,
    }),
    [client, status, lastSeq, subscribe],
  );

  return (
    <GlobalRealtimeContext.Provider value={value}>
      {children}
    </GlobalRealtimeContext.Provider>
  );
}

export function useGlobalRealtime(): GlobalRealtimeContextValue {
  const ctx = useContext(GlobalRealtimeContext);
  if (!ctx) {
    throw new Error('useGlobalRealtime must be used inside GlobalRealtimeProvider');
  }
  return ctx;
}
