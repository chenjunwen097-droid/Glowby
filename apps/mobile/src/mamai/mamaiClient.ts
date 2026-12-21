import type { MaMaiSseEvent } from '../contracts/api';
import type { ApiClient } from '../transport/apiClient';
import { unixSecondsToIso } from '../transport/contract';
import { parseSseChunk } from '../transport/sseClient';
import { parseStructuredBlocks, type MaMaiStructuredBlock } from './structuredBlocks';

export type MaMaiStreamEvent = MaMaiSseEvent;

export interface MaMaiSendRequest {
  text: string;
  conversationId: string | null;
  clientRequestId: string;
}

export interface MaMaiReplayResult {
  conversationId: string | null;
  messageId: string | null;
  clientRequestId: string;
  text: string;
  structuredBlocks?: unknown[];
  safetyCard?: boolean;
}

export interface MaMaiTurnResult {
  clientRequestId: string;
  conversationId: string | null;
  messageId: string | null;
  text: string;
  structuredBlocks: MaMaiStructuredBlock[];
  /** Safety Event support card: shown only in this user's MaMai session (ADR-0003). */
  safetyCard: boolean;
  viaReplay: boolean;
}

/** Yields raw SSE text chunks; injectable so tests never need a real backend. */
export type MaMaiStreamTransport = (req: MaMaiSendRequest) => Promise<AsyncIterable<string>>;
/** Plain POST idempotent replay used when the stream breaks (spec.md §4). */
export type MaMaiReplayTransport = (req: MaMaiSendRequest) => Promise<MaMaiReplayResult>;

export interface MaMaiClient {
  sendMessage: (input: {
    text: string;
    conversationId?: string | null;
    clientRequestId?: string;
    onEvent?: (event: MaMaiStreamEvent) => void;
  }) => Promise<MaMaiTurnResult>;
}

export interface MaMaiClientConfig {
  streamTransport: MaMaiStreamTransport;
  replayTransport: MaMaiReplayTransport;
  generateClientRequestId?: () => string;
}

let idCounter = 0;

function defaultGenerateClientRequestId(): string {
  idCounter += 1;
  return `mamai-${Date.now().toString(36)}-${idCounter.toString(36)}-${Math.random()
    .toString(36)
    .slice(2, 8)}`;
}

/**
 * MaMai SSE client (spec.md §4): meta -> delta -> done streaming, with
 * downgrade to a plain POST idempotent replay (same `client_request_id`)
 * when the stream errors or ends without `done`. Concurrent or repeated
 * sends with the same `client_request_id` share one in-flight/settled turn,
 * so a retry can never double-send.
 */
export function createMaMaiClient(config: MaMaiClientConfig): MaMaiClient {
  const generateId = config.generateClientRequestId ?? defaultGenerateClientRequestId;
  const turnsByRequestId = new Map<string, Promise<MaMaiTurnResult>>();

  const runTurn = async (
    req: MaMaiSendRequest,
    onEvent?: (event: MaMaiStreamEvent) => void,
  ): Promise<MaMaiTurnResult> => {
    let conversationId: string | null = req.conversationId;
    let messageId: string | null = null;
    let text = '';
    let safetyCard = false;
    let done: Extract<MaMaiSseEvent, { type: 'done' }> | null = null;

    try {
      const stream = await config.streamTransport(req);
      let remainder = '';
      for await (const chunk of stream) {
        const parsed = parseSseChunk(remainder, chunk);
        remainder = parsed.remainder;
        for (const event of parsed.events) {
          onEvent?.(event);
          if (event.type === 'meta') {
            conversationId = event.conversationId ?? conversationId;
            messageId = event.messageId ?? messageId;
          } else if (event.type === 'delta') {
            text += event.text;
            safetyCard = safetyCard || event.safetyCard === true;
          } else if (event.type === 'done') {
            done = event;
            safetyCard = safetyCard || event.safetyCard === true;
            // Backend delta and done both carry the full content; prefer
            // the longer authoritative text instead of concatenating.
            if (event.text && event.text.length > text.length) {
              text = event.text;
            }
          } else if (event.type === 'error') {
            throw new Error(event.message || event.code);
          }
        }
        if (done) {
          break;
        }
      }
      if (!done) {
        throw new Error('MaMai stream ended without done');
      }
    } catch {
      // Stream broke (or errored) before `done`: replay the same request
      // over plain POST. The replay result is authoritative — partial
      // deltas are discarded so text is never duplicated.
      const replay = await config.replayTransport(req);
      return {
        clientRequestId: req.clientRequestId,
        conversationId: replay.conversationId ?? conversationId,
        messageId: replay.messageId ?? messageId,
        text: replay.text,
        structuredBlocks: parseStructuredBlocks(replay.structuredBlocks),
        safetyCard: replay.safetyCard ?? false,
        viaReplay: true,
      };
    }

    return {
      clientRequestId: req.clientRequestId,
      conversationId,
      messageId,
      text,
      structuredBlocks: parseStructuredBlocks(done.structuredBlocks),
      safetyCard,
      viaReplay: false,
    };
  };

  return {
    sendMessage: (input) => {
      const clientRequestId = input.clientRequestId ?? generateId();
      const existing = turnsByRequestId.get(clientRequestId);
      if (existing) {
        return existing;
      }
      const turn = runTurn(
        {
          text: input.text,
          conversationId: input.conversationId ?? null,
          clientRequestId,
        },
        input.onEvent,
      );
      turnsByRequestId.set(clientRequestId, turn);
      // A failed turn may be retried with the same id; a settled one may not.
      turn.catch(() => {
        if (turnsByRequestId.get(clientRequestId) === turn) {
          turnsByRequestId.delete(clientRequestId);
        }
      });
      return turn;
    },
  };
}

