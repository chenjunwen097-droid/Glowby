import * as SecureStore from 'expo-secure-store';
import type { AuthTokens } from '../contracts/api';
import type { TokenStorage } from './apiClient';

const TOKENS_KEY = 'timemate.auth.tokens';

/**
 * Persists authenticated user tokens in `expo-secure-store`.
 * Never used for guest sandbox state.
 */
export function createSecureTokenStorage(): TokenStorage {
  return {
    getTokens: async () => {
      try {
        const raw = await SecureStore.getItemAsync(TOKENS_KEY);
        return raw ? (JSON.parse(raw) as AuthTokens) : null;
      } catch {
        return null;
      }
    },
    setTokens: async (tokens) => {
      await SecureStore.setItemAsync(TOKENS_KEY, JSON.stringify(tokens));
    },
    clearTokens: async () => {
      await SecureStore.deleteItemAsync(TOKENS_KEY);
    },
  };
}
