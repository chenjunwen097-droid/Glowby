import type { EmotionKey } from '../assets/placeholderSpec';
import type { MessageType } from '../contracts/api';
import type { ApiClient } from '../transport/apiClient';
import { unixSecondsToIso } from '../transport/contract';
import type { ChatMessage } from './partnerChat';

/**
 * Real partner-chat API client + `userId:coupleId` isolated cache (`#68` / `#18`).
 * Matches `apps/api/API.md` & `apps/api/app/shared.py` (`GET/POST /api/v1/messages`,
 * `POST /api/v1/messages/{id}/read`).
 */

export const MAX_CACHED_CHAT_MESSAGES = 200;

export interface ChatCacheKv {
  getItem: (key: string) => Promise<string | null>;
  setItem: (key: string, value: string) => Promise<void>;
  removeItem: (key: string) => Promise<void>;
}

export interface ChatCacheStorage {
  load: (userId: string, coupleId: string) => Promise<ChatMessage[]>;
  save: (userId: string, coupleId: string, messages: readonly ChatMessage[]) => Promise<void>;
  clear: (userId: string, coupleId: string) => Promise<void>;
}

export type SendMessageOutcome =
  | { kind: 'message'; message: ChatMessage }
  | { kind: 'support' };

export interface SendMessageInput {
  content: string;
  messageType?: MessageType;
  replyToId?: string | null;
  source?: 'chat' | 'mediation';
  confirmed?: boolean;
  idempotencyKey?: string;
}

export interface PartnerChatClient {
  listMessages: (options?: { limit?: number; before?: string }) => Promise<ChatMessage[]>;
  sendMessage: (input: SendMessageInput) => Promise<SendMessageOutcome>;
  markRead: (messageId: string) => Promise<{ id: string; userId: string }>;
}

function toIsoMaybe(value: unknown): string | null {
  if (value === null || value === undefined || value === '') {
    return null;
  }
  if (typeof value === 'number') {
    return unixSecondsToIso(value);
  }
  if (typeof value === 'string') {
    return value;
  }
  return null;
}

function parseSource(metadataJson: unknown): 'chat' | 'mediation' {
  if (typeof metadataJson === 'string' && metadataJson.length > 0) {
    try {
      const parsed = JSON.parse(metadataJson) as Record<string, unknown>;
      if (parsed.source === 'mediation') {
        return 'mediation';
      }
    } catch {
      return 'chat';
    }
  }
  return 'chat';
}