export interface FetchMaMaiTransportsConfig {
  baseUrl: string;
  getAccessToken: () => Promise<string | null>;
}

/**
 * Default transports against the backend endpoints (apps/api/API.md,
 * main a9c4274): `POST /api/v1/mamai/messages/stream` (SSE `event:` lines,
 * data `{content}` or `{type:'support'}`) and idempotent replay
 * `POST /api/v1/mamai/messages`. Request body is `{content,
 * client_request_id}` with Bearer JWT + `Idempotency-Key`.
 */
export function createFetchMaMaiTransports(config: FetchMaMaiTransportsConfig): {
  streamTransport: MaMaiStreamTransport;
  replayTransport: MaMaiReplayTransport;
} {
  const baseUrl = config.baseUrl.replace(/\/+$/, '');

  const headersFor = async (req: MaMaiSendRequest): Promise<Record<string, string>> => {
    const token = await config.getAccessToken();
    return {
      'Content-Type': 'application/json',
      'Idempotency-Key': req.clientRequestId,
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    };
  };

  const bodyFor = (req: MaMaiSendRequest) =>
    JSON.stringify({
      content: req.text,
      client_request_id: req.clientRequestId,
    });

  const streamTransport: MaMaiStreamTransport = async (req) => {
    const response = await fetch(`${baseUrl}/api/v1/mamai/messages/stream`, {
      method: 'POST',
      headers: { ...(await headersFor(req)), Accept: 'text/event-stream' },
      body: bodyFor(req),
    });
    if (!response.ok) {
      throw new Error(`MaMai stream failed with status ${response.status}`);
    }
    const reader = response.body?.getReader();
    if (!reader) {
      // Runtime without streaming body: deliver the whole payload as one chunk.
      const whole = await response.text();
      return (async function* () {
        yield whole;
      })();
    }
    const decoder = new TextDecoder();
    return (async function* () {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) {
          break;
        }
        yield decoder.decode(value, { stream: true });
      }
    })();
  };

  const replayTransport: MaMaiReplayTransport = async (req) => {
    const response = await fetch(`${baseUrl}/api/v1/mamai/messages`, {
      method: 'POST',
      headers: await headersFor(req),
      body: bodyFor(req),
    });
    if (!response.ok) {
      throw new Error(`MaMai replay failed with status ${response.status}`);
    }
    const data = (await response.json()) as Record<string, unknown>;
    return {
      conversationId: typeof data.conversation_id === 'string' ? data.conversation_id : null,
      messageId: typeof data.message_id === 'string' ? data.message_id : null,
      clientRequestId:
        typeof data.client_request_id === 'string' ? data.client_request_id : req.clientRequestId,
      text:
        typeof data.content === 'string'
          ? data.content
          : typeof data.text === 'string'
            ? data.text
            : '',
      structuredBlocks: Array.isArray(data.structured_blocks) ? data.structured_blocks : undefined,
      safetyCard: data.type === 'support' || data.safety_card === true,
    };
  };

  return { streamTransport, replayTransport };
}

export interface MaMaiHistoryEntry {
  role: 'user' | 'assistant';
  content: string;
  createdAt: string;
  safetyCard: boolean;
}

