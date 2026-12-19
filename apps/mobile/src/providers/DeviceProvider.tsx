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
import { getConfiguredAuthClient, type AuthClient } from '../auth/authClient';
import type { DollDeviceResponse } from '../contracts/api';
import {
  PAUSE_ACK_TIMEOUT_MS,
  canUsePause,
  cancelPending,
  failPending,
  initialPauseControl,
  pollPause,
  pressPause as pressPauseState,
  receiveDeviceState,
  reduceDeviceAlerts,
  toDeviceAlert,
  type DeviceAlert,
  type DeviceConnectionStatus,
  type DeviceNodeStatus,
  type DeviceStatePayload,
  type DeviceTentativeAlertPayload,
  type PauseControlState,
} from '../state/device';
import { snakeToCamelKeys } from '../transport/contract';
import type { DeviceBackend } from '../transport/deviceBackend';
import { createGuestDeviceBackend } from '../transport/guestDeviceApi';
import { createUserLiveRealtimeClient } from '../transport/wsRealtimeClient';
import { useAuth } from './AuthProvider';

export interface DeviceBindingSummary {
  deviceId: string;
  slot: 'A' | 'B';
}

/** Which session currently backs the conflict-voice device channel. */
export type DeviceSessionMode = 'account' | 'guest' | 'none';

export interface DeviceContextValue {
  /** Pause control for breathing guidance (follows device.state echo). */
  pause: PauseControlState;
  canPause: boolean;
  pauseDisabledReason: string | null;
  /** Owner-only tentative alerts from the acoustic detector. */
  alerts: DeviceAlert[];
  deviceStatus: DeviceNodeStatus;
  connectionStatus: DeviceConnectionStatus;
  binding: DeviceBindingSummary | null;
  /** 'account' = signed-in owner, 'guest' = no-login test-phase debug. */
  sessionMode: DeviceSessionMode;
  /** Last snapshot/realtime error, surfaced honestly in the panel. */
  deviceError: string | null;
  pressPause: () => Promise<void>;
  dismissAlert: (id: string) => Promise<void>;
  setRecording: (active: boolean) => Promise<boolean>;
  refreshDevice: () => Promise<void>;
}

function accountBackend(client: AuthClient, userId: string): DeviceBackend {
  return {
    mode: 'account',
    channelId: userId,
    loadDevice: async () =>
      snakeToCamelKeys<DollDeviceResponse>(
        await client.apiClient.request({ method: 'GET', path: '/api/v1/doll/device' }),
      ),
    loadAlerts: async () => {
      const raw = await client.apiClient.request({
        method: 'GET',
        path: '/api/v1/doll/conflict-alerts',
      });
      return Array.isArray(raw) ? raw : [];
    },
    setBreathing: (active) =>
      client.apiClient.request({
        method: 'POST',
        path: '/api/v1/doll/breathing',
        body: { active },
      }),
    setRecording: (active) =>
      client.apiClient.request({
        method: 'POST',
        path: '/api/v1/doll/recording',
        body: { active },
      }),
    dismissAlert: (id) =>
      client.apiClient.request({
        method: 'POST',
        path: `/api/v1/doll/conflict-alerts/${encodeURIComponent(id)}/dismiss`,
        body: {},
      }),
    createRealtime: ({ onResync }) =>
      createUserLiveRealtimeClient(userId, { onResync }),
  };
}

const DeviceContext = createContext<DeviceContextValue | null>(null);

