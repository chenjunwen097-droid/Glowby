import { describe, expect, test } from '@jest/globals';
import type { ApiClient, ApiRequestOptions } from '../src/transport/apiClient';
import { createMaMaiHistoryAndRelayClient } from '../src/mamai/mamaiClient';

function createFakeApi(handler: (opts: ApiRequestOptions) => unknown): ApiClient {
  return {
    request: async <T = unknown>(opts: ApiRequestOptions) => handler(opts) as T,
  };
}

describe('createMaMaiHistoryAndRelayClient (#70)', () => {
  test('loads GET /api/v1/mamai/messages in chronological ascending order and flags support cards', async () => {
    const calls: ApiRequestOptions[] = [];
    const api = createFakeApi((opts) => {
      calls.push(opts);
      return [
        {
          role: 'assistant',
          content: '我在这里陪你。',
          metadata_json: JSON.stringify({ type: 'support' }),
          created_at: 1797686420,
        },
        {
          role: 'user',
          content: '今天有点难过',
          metadata_json: null,
          created_at: 1797686410,
        },
      ];
    });

    const client = createMaMaiHistoryAndRelayClient(api);
    const items = await client.listHistory();
    expect(calls[0]).toMatchObject({ method: 'GET', path: '/api/v1/mamai/messages' });
    expect(items).toHaveLength(2);
    expect(items[0].role).toBe('user');
    expect(items[0].content).toBe('今天有点难过');
    expect(items[0].safetyCard).toBe(false);
    expect(items[1].role).toBe('assistant');
    expect(items[1].safetyCard).toBe(true);
  });

  test('calls POST /api/v1/mamai/bilateral-relay with idempotency key through apiClient (401-refresh safe)', async () => {
    const calls: ApiRequestOptions[] = [];
    const api = createFakeApi((opts) => {
      calls.push(opts);
      return {
        valence: 'tense_or_hurt',
        emotion_detected: '这句话里带着憋住的委屈，其实是想被认真听见',
        gentle_draft: '我现在很难受，想慢慢跟你说。',
        empathy_draft: '我知道你可能也不好受，我心里很难受，我们慢慢聊好吗？',
        gentle_label: '推荐版本一 · 去刺留心意',
        empathy_label: '推荐版本二 · 共情软着陆',
        can_send_original_directly: false,
        client_request_id: 'relay-1',
      };
    });

    const client = createMaMaiHistoryAndRelayClient(api);
    const res = await client.polishRelay({
      content: '我好难受，我恨你',
      clientRequestId: 'relay-1',
    });
    expect(calls[0]).toMatchObject({
      method: 'POST',
      path: '/api/v1/mamai/bilateral-relay',
      idempotent: true,
      idempotencyKey: 'relay-1',
      body: { content: '我好难受，我恨你', client_request_id: 'relay-1' },
    });
    expect(res).toEqual({
      text: '我现在很难受，想慢慢跟你说。',
      gentleDraft: '我现在很难受，想慢慢跟你说。',
      empathyDraft: '我知道你可能也不好受，我心里很难受，我们慢慢聊好吗？',
      valence: 'tense_or_hurt',
      emotionDetected: '这句话里带着憋住的委屈，其实是想被认真听见',
      gentleLabel: '推荐版本一 · 去刺留心意',
      empathyLabel: '推荐版本二 · 共情软着陆',
      canSendOriginalDirectly: false,
      clientRequestId: 'relay-1',
      safetyCard: false,
    });
  });

  test('tolerates a cached relay result without emotion fields instead of inventing them', async () => {
    const api = createFakeApi(() => ({
      valence: 'warm_or_neutral',
      gentle_draft: '突然好想你，想抱抱你。',
      empathy_draft: '这会儿满脑子都是你，忙完了多说会儿话好不好？',
      client_request_id: 'relay-old-cache',
    }));
    const client = createMaMaiHistoryAndRelayClient(api);
    const res = await client.polishRelay({ content: '突然好想你', clientRequestId: 'relay-old-cache' });
    expect(res.emotionDetected).toBeNull();
    expect(res.gentleLabel).toBeNull();
    expect(res.empathyLabel).toBeNull();
    expect(res.canSendOriginalDirectly).toBe(false);
  });
});
