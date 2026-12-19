import * as SecureStore from 'expo-secure-store';
import { parsePersistedKeyboardHeight, shouldPersistKeyboardHeight } from './composerSeam';

export const KEYBOARD_HEIGHT_STORAGE_KEY = 'composer.keyboardHeight';

/** Minimal store surface so tests can inject a fake; defaults to SecureStore. */
export interface KeyboardHeightStore {
  getItemAsync(key: string): Promise<string | null>;
  setItemAsync(key: string, value: string): Promise<void>;
}

const secureStore: KeyboardHeightStore = {
  getItemAsync: (key) => SecureStore.getItemAsync(key),
  setItemAsync: (key, value) => SecureStore.setItemAsync(key, value),
};

/** Loads the persisted keyboard height; failures/corruption load as null. */
export async function loadKeyboardHeight(
  store: KeyboardHeightStore = secureStore,
): Promise<number | null> {
  try {
    return parsePersistedKeyboardHeight(await store.getItemAsync(KEYBOARD_HEIGHT_STORAGE_KEY));
  } catch {
    return null;
  }
}

/**
 * Persists a fully-open keyboard height when the seam gate allows it.
 * Returns the stored value, or null when nothing was written.
 */
export async function persistKeyboardHeight(
  imeHeight: number,
  imeProgress: number,
  currentPersisted: number | null,
  store: KeyboardHeightStore = secureStore,
): Promise<number | null> {
  if (!shouldPersistKeyboardHeight(imeHeight, imeProgress, currentPersisted)) {
    return null;
  }
  try {
    await store.setItemAsync(KEYBOARD_HEIGHT_STORAGE_KEY, String(imeHeight));
    return imeHeight;
  } catch {
    return null;
  }
}
