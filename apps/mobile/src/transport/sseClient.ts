import type { MaMaiSseEvent } from '../contracts/api';

export interface SseParseResult {
  events: MaMaiSseEvent[];
  remainder: string;
}

/**
 * Incrementally parses SSE `data: <json>\n\n` frames across arbitrary TCP chunk boundaries.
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

    const dataLines = trimmed
      .split('\n')
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).trimStart());

    if (dataLines.length === 0) {
      continue;
    }

    const payloadText = dataLines.join('\n');
    if (payloadText === '[DONE]') {
      continue;
    }

    events.push(JSON.parse(payloadText) as MaMaiSseEvent);
  }

  return { events, remainder };
}
