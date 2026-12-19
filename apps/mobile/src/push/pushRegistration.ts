import { Platform } from 'react-native';

import type { ApiClient } from '../transport/apiClient';
import { getJPushRegistrationId, requestNotificationPermission } from './jpushBridge';
import { registerPushDevice, unregisterPushDevice } from './pushClient';

export type PushRegistrationResult =
  | { status: 'registered'; registrationId: string }
  | { status: 'permission-denied' }
  | { status: 'unavailable' }
  | { status: 'failed' };

export interface PushRegistrationDeps {
  platform?: string;
  requestPermission?: () => Promise<boolean>;
  getRegistrationId?: () => Promise<string | null>;
}

/**
 * After login: ask notification permission, read the JPush
 * registration_id from the native module, report it to the backend.
 * Best-effort by design: push must never block entering the app.
 */
export async function ensurePushRegistration(
  apiClient: ApiClient,
  deps: PushRegistrationDeps = {},
): Promise<PushRegistrationResult> {
  const platform = deps.platform ?? Platform.OS;
  if (platform !== 'android') return { status: 'unavailable' };
  const requestPermission = deps.requestPermission ?? requestNotificationPermission;
  const getRegistrationId = deps.getRegistrationId ?? getJPushRegistrationId;
  try {
    if (!(await requestPermission())) return { status: 'permission-denied' };
    const registrationId = await getRegistrationId();
    if (!registrationId) return { status: 'unavailable' };
    await registerPushDevice(apiClient, registrationId);
    return { status: 'registered', registrationId };
  } catch {
    return { status: 'failed' };
  }
}

/** On logout: detach this phone from the account before tokens are cleared. */
export async function removePushRegistration(
  apiClient: ApiClient,
  deps: Pick<PushRegistrationDeps, 'getRegistrationId'> = {},
): Promise<void> {
  const getRegistrationId = deps.getRegistrationId ?? getJPushRegistrationId;
  try {
    const registrationId = await getRegistrationId();
    if (registrationId) {
      await unregisterPushDevice(apiClient, registrationId);
    }
  } catch {
    // Best-effort: backend ownership transfer on next login is the backstop.
  }
}
