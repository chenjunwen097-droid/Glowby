import { describe, expect, test } from '@jest/globals';
import {
  createMaMaiClient,
  type MaMaiReplayResult,
  type MaMaiStreamEvent,
} from '../src/mamai/mamaiClient';

async function* chunks(parts: string[]): AsyncGenerator<string> {
  for (const part of parts) {
    yield part;
  }
}

const META = 'data: {"type":"meta","conversationId":"c1","messageId":"m1","clientRequestId":"req-1"}\n\n';

describe('MaMai SSE client', () => {
  test('streams meta -> delta -> done across split chunks', async () => {
    const seen: MaMaiStreamEvent[] = [];
    const client = createMaMaiClient({
      streamTransport: async () =>
        chunks([
          META.slice(0, 20),
          META.slice(20) + 'data: {"type":"delta","text":"你好"}\n\n',
          'data: {"type":"delta","text":"，我在。"}\n\ndata: {"type":"done","structuredBlocks":[]}\n\n',
        ]),
      replayTransport: async () => {
        throw new Error('replay must not run on a clean stream');
      },
    });

    const result = await client.sendMessage({
      text: '有点累',
      clientRequestId: 'req-1',
      onEvent: (event) => seen.push(event),
    });

    expect(seen.map((e) => e.type)).toEqual(['meta', 'delta', 'delta', 'done']);
    expect(result).toMatchObject({
      clientRequestId: 'req-1',
      conversationId: 'c1',
      messageId: 'm1',
      text: '你好，我在。',
      viaReplay: false,
    });
  });

  test('falls back to plain POST replay with same client_request_id when stream breaks mid-way', async () => {
    const replayIds: string[] = [];
    async function* broken(): AsyncGenerator<string> {
      yield META + 'data: {"type":"delta","text":"半截"}\n\n';
      throw new Error('network drop');
    }
    const client = createMaMaiClient({
      streamTransport: async () => broken(),
      replayTransport: async (req): Promise<MaMaiReplayResult> => {
        replayIds.push(req.clientRequestId);
        return {
          conversationId: 'c1',
          messageId: 'm1',
          clientRequestId: req.clientRequestId,
          text: '完整的回复',
          structuredBlocks: [{ type: 'draft_card', text: '草稿' }],
        };
      },
    });

    const result = await client.sendMessage({ text: 'hi', clientRequestId: 'req-1' });

    expect(replayIds).toEqual(['req-1']);
    // Replay text is authoritative: partial delta must not be duplicated.
    expect(result.text).toBe('完整的回复');
    expect(result.viaReplay).toBe(true);
    expect(result.structuredBlocks).toEqual([{ type: 'draft_card', text: '草稿' }]);
  });

  test('falls back to replay when stream ends without done', async () => {
    let replayed = 0;
    const client = createMaMaiClient({
      streamTransport: async () => chunks([META]),
      replayTransport: async (req) => {
        replayed += 1;
        return { conversationId: 'c1', messageId: 'm1', clientRequestId: req.clientRequestId, text: '补齐' };
      },
    });
    const result = await client.sendMessage({ text: 'hi', clientRequestId: 'req-2' });
    expect(replayed).toBe(1);
    expect(result.text).toBe('补齐');
  });

  test('deduplicates concurrent sends with the same client_request_id', async () => {
    let streamCalls = 0;
    const client = createMaMaiClient({
      streamTransport: async () => {
        streamCalls += 1;
        return chunks([META, 'data: {"type":"delta","text":"ok"}\n\ndata: {"type":"done"}\n\n']);
      },
      replayTransport: async () => {
        throw new Error('no replay expected');
      },
    });

    const [a, b] = await Promise.all([
      client.sendMessage({ text: 'hi', clientRequestId: 'req-dup' }),
      client.sendMessage({ text: 'hi', clientRequestId: 'req-dup' }),
    ]);
    expect(streamCalls).toBe(1);
    expect(a).toBe(b);

    // A settled id stays deduplicated (idempotent resend returns same turn).
    const c = await client.sendMessage({ text: 'hi', clientRequestId: 'req-dup' });
    expect(streamCalls).toBe(1);
    expect(c).toBe(a);
  });

  test('generates a client_request_id when caller does not supply one', async () => {
    const ids: string[] = [];
    const client = createMaMaiClient({
      streamTransport: async (req) => {
        ids.push(req.clientRequestId);
        return chunks(['data: {"type":"done"}\n\n']);
      },
      replayTransport: async () => {
        throw new Error('no replay expected');
      },
      generateClientRequestId: () => 'generated-1',
    });
    const result = await client.sendMessage({ text: 'hi' });
    expect(ids).toEqual(['generated-1']);
    expect(result.clientRequestId).toBe('generated-1');
  });

  test('propagates failure when both stream and replay fail', async () => {
    const client = createMaMaiClient({
      streamTransport: async () => {
        throw new Error('stream down');
      },
      replayTransport: async () => {
        throw new Error('replay down');
      },
    });
    await expect(client.sendMessage({ text: 'hi', clientRequestId: 'req-x' })).rejects.toThrow(
      'replay down',
    );
  });
});
