import type { AuthTokens, CoupleInfo, UserProfile } from '../contracts/api';
import {
  ApiError,
  createApiClient,
  type ApiClient,
  type HttpTransport,
  type TokenStorage,
} from '../transport/apiClient';
import { snakeToCamelKeys, unixSecondsToIso } from '../transport/contract';
import { createSecureTokenStorage } from '../transport/secureTokenStorage';

/**
 * Real auth/pairing client against apps/api actual routes (API.md):
 * POST /api/v1/auth/{register,verify,login,forgot,reset,refresh,logout},
 * GET /api/v1/me, POST /api/v1/couples/{invite,join,unlink,restore,consent}.
 * Backend fields are snake_case + Unix whole seconds; conversion happens
 * here at the boundary. Errors are {"detail": string} with HTTP status.
 */

export interface AuthSession {
  tokens: AuthTokens;
  userId: string;
}

export interface RelationshipState {
  coupleId: string;
  unlinkedAt: string | null;
  purgeAfterAt: string | null;
  monitoringConsentAt: string | null;
  partnerMonitoringConsentAt: string | null;
  undo: boolean;
}

export interface MeResult {
  user: UserProfile;
  relationship: RelationshipState | null;
}

export interface AuthClient {
  register: (
    email: string,
    password: string,
    nickname?: string,
  ) => Promise<{ accepted: boolean; devCode?: string }>;
  verify: (email: string, code: string) => Promise<AuthSession>;
  login: (email: string, password: string) => Promise<AuthSession>;
  forgotPassword: (email: string) => Promise<{ accepted: boolean; devCode?: string }>;
  resetPassword: (email: string, code: string, password: string) => Promise<AuthSession>;
  refresh: (refreshToken: string) => Promise<AuthTokens>;
  logout: (refreshToken: string) => Promise<void>;
  /** Persist session tokens so authenticated calls (me/couples) can run. */
  persistSession: (session: AuthSession) => Promise<void>;
  me: () => Promise<MeResult>;
  updateProfile: (patch: {
    nickname?: string;
    vocalEmotionEnabled?: boolean;
  }) => Promise<MeResult>;
  createInvite: () => Promise<{ code: string }>;
  joinCouple: (code: string, confirmReleaseCoupleId?: string) => Promise<RelationshipState>;
  unlinkCouple: () => Promise<RelationshipState>;
  restoreCouple: () => Promise<RelationshipState>;
  setMonitoringConsent: (enabled: boolean) => Promise<RelationshipState>;
  /** Authenticated generic client sharing token storage + single-flight refresh. */
  apiClient: ApiClient;
}

export interface AuthClientConfig {
  baseUrl: string;
  tokenStorage: TokenStorage;
  transport?: HttpTransport;
  onAuthExpired?: () => void;
  /**
   * On refresh 409, how long to wait before re-checking token storage for
   * tokens rotated by the concurrent winner. Default 300ms; tests use 0.
   */
  refreshConflictPollMs?: number;
}

interface TokenPayload {
  accessToken: string;
  refreshToken: string;
  userId: string;
}

function toSession(data: unknown): AuthSession {
  const payload = snakeToCamelKeys<TokenPayload>(data);
  if (!payload.accessToken || !payload.refreshToken) {
    throw new ApiError(502, 'Malformed auth response', data);
  }
  return {
    tokens: { accessToken: payload.accessToken, refreshToken: payload.refreshToken },
    userId: payload.userId,
  };
}

function toRelationship(data: unknown): RelationshipState {
  const rel = snakeToCamelKeys<{
    coupleId: string;
    unlinkedAt: number | null;
    purgeAfterAt: number | null;
    monitoringConsentAt: number | null;
    partnerMonitoringConsentAt?: number | null;
    undo: number | boolean;
  }>(data);
  return {
    coupleId: rel.coupleId,
    unlinkedAt: unixSecondsToIso(rel.unlinkedAt),
    purgeAfterAt: unixSecondsToIso(rel.purgeAfterAt),
    monitoringConsentAt: unixSecondsToIso(rel.monitoringConsentAt),
    partnerMonitoringConsentAt: unixSecondsToIso(rel.partnerMonitoringConsentAt ?? null),
    undo: rel.undo === true || rel.undo === 1,
  };
}

