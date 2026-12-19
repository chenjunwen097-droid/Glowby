import type { MaMaiSseEvent } from '../contracts/api';
import { snakeToCamelKeys } from './contract';

export interface SseParseResult {
  events: MaMaiSseEvent[];
  remainder: string;
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function asStringOrNull(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

/**
 * Normalizes one SSE frame into a MaMaiSseEvent.
 * Backend frames use `event: meta|delta|done` lines with snake_case JSON
 * data (`{content}`, `{type:'support'}` for Safety cards). Legacy
 * data-only frames carrying their own `type` field keep working.
 */
function normalizeEvent(eventName: string | null, payload: unknown): MaMaiSseEvent | null {
  const data = asRecord(snakeToCamelKeys(payload));
  const type = eventName ?? asStringOrNull(data.type);
  switch (type) {
    case 'meta':
      return {
        type: 'meta',
        conversationId: asStringOrNull(data.conversationId),
        messageId: asStringOrNull(data.messageId),
        clientRequestId: asStringOrNull(data.clientRequestId),
      };
    case 'delta': {
      const safetyCard = data.type === 'support' || data.safetyCard === true;
      const text =
        typeof data.text === 'string'
          ? data.text
          : typeof data.content === 'string'
            ? data.content
            : '';
      return safetyCard ? { type: 'delta', text, safetyCard: true } : { type: 'delta', text };
    }
    case 'done': {
      const safetyCard = data.type === 'support' || data.safetyCard === true;
      const text =
        typeof data.text === 'string'
          ? data.text
          : typeof data.content === 'string'
            ? data.content
            : undefined;
      return {
        type: 'done',
        ...(text !== undefined ? { text } : {}),
        ...(Array.isArray(data.structuredBlocks)
          ? { structuredBlocks: data.structuredBlocks }
          : {}),
        ...(safetyCard ? { safetyCard: true } : {}),
      };
    }
    case 'error':
      return {
        type: 'error',
        code: typeof data.code === 'string' ? data.code : 'stream_error',
        message:
          typeof data.message === 'string'
            ? data.message
            : typeof data.detail === 'string'
              ? data.detail
              : '',
      };
    default:
      return null;
  }
}

/**
 * Incrementally parses SSE frames across arbitrary TCP chunk boundaries.
 * Supports `event:` lines (backend) and legacy `data: <json>`-only frames.
 */
export function parseSseChunk(previousRemainder: string, chunk: string): SseParseResult {
  const buffer = (previousRemainder + chunk).replace(/\r\n/g, '\n');
  const frames = buffer.split('\n\n');
  const remainder = frames.pop() ?? '';
  const events: MaMaiSseEvent[] = [];

  for (const frame of frames) {
    const trimmed = frame.trim();
    if (!trimmed) {
      continue;
    }

    let eventName: string | null = null;
    const dataLines: string[] = [];
    for (const line of trimmed.split('\n')) {
      if (line.startsWith('event:')) {
        eventName = line.slice(6).trim() || null;
      } else if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trimStart());
      }
    }

    if (dataLines.length === 0) {
      continue;
    }

    const payloadText = dataLines.join('\n');
    if (payloadText === '[DONE]') {
      continue;
    }

    const event = normalizeEvent(eventName, JSON.parse(payloadText) as unknown);
    if (event) {
      events.push(event);
    }
  }

  return { events, remainder };
}