export function DeviceProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const userId = user?.id ?? null;

  const [pause, setPause] = useState<PauseControlState>(initialPauseControl);
  const [alerts, dispatchAlerts] = useReducer(reduceDeviceAlerts, []);
  const [deviceStatus, setDeviceStatus] = useState<DeviceNodeStatus>('offline');
  const [connectionStatus, setConnectionStatus] =
    useState<DeviceConnectionStatus>('disconnected');
  const [binding, setBinding] = useState<DeviceBindingSummary | null>(null);
  const [sessionMode, setSessionMode] = useState<DeviceSessionMode>('none');
  const [deviceError, setDeviceError] = useState<string | null>(null);

  // Bumped on every auth identity change so realtime envelopes captured under
  // a previous account are dropped instead of surfacing in the next account.
  const accountGenerationRef = useRef(0);
  const activeSessionRef = useRef<DeviceBackend | null>(null);

  const refreshDevice = useCallback(async () => {
    const session = activeSessionRef.current;
    if (!session) return;
    const generation = accountGenerationRef.current;
    setDeviceError(null);
    try {
      const data = await session.loadDevice();
      if (generation !== accountGenerationRef.current) return;
      const next = data.binding;
      if (!next || (next.slot !== 'A' && next.slot !== 'B')) {
        setBinding(null);
        setDeviceStatus('offline');
        return;
      }
      setBinding({ deviceId: next.deviceId, slot: next.slot });
      const online = next.online === true || next.online === 1;
      setDeviceStatus(online ? 'online' : 'offline');
      setPause((prev) => receiveDeviceState(prev, next.breathing === true || next.breathing === 1));

      // Hydrate undismissed alerts (covers app restart / WS resync gaps;
      // realtime still delivers new ones while the socket is open).
      try {
        const raw = await session.loadAlerts();
        if (generation !== accountGenerationRef.current) return;
        // Oldest first so the reducer prepend leaves newest at alerts[0].
        for (const item of [...raw].reverse()) {
          const alert = toDeviceAlert((item ?? {}) as DeviceTentativeAlertPayload);
          if (alert) {
            dispatchAlerts({ type: 'RECEIVE', alert });
          }
        }
      } catch {
        // Alerts fetch is best-effort; realtime push still works.
      }
    } catch (err) {
      if (generation !== accountGenerationRef.current) return;
      setDeviceError(err instanceof Error ? err.message : '设备状态读取失败');
    }
  }, []);

  const refreshDeviceRef = useRef(refreshDevice);
  refreshDeviceRef.current = refreshDevice;

  useEffect(() => {
    accountGenerationRef.current += 1;
    const generation = accountGenerationRef.current;
    activeSessionRef.current = null;
    setPause(initialPauseControl());
    dispatchAlerts({ type: 'RESET' });
    setDeviceStatus('offline');
    setConnectionStatus('disconnected');
    setBinding(null);
    setSessionMode('none');
    setDeviceError(null);

    let cancelled = false;
    let realtime: ReturnType<typeof createUserLiveRealtimeClient> | null = null;
    let unsubscribeEvents: (() => void) | null = null;
    let unsubscribeStatus: (() => void) | null = null;

    const initialBackend = userId
      ? (() => {
          const client = getConfiguredAuthClient();
          return client ? accountBackend(client, userId) : null;
        })()
      : createGuestDeviceBackend();
    if (!initialBackend) {
      return;
    }

    const startSession = (backend: DeviceBackend) => {
      if (cancelled || generation !== accountGenerationRef.current) return;
      activeSessionRef.current = backend;
      setSessionMode(backend.mode);

      // For signed-in owners this is the private channel; for guests it is
      // the DOLL_GUEST_DEBUG mirror. Neither is ever a couple channel.
      const client = backend.createRealtime({
        onResync: () => {
          if (generation === accountGenerationRef.current) {
            void refreshDeviceRef.current();
          }
        },
      });
      realtime = client;

      unsubscribeStatus = client.subscribeStatus((nextStatus) => {
        if (generation !== accountGenerationRef.current) return;
        setConnectionStatus(nextStatus);
      });

      unsubscribeEvents = client.subscribe((envelope) => {
        if (generation !== accountGenerationRef.current) return;
        if (envelope.type === 'device.state') {
          const payload = (envelope.payload ?? {}) as DeviceStatePayload;
          if (payload.status !== 'online' && payload.status !== 'offline') return;
          setDeviceStatus(payload.status);
          if (typeof payload.breathing === 'boolean') {
            setPause((prev) => receiveDeviceState(prev, payload.breathing as boolean));
          }
          return;
        }
        if (envelope.type === 'device.tentative_alert') {
          const alert = toDeviceAlert((envelope.payload ?? {}) as DeviceTentativeAlertPayload);
          if (alert) {
            dispatchAlerts({ type: 'RECEIVE', alert });
          }
        }
      });

      client.connect(backend.channelId, null);
      void refreshDeviceRef.current();
    };

    startSession(initialBackend);

    return () => {
      cancelled = true;
      unsubscribeEvents?.();
      unsubscribeStatus?.();
      realtime?.disconnect();
      if (generation === accountGenerationRef.current) {
        activeSessionRef.current = null;
      }
    };
  }, [userId]);

  // A pending press waits at most PAUSE_ACK_TIMEOUT_MS for the device echo.
  useEffect(() => {
    if (!pause.pending) return;
    const elapsed = Date.now() - pause.pendingSinceMs;
    const delay = Math.max(0, PAUSE_ACK_TIMEOUT_MS - elapsed);
    const timer = setTimeout(() => {
      setPause((prev) => pollPause(prev, Date.now()).state);
    }, delay);
    return () => clearTimeout(timer);
  }, [pause.pending, pause.pendingSinceMs]);

  // On realtime disconnect a pending press is abandoned without retry/queue.
  useEffect(() => {
    if (connectionStatus !== 'connected') {
      setPause((prev) => cancelPending(prev));
    }
  }, [connectionStatus]);

  const pressPause = useCallback(async () => {
    const availability = canUsePause(connectionStatus, deviceStatus);
    const result = pressPauseState(pause, Date.now(), { enabled: availability.enabled });
    if (result.publish === null) return;
    setPause(result.state);
    const backend = activeSessionRef.current;
    if (!backend) {
      setPause((prev) => failPending(prev));
      return;
    }
    try {
      await backend.setBreathing(result.publish);
    } catch {
      setPause((prev) => failPending(prev));
    }
  }, [pause, connectionStatus, deviceStatus]);

  const dismissAlert = useCallback(async (id: string) => {
    dispatchAlerts({ type: 'DISMISS', id });
    const backend = activeSessionRef.current;
    if (!backend) return;
    try {
      await backend.dismissAlert(id);
    } catch {
      // Local dismissal already hid the banner; the row stays until next fetch.
    }
  }, []);

  const setRecording = useCallback(async (active: boolean): Promise<boolean> => {
    const backend = activeSessionRef.current;
    if (!backend) return false;
    try {
      await backend.setRecording(active);
      return true;
    } catch {
      // Recording suppression is best effort; the device keeps detecting.
      return false;
    }
  }, []);

  const availability = useMemo(
    () => canUsePause(connectionStatus, deviceStatus),
    [connectionStatus, deviceStatus],
  );

  const value = useMemo<DeviceContextValue>(
    () => ({
      pause,
      canPause: availability.enabled,
      pauseDisabledReason: availability.reason,
      alerts,
      deviceStatus,
      connectionStatus,
      binding,
      sessionMode,
      deviceError,
      pressPause,
      dismissAlert,
      setRecording,
      refreshDevice,
    }),
    [
      pause,
      availability.enabled,
      availability.reason,
      alerts,
      deviceStatus,
      connectionStatus,
      binding,
      sessionMode,
      deviceError,
      pressPause,
      dismissAlert,
      setRecording,
      refreshDevice,
    ],
  );

  return <DeviceContext.Provider value={value}>{children}</DeviceContext.Provider>;
}

export function useDevice(): DeviceContextValue {
  const ctx = useContext(DeviceContext);
  if (!ctx) {
    throw new Error('useDevice must be used inside DeviceProvider');
  }
  return ctx;
}