/**
 * Maps a backend relationship onto the existing CoupleInfo UI shape.
 * The backend relationship payload carries no partner profile, so partner
 * fields are preserved from the previous value when available and left
 * neutral otherwise (never fabricated as a real partner identity).
 */
export function relationshipToCoupleInfo(
  relationship: RelationshipState,
  previous?: CoupleInfo | null,
): CoupleInfo {
  const cooling = relationship.unlinkedAt !== null;
  return {
    id: relationship.coupleId,
    partnerId: previous?.partnerId ?? '',
    partnerNickname: previous?.partnerNickname ?? 'TA',
    partnerAvatarUrl: previous?.partnerAvatarUrl ?? null,
    myMonitoringConsentAt: relationship.monitoringConsentAt,
    partnerMonitoringConsentAt: relationship.partnerMonitoringConsentAt,
    cooldown: {
      status: cooling ? 'cooling_down' : 'active',
      unlinkedAt: relationship.unlinkedAt,
      purgeAfterAt: relationship.purgeAfterAt,
      initiatedByUserId: previous?.cooldown.initiatedByUserId ?? null,
    },
  };
}

const defaultTransport: HttpTransport = async (req) => {
  const response = await fetch(req.url, {
    method: req.method,
    headers: req.headers,
    body: req.body !== undefined ? JSON.stringify(req.body) : undefined,
  });
  const text = await response.text();
  let data: unknown;
  try {
    data = text ? (JSON.parse(text) as unknown) : undefined;
  } catch {
    data = undefined;
  }
  return { status: response.status, data };
};

export function createAuthClient(config: AuthClientConfig): AuthClient {
  const baseUrl = config.baseUrl.replace(/\/+$/, '');
  const transport = config.transport ?? defaultTransport;
  const pollMs = config.refreshConflictPollMs ?? 300;

  const postPublic = async (path: string, body: Record<string, unknown>): Promise<unknown> => {
    const res = await transport({
      method: 'POST',
      url: `${baseUrl}/api/v1${path}`,
      headers: { 'Content-Type': 'application/json' },
      body,
    });
    if (res.status < 200 || res.status >= 300) {
      const detail =
        typeof res.data === 'object' &&
        res.data !== null &&
        typeof (res.data as { detail?: unknown }).detail === 'string'
          ? (res.data as { detail: string }).detail
          : `API request failed with status ${res.status}`;
      throw new ApiError(res.status, detail, res.data);
    }
    return res.data;
  };

  const refresh = async (refreshToken: string): Promise<AuthTokens> => {
    try {
      const data = await postPublic('/auth/refresh', { refresh_token: refreshToken });
      return toSession(data).tokens;
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        // A concurrent refresh is in flight (backend grace window). The
        // winner persists rotated tokens; reuse those if they landed.
        // Never blindly retry the old token: after the grace window the
        // backend treats reuse as theft and revokes the whole family.
        if (pollMs > 0) {
          await new Promise((resolve) => setTimeout(resolve, pollMs));
        }
        const stored = await config.tokenStorage.getTokens();
        if (stored && stored.refreshToken !== refreshToken) {
          return stored;
        }
      }
      throw err;
    }
  };

  const apiClient = createApiClient({
    baseUrl,
    tokenStorage: config.tokenStorage,
    transport,
    refreshTokens: refresh,
    onAuthExpired: config.onAuthExpired,
  });

  const postAuthed = async (path: string, body: Record<string, unknown>): Promise<unknown> =>
    apiClient.request({ method: 'POST', path: `/api/v1${path}`, body });

  const accepted = async (
    path: string,
    body: Record<string, unknown>,
  ): Promise<{ accepted: boolean; devCode?: string }> => {
    const data = snakeToCamelKeys<{ accepted: boolean; devCode?: string }>(
      await postPublic(path, body),
    );
    return data.devCode ? { accepted: data.accepted, devCode: data.devCode } : { accepted: data.accepted };
  };

  const toMeResult = (raw: unknown): MeResult => {
    const data = snakeToCamelKeys<{
      user: {
        id: string;
        email: string;
        nickname: string;
        avatarKey: string | null;
        vocalEmotionEnabled: number | boolean;
        roomCopresenceEnabled: number | boolean;
      };
      relationship: unknown;
    }>(raw);
    return {
      user: {
        id: data.user.id,
        email: data.user.email,
        nickname: data.user.nickname,
        avatarUrl: null,
        avatarKey: data.user.avatarKey,
        vocalEmotionEnabled:
          data.user.vocalEmotionEnabled === true || data.user.vocalEmotionEnabled === 1,
        roomCopresenceEnabled:
          data.user.roomCopresenceEnabled === true || data.user.roomCopresenceEnabled === 1,
      },
      relationship: data.relationship ? toRelationship(data.relationship) : null,
    };
  };

  return {
    register: (email, password, nickname) =>
      accepted('/auth/register', {
        email,
        password,
        ...(nickname ? { nickname } : {}),
      }),
    verify: async (email, code) => toSession(await postPublic('/auth/verify', { email, code })),
    login: async (email, password) =>
      toSession(await postPublic('/auth/login', { email, password })),
    forgotPassword: (email) => accepted('/auth/forgot', { email }),
    resetPassword: async (email, code, password) =>
      toSession(await postPublic('/auth/reset', { email, code, password })),
    refresh,
    logout: async (refreshToken) => {
      await postPublic('/auth/logout', { refresh_token: refreshToken });
    },
    persistSession: async (session) => {
      await config.tokenStorage.setTokens(session.tokens);
    },
    me: async () => toMeResult(await apiClient.request({ method: 'GET', path: '/api/v1/me' })),
    updateProfile: async (patch) =>
      toMeResult(
        await postAuthed('/me', {
          ...(patch.nickname !== undefined ? { nickname: patch.nickname } : {}),
          ...(patch.vocalEmotionEnabled !== undefined
            ? { vocal_emotion_enabled: patch.vocalEmotionEnabled }
            : {}),
        }),
      ),
    createInvite: async () =>
      snakeToCamelKeys<{ code: string }>(await postAuthed('/couples/invite', {})),
    joinCouple: async (code, confirmReleaseCoupleId) =>
      toRelationship(
        await postAuthed('/couples/join', {
          code,
          ...(confirmReleaseCoupleId ? { confirm_release: confirmReleaseCoupleId } : {}),
        }),
      ),
    unlinkCouple: async () => toRelationship(await postAuthed('/couples/unlink', {})),
    restoreCouple: async () => toRelationship(await postAuthed('/couples/restore', {})),
    setMonitoringConsent: async (enabled) =>
      toRelationship(await postAuthed('/couples/consent', { enabled })),
    apiClient,
  };
}

