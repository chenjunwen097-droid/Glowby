import type { DollDeviceResponse } from '../contracts/api';
import type { RealtimeClient } from './realtimeClient';

/**
 * Shared shape for the two device backends: the signed-in owner channel and
 * the test-phase unauthenticated guest debug channel. DeviceProvider only
 * talks through this interface.
 */
export interface DeviceBackend {
  mode: 'account' | 'guest';
  /** Channel id echoed on realtime envelopes. */
  channelId: string;
  loadDevice: () => Promise<DollDeviceResponse>;
  loadAlerts: () => Promise<unknown[]>;
  setBreathing: (active: boolean) => Promise<unknown>;
  setRecording: (active: boolean) => Promise<unknown>;
  dismissAlert: (id: string) => Promise<unknown>;
  createRealtime: (options: { onResync: () => void }) => RealtimeClient;
}
