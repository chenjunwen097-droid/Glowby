import {
  PREFERENCE_TTL_MS,
  type PersonalPreference,
  type PreferenceCategory,
} from '../state/guardReview';
import type { ApiClient } from '../transport/apiClient';

/**
 * Typed REST client for `/api/v1/me/preferences*` — the user's private
 * communication preferences (`user_private_memories`, 60-day TTL).
 * Delete/clear follow the backend's POST-action convention (reviews/{id}/delete).
 */

interface PreferencePayload {
  id: string;
  category: PreferenceCategory;
  summary: string;
  expires_at: number;
}

function mapPreference(raw: PreferencePayload): PersonalPreference {
  const expiresMs = raw.expires_at * 1000;
  return {
    id: raw.id,
    category: raw.category,
    summary: raw.summary,
    // The table stores only expires_at (= created + 60d TTL, incl. rows the
    // backend auto-extracts), so createdAt is derived from the TTL.
    createdAt: new Date(expiresMs - PREFERENCE_TTL_MS).toISOString(),
    expiresAt: new Date(expiresMs).toISOString(),
  };
}

export function createPreferenceClient(api: ApiClient) {
  return {
    async listPreferences(): Promise<PersonalPreference[]> {
      const raw = await api.request<PreferencePayload[]>({
        method: 'GET',
        path: '/api/v1/me/preferences',
      });
      return raw.map(mapPreference);
    },

    async createPreference(
      category: PreferenceCategory,
      summary: string,
    ): Promise<PersonalPreference> {
      const raw = await api.request<PreferencePayload>({
        method: 'POST',
        path: '/api/v1/me/preferences',
        body: { category, summary },
      });
      return mapPreference(raw);
    },

    async updatePreference(
      id: string,
      category: PreferenceCategory,
      summary: string,
    ): Promise<PersonalPreference> {
      const raw = await api.request<PreferencePayload>({
        method: 'POST',
        path: `/api/v1/me/preferences/${encodeURIComponent(id)}`,
        body: { category, summary },
      });
      return mapPreference(raw);
    },

    async deletePreference(id: string): Promise<void> {
      await api.request({
        method: 'POST',
        path: `/api/v1/me/preferences/${encodeURIComponent(id)}/delete`,
        body: {},
      });
    },

    async clearPreferences(): Promise<void> {
      await api.request({
        method: 'POST',
        path: '/api/v1/me/preferences/clear',
        body: {},
      });
    },
  };
}

export type PreferenceClient = ReturnType<typeof createPreferenceClient>;