function asString(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function asNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/**
 * Accepts either raw backend snake_case (`GET/POST /api/v1/messages`) or
 * WS-envelope camelCase (`parseWsEnvelope` output) and maps to `ChatMessage`.
 * Preserves server-side capsule stripping (never fabricates hidden fields).
 */
export function mapApiMessageToChatMessage(raw: Record<string, unknown>): ChatMessage {
  const id = String(raw.id ?? '');
  const coupleId = String(raw.couple_id ?? raw.coupleId ?? '');
  const senderId = String(raw.sender_id ?? raw.senderId ?? '');
  const messageType = String(raw.message_type ?? raw.messageType ?? 'text') as MessageType;

  const createdAt = toIsoMaybe(raw.created_at ?? raw.createdAt) ?? new Date().toISOString();
  const editedAt = toIsoMaybe(raw.edited_at ?? raw.editedAt);
  const recalledAt = toIsoMaybe(raw.recalled_at ?? raw.recalledAt);
  const scheduledDeliverAt = toIsoMaybe(raw.scheduled_deliver_at ?? raw.scheduledDeliverAt);
  const deliveredAt = toIsoMaybe(raw.delivered_at ?? raw.deliveredAt);
  const capsuleOpenedAt = toIsoMaybe(raw.capsule_opened_at ?? raw.capsuleOpenedAt);
  const archived = Boolean(raw.archived ?? false);
  const favorite = Boolean(raw.favorite ?? false);

  const isCapsule = messageType === 'capsule';
  const hasVoice = Boolean(
    raw.has_voice ??
      raw.hasVoice ??
      raw.capsule_audio_object_key ??
      raw.capsuleAudioObjectKey,
  );
  const capsuleEmotion = (asString(raw.capsule_emotion ?? raw.capsuleEmotion) ??
    null) as EmotionKey | null;
  const capsuleTranscript = asString(raw.capsule_transcript ?? raw.capsuleTranscript);
  const capsuleAudioKey = asString(raw.capsule_audio_object_key ?? raw.capsuleAudioObjectKey);
  const capsuleAudioDuration = asNumber(
    raw.capsule_audio_duration_sec ?? raw.capsuleAudioDurationSec,
  );

  const content = recalledAt ? null : asString(raw.content);
  const source =
    raw.source === 'mediation'
      ? 'mediation'
      : parseSource(raw.metadata_json ?? raw.metadataJson);

  return {
    id,
    coupleId,
    senderId,
    messageType,
    content,
    mediaUrl: null,
    source,
    mediationSessionId: asString(raw.mediation_session_id ?? raw.mediationSessionId),
    replyToId: asString(raw.reply_to_id ?? raw.replyToId),
    createdAt,
    editedAt,
    recalledAt,
    favoriteAt: favorite ? toIsoMaybe(raw.favorite_at ?? raw.favoriteAt) ?? createdAt : null,
    memoryRemovedAt: toIsoMaybe(raw.memory_removed_at ?? raw.memoryRemovedAt),
    voiceDurationSec: isCapsule ? capsuleAudioDuration : asNumber(raw.voice_duration_sec),
    transcript: isCapsule ? capsuleTranscript : asString(raw.transcript),
    capsule: isCapsule
      ? {
          capsuleSealed: !capsuleOpenedAt,
          scheduledDeliverAt,
          deliveredAt,
          capsuleOpenedAt,
          capsuleArchivedAt: archived ? capsuleOpenedAt ?? deliveredAt : null,
          emotion: capsuleEmotion,
          hasVoice,
          // Presigned audio URL must be fetched on demand after unseal (API.md).
          audioUrl: capsuleOpenedAt && capsuleAudioKey ? null : null,
          transcript: capsuleOpenedAt ? capsuleTranscript : null,
        }
      : null,
  };
}

export function mergeMessagesById(
  existing: readonly ChatMessage[],
  incoming: readonly ChatMessage[],
): ChatMessage[] {
  const map = new Map<string, ChatMessage>();
  for (const msg of existing) {
    if (msg.id) map.set(msg.id, msg);
  }
  for (const msg of incoming) {
    if (!msg.id) continue;
    map.set(msg.id, msg);
  }
  return Array.from(map.values()).sort((a, b) => {
    const tA = Date.parse(a.createdAt) || 0;
    const tB = Date.parse(b.createdAt) || 0;
    if (tA !== tB) return tA - tB;
    return a.id.localeCompare(b.id);
  });
}

export function buildChatCacheKey(userId: string, coupleId: string): string {
  return `timemate:chat:${encodeURIComponent(userId)}:${encodeURIComponent(coupleId)}`;
}

export function createChatCacheStorage(kv: ChatCacheKv): ChatCacheStorage {
  return {
    load: async (userId, coupleId) => {
      if (!userId || !coupleId) return [];
      try {
        const raw = await kv.getItem(buildChatCacheKey(userId, coupleId));
        if (!raw) return [];
        const parsed = JSON.parse(raw) as unknown;
        if (!Array.isArray(parsed)) return [];
        return parsed as ChatMessage[];
      } catch {
        return [];
      }
    },
    save: async (userId, coupleId, messages) => {
      if (!userId || !coupleId) return;
      try {
        const capped = messages.slice(-MAX_CACHED_CHAT_MESSAGES);
        await kv.setItem(buildChatCacheKey(userId, coupleId), JSON.stringify(capped));
      } catch {
        // Best-effort cache write; never break live chat on storage errors.
      }
    },
    clear: async (userId, coupleId) => {
      if (!userId || !coupleId) return;
      try {
        await kv.removeItem(buildChatCacheKey(userId, coupleId));
      } catch {
        // Ignore clear errors.
      }
    },
  };
}

function createPlatformKv(): ChatCacheKv {
  const memory = new Map<string, string>();
  return {
    getItem: async (key) => {
      if (typeof localStorage !== 'undefined') {
        return localStorage.getItem(key);
      }
      return memory.get(key) ?? null;
    },
    setItem: async (key, value) => {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(key, value);
        return;
      }
      memory.set(key, value);
    },
    removeItem: async (key) => {
      if (typeof localStorage !== 'undefined') {
        localStorage.removeItem(key);
        return;
      }
      memory.delete(key);
    },
  };
}

export function createDefaultChatCacheStorage(): ChatCacheStorage {
  return createChatCacheStorage(createPlatformKv());
}

export function createPartnerChatClient(apiClient: ApiClient): PartnerChatClient {
  return {
    listMessages: async (options = {}) => {
      const params: string[] = [];
      const limit = options.limit ?? 100;
      params.push(`limit=${encodeURIComponent(String(limit))}`);
      if (options.before) {
        params.push(`before=${encodeURIComponent(options.before)}`);
      }
      const query = params.length > 0 ? `?${params.join('&')}` : '';
      const rows = await apiClient.request<Array<Record<string, unknown>>>({
        method: 'GET',
        path: `/api/v1/messages${query}`,
      });
      if (!Array.isArray(rows)) {
        return [];
      }
      return mergeMessagesById(
        [],
        rows.map((row) => mapApiMessageToChatMessage(row)),
      );
    },
    sendMessage: async (input) => {
      const body: Record<string, unknown> = {
        content: input.content,
        message_type: input.messageType ?? 'text',
      };
      if (input.replyToId) {
        body.reply_to_id = input.replyToId;
      }
      if (input.source === 'mediation') {
        body.source = 'mediation';
        body.confirmed = Boolean(input.confirmed);
      }
      const res = await apiClient.request<Record<string, unknown>>({
        method: 'POST',
        path: '/api/v1/messages',
        body,
        idempotent: true,
        idempotencyKey: input.idempotencyKey,
      });
      if (res && res.type === 'support') {
        return { kind: 'support' };
      }
      return { kind: 'message', message: mapApiMessageToChatMessage(res ?? {}) };
    },
    markRead: async (messageId) => {
      const res = await apiClient.request<Record<string, unknown>>({
        method: 'POST',
        path: `/api/v1/messages/${encodeURIComponent(messageId)}/read`,
        body: {},
      });
      return {
        id: String(res?.id ?? messageId),
        userId: String(res?.user_id ?? res?.userId ?? ''),
      };
    },
  };
}