export interface MaMaiRelayResult {
  /** Gentle draft, kept as `text` for older callers. */
  text: string;
  gentleDraft: string;
  empathyDraft: string;
  valence: 'warm_or_neutral' | 'tense_or_hurt' | 'harsh_or_blaming' | null;
  /** Model's reading of the feeling underneath; sender-only, never sent. */
  emotionDetected: string | null;
  gentleLabel: string | null;
  empathyLabel: string | null;
  canSendOriginalDirectly: boolean;
  clientRequestId: string;
  safetyCard: boolean;
}

export interface MaMaiHistoryAndRelayClient {
  listHistory: () => Promise<MaMaiHistoryEntry[]>;
  polishRelay: (input: {
    content: string;
    clientRequestId?: string;
  }) => Promise<MaMaiRelayResult>;
}

/**
 * Authenticated history & bilateral-relay client routed through `ApiClient`
 * so 401 single-flight token refresh applies automatically (`#70` / AUDIT-11).
 */
export function createMaMaiHistoryAndRelayClient(
  apiClient: ApiClient,
): MaMaiHistoryAndRelayClient {
  return {
    listHistory: async () => {
      const rows = await apiClient.request<Array<Record<string, unknown>>>({
        method: 'GET',
        path: '/api/v1/mamai/messages',
      });
      if (!Array.isArray(rows)) {
        return [];
      }
      const mapped: MaMaiHistoryEntry[] = [];
      for (const row of rows) {
        const role = row.role === 'user' ? 'user' : row.role === 'assistant' ? 'assistant' : null;
        if (!role) continue;
        let safetyCard = false;
        if (typeof row.metadata_json === 'string' && row.metadata_json.length > 0) {
          try {
            const meta = JSON.parse(row.metadata_json) as Record<string, unknown>;
            safetyCard = meta.type === 'support' || meta.safety_card === true;
          } catch {
            safetyCard = false;
          }
        }
        const createdAt =
          typeof row.created_at === 'number'
            ? (unixSecondsToIso(row.created_at) ?? new Date().toISOString())
            : typeof row.created_at === 'string'
              ? row.created_at
              : new Date().toISOString();
        mapped.push({
          role,
          content: typeof row.content === 'string' ? row.content : '',
          createdAt,
          safetyCard,
        });
      }
      // Backend returns newest-first; sort ascending for chat timeline.
      return mapped.sort((a, b) => (Date.parse(a.createdAt) || 0) - (Date.parse(b.createdAt) || 0));
    },
    polishRelay: async (input) => {
      const clientRequestId = input.clientRequestId ?? defaultGenerateClientRequestId();
      const data = await apiClient.request<Record<string, unknown>>({
        method: 'POST',
        path: '/api/v1/mamai/bilateral-relay',
        body: { content: input.content, client_request_id: clientRequestId },
        idempotent: true,
        idempotencyKey: clientRequestId,
      });
      const safetyCard = data?.type === 'support' || data?.safety_card === true;
      const gentleDraft =
        typeof data?.gentle_draft === 'string'
          ? data.gentle_draft.trim()
          : typeof data?.content === 'string'
            ? data.content.trim()
            : '';
      const empathyDraft =
        typeof data?.empathy_draft === 'string' ? data.empathy_draft.trim() : '';
      if (!safetyCard && (!gentleDraft || !empathyDraft)) {
        // Never surface empty/template options as if MaMai rewrote the text.
        throw new Error('MaMai relay returned no drafts');
      }
      const optionalText = (value: unknown): string | null =>
        typeof value === 'string' && value.trim() ? value.trim() : null;
      return {
        text: gentleDraft,
        gentleDraft,
        empathyDraft,
        valence:
          data?.valence === 'warm_or_neutral' ||
          data?.valence === 'tense_or_hurt' ||
          data?.valence === 'harsh_or_blaming'
            ? data.valence
            : null,
        // Older cached relay results may lack these; stay null/false
        // instead of inventing an emotion reading or label locally.
        emotionDetected: optionalText(data?.emotion_detected),
        gentleLabel: optionalText(data?.gentle_label),
        empathyLabel: optionalText(data?.empathy_label),
        canSendOriginalDirectly: data?.can_send_original_directly === true,
        clientRequestId:
          typeof data?.client_request_id === 'string' ? data.client_request_id : clientRequestId,
        safetyCard,
      };
    },
  };
}
