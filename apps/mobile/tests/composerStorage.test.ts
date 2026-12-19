import { describe, expect, test } from '@jest/globals';
import {
  KEYBOARD_HEIGHT_STORAGE_KEY,
  loadKeyboardHeight,
  persistKeyboardHeight,
  type KeyboardHeightStore,
} from '../src/composer/keyboardHeightStorage';

function fakeStore(initial: Record<string, string> = {}): KeyboardHeightStore & { data: Map<string, string> } {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItemAsync: async (key) => data.get(key) ?? null,
    setItemAsync: async (key, value) => {
      data.set(key, value);
    },
  };
}

const brokenStore: KeyboardHeightStore = {
  getItemAsync: async () => {
    throw new Error('secure store unavailable');
  },
  setItemAsync: async () => {
    throw new Error('secure store unavailable');
  },
};

describe('keyboard height SecureStore seam', () => {
  test('loads a previously persisted height', async () => {
    const store = fakeStore({ [KEYBOARD_HEIGHT_STORAGE_KEY]: '336' });
    await expect(loadKeyboardHeight(store)).resolves.toBe(336);
  });

  test('missing or corrupt values load as null (fallback applies upstream)', async () => {
    await expect(loadKeyboardHeight(fakeStore())).resolves.toBeNull();
    const corrupt = fakeStore({ [KEYBOARD_HEIGHT_STORAGE_KEY]: '0x12c' });
    await expect(loadKeyboardHeight(corrupt)).resolves.toBeNull();
  });

  test('storage failures never throw', async () => {
    await expect(loadKeyboardHeight(brokenStore)).resolves.toBeNull();
    await expect(persistKeyboardHeight(320, 1, null, brokenStore)).resolves.toBeNull();
  });

  test('persists only when the gate allows and returns the stored value', async () => {
    const store = fakeStore();
    await expect(persistKeyboardHeight(320, 1, null, store)).resolves.toBe(320);
    expect(store.data.get(KEYBOARD_HEIGHT_STORAGE_KEY)).toBe('320');

    // No-change frame and mid-animation frame must not rewrite.
    await expect(persistKeyboardHeight(320, 1, 320, store)).resolves.toBeNull();
    await expect(persistKeyboardHeight(340, 0.5, 320, store)).resolves.toBeNull();
    expect(store.data.get(KEYBOARD_HEIGHT_STORAGE_KEY)).toBe('320');
  });
});