let configuredClient: AuthClient | null | undefined;

/**
 * App-wide client from EXPO_PUBLIC_API_BASE_URL, or null when no backend
 * is configured (guest/demo builds). Pages must surface that honestly
 * instead of faking success; guest sandbox paths stay available.
 */
export function getConfiguredAuthClient(): AuthClient | null {
  if (configuredClient !== undefined) {
    return configuredClient;
  }
  const baseUrl = process.env.EXPO_PUBLIC_API_BASE_URL?.trim();
  configuredClient = baseUrl
    ? createAuthClient({ baseUrl, tokenStorage: createSecureTokenStorage() })
    : null;
  return configuredClient;
}

/** User-facing Chinese message for auth/pairing failures. */
export function authErrorMessage(err: unknown): string {
  if (err instanceof ApiError) {
    switch (err.status) {
      case 400:
        return '验证码或邀请码不正确，请确认后重试';
      case 401:
        return '邮箱或密码不正确，或登录已过期';
      case 403:
        return '当前状态下不能进行此操作';
      case 409:
        return '状态冲突：可能已配对、处于冷静期，或操作正在处理中';
      case 423:
        return '解绑冷静期内双人空间只读冻结';
      case 429:
        return '操作太频繁，请稍后再试';
      case 503:
        return '服务暂时不可用，请稍后再试';
      default:
        return `请求失败（${err.status}），请稍后再试`;
    }
  }
  return '无法连接服务器，请检查网络后重试';
}

export const BACKEND_NOT_CONFIGURED_MESSAGE =
  '后端地址未配置（EXPO_PUBLIC_API_BASE_URL），暂时无法登录；访客体验仍可使用';
