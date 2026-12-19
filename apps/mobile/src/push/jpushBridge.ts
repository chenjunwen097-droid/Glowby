import { NativeEventEmitter, NativeModules, PermissionsAndroid, Platform } from 'react-native';

/**
 * Thin bridge to the native JPush module (TimeMateJPush), injected at
 * prebuild time by plugins/withJPush.js. The module only exists in a
 * native build; in Expo Go / Web / guest mode every call degrades to
 * "unavailable" instead of throwing.
 */

interface TimeMateJPushNative {
  getRegistrationId: () => Promise<string | null>;
  addListener?: (eventName: string) => void;
  removeListeners?: (count: number) => void;
}

export const PUSH_OPENED_EVENT = 'TimeMatePushOpened';

function nativeModule(): TimeMateJPushNative | null {
  if (Platform.OS !== 'android') return null;
  const mod = (NativeModules as Record<string, unknown>).TimeMateJPush;
  if (!mod || typeof mod !== 'object') return null;
  const candidate = mod as Partial<TimeMateJPushNative>;
  return typeof candidate.getRegistrationId === 'function'
    ? (candidate as TimeMateJPushNative)
    : null;
}

export function isJPushNativeAvailable(): boolean {
  return nativeModule() !== null;
}

export async function getJPushRegistrationId(): Promise<string | null> {
  const mod = nativeModule();
  if (!mod) return null;
  try {
    const id = await mod.getRegistrationId();
    return id && id.trim() ? id.trim() : null;
  } catch {
    return null;
  }
}

/** Android 13+ runtime notification permission; older versions grant implicitly. */
export async function requestNotificationPermission(): Promise<boolean> {
  if (Platform.OS !== 'android') return false;
  if (typeof Platform.Version === 'number' && Platform.Version < 33) return true;
  try {
    const result = await PermissionsAndroid.request(
      PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS,
    );
    return result === PermissionsAndroid.RESULTS.GRANTED;
  } catch {
    return false;
  }
}

export function addPushOpenedListener(
  handler: (extras: unknown) => void,
): (() => void) | null {
  const mod = nativeModule();
  if (!mod) return null;
  try {
    const emitter = new NativeEventEmitter(mod as never);
    const subscription = emitter.addListener(PUSH_OPENED_EVENT, (event: unknown) => {
      const extras =
        event && typeof event === 'object' && 'extras' in event
          ? (event as { extras: unknown }).extras
          : event;
      handler(extras);
    });
    return () => subscription.remove();
  } catch {
    return null;
  }
}
