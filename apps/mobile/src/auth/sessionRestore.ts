import type { CoupleInfo, UserProfile } from '../contracts/api';
import { ApiError, type TokenStorage } from '../transport/apiClient';
import { relationshipToCoupleInfo, type AuthClient } from './authClient';

/**
 * Cold-start session restore (BUG-014).
 *
 * Stored tokens are the only proof of a previous login; the profile and
 * couple state always come from GET /api/v1/me, never from local cache,
 * so a restored session is never a fabricated logged-in state.
 *
 * Outcomes:
 * - `guest`: no stored tokens (true guest sandbox, zero backend writes).
 * - `restored`: /me succeeded (apiClient refreshes an expired access
 *   token single-flight before giving up).
 * - `expired`: backend rejected the credentials with 401 — stored
 *   tokens are cleared and the app returns to guest.
 * - `unreachable`: network failure, 5xx, refresh 409, or no configured
 *   backend. Credentials are kept for the next launch; the app runs at
 *   guest tier meanwhile instead of faking a logged-in state.
 */
export type SessionRestoreOutcome =
  | { status: 'guest' }
  | { status: 'restored'; user: UserProfile; couple: CoupleInfo | null }
  | { status: 'expired' }
  | { status: 'unreachable' };

export interface SessionRestoreDeps {
  tokenStorage: TokenStorage;
  client: Pick<AuthClient, 'me'> | null;
}

export async function restoreSession(deps: SessionRestoreDeps): Promise<SessionRestoreOutcome> {
  const tokens = await deps.tokenStorage.getTokens().catch(() => null);
  if (!tokens?.accessToken || !tokens?.refreshToken) {
    return { status: 'guest' };
  }
  if (!deps.client) {
    return { status: 'unreachable' };
  }
  try {
    const me = await deps.client.me();
    return {
      status: 'restored',
      user: me.user,
      couple: me.relationship ? relationshipToCoupleInfo(me.relationship) : null,
    };
  } catch (err) {
    if (err instanceof ApiError && err.status === 401) {
      await deps.tokenStorage.clearTokens().catch(() => {});
      return { status: 'expired' };
    }
    return { status: 'unreachable' };
  }
}
