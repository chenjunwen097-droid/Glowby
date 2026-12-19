import { describe, expect, test } from '@jest/globals';
import type { ApiClient, ApiRequestOptions } from '../src/transport/apiClient';
import {
  buildChatCacheKey,
  createChatCacheStorage,
  createPartnerChatClient,
  mapApiMessageToChatMessage,
  mergeMessagesById,
} from '../src/state/partnerChatClient';

function createFakeApiClient(handler: (opts: ApiRequestOptions) => unknown): ApiClient {
  return {
    request: async <T = unknown>(opts: ApiRequestOptions) => handler(opts) as T,
  };
}

function createMemoryKv() {
  const map = new Map<string, string>();
  return {
    map,
    getItem: async (key: string) => map.get(key) ?? null,
    setItem: async (key: string, value: string) => {
      map.set(key, value);
    },
    removeItem: async (key: string) => {
      map.delete(key);
    },
  };
}

describe('partnerChatClient mapping & merge', () => {
  test('maps backend snake_case message rows including sealed capsules and mediation source', () => {
    const sealed = mapApiMessageToChatMessage({
      id: 'm-cap',
      couple_id: 'c1',
      sender_id: 'u2',
      message_type: 'capsule',
      created_at: 1797686400,
      scheduled_deliver_at: 1797690000,
      delivered_at: 1797690000,
      recalled_at: null,
      capsule_emotion: 'cozy',
      has_voice: true,
    });
    expect(sealed.messageType).toBe('capsule');
    expect(sealed.content).toBeNull();
    expect(sealed.capsule?.emotion).toBe('cozy');
    expect(sealed.capsule?.hasVoice).toBe(true);
    expect(sealed.capsule?.audioUrl).toBeNull();
    expect(sealed.capsule?.transcript).toBeNull();

    const mediation = mapApiMessageToChatMessage({
      id: 'm-med',
      couple_id: 'c1',
      sender_id: 'u1',
      message_type: 'text',
      content: '我想和你好好聊聊',
      metadata_json: JSON.stringify({ source: 'mediation' }),
      created_at: 1797686401,
      delivered_at: 1797686401,
      recalled_at: null,
      favorite: true,
      read_by: ['u1', 'u2'],
    });
    expect(mediation.source).toBe('mediation');
    expect(mediation.content).toBe('我想和你好好聊聊');
    expect(mediation.favoriteAt).not.toBeNull();
  });

  test('mergeMessagesById deduplicates and sorts chronologically ascending', () => {
    const a = mapApiMessageToChatMessage({
      id: 'm2',
      couple_id: 'c1',
      sender_id: 'u1',
      message_type: 'text',
      content: 'second',
      created_at: 1797686410,
      delivered_at: 1797686410,
    });
    const b = mapApiMessageToChatMessage({
      id: 'm1',
      couple_id: 'c1',
      sender_id: 'u2',
      message_type: 'text',
      content: 'first',
      created_at: 1797686400,
      delivered_at: 1797686400,
    });
    const updated = mapApiMessageToChatMessage({
      id: 'm2',
      couple_id: 'c1',
      sender_id: 'u1',
      message_type: 'text',
      content: 'second-edited',
      created_at: 1797686410,
      delivered_at: 1797686410,
      edited_at: 1797686420,
    });

    const merged = mergeMessagesById([a], [b, updated]);
    expect(merged.map((m) => m.id)).toEqual(['m1', 'm2']);
    expect(merged[1].content).toBe('second-edited');
    expect(merged[1].editedAt).not.toBeNull();
  });
});

describe('createPartnerChatClient', () => {
  test('calls GET /api/v1/messages, POST /api/v1/messages (idempotent), and POST read', async () => {
    const calls: ApiRequestOptions[] = [];
    const api = createFakeApiClient((opts) => {
      calls.push(opts);
      if (opts.method === 'GET' && opts.path.startsWith('/api/v1/messages')) {
        return [
          {
            id: 'm2',
            couple_id: 'c1',
            sender_id: 'u2',
            message_type: 'text',
            content: 'newer',
            created_at: 1797686420,
            delivered_at: 1797686420,
          },
          {
            id: 'm1',
            couple_id: 'c1',
            sender_id: 'u1',
            message_type: 'text',
            content: 'older',
            created_at: 1797686410,
            delivered_at: 1797686410,
          },
        ];
      }
      if (opts.method === 'POST' && opts.path === '/api/v1/messages') {
        return {
          id: 'm3',
          couple_id: 'c1',
          sender_id: 'u1',
          message_type: 'text',
          content: 'hi',
          created_at: 1797686430,
          delivered_at: 1797686430,
        };
      }
      return { id: 'm1', user_id: 'u1' };
    });

    const client = createPartnerChatClient(api);
    const listed = await client.listMessages({ limit: 50, before: 'm9' });
    expect(listed.map((m) => m.id)).toEqual(['m1', 'm2']);
    expect(calls[0].path).toBe('/api/v1/messages?limit=50&before=m9');

    const sent = await client.sendMessage({
      content: 'hi',
      messageType: 'text',
      idempotencyKey: 'idem-1',
    });
    expect(sent).toMatchObject({ kind: 'message', message: { id: 'm3', content: 'hi' } });
    expect(calls[1].idempotent).toBe(true);
    expect(calls[1].idempotencyKey).toBe('idem-1');

    await client.markRead('m1');
    expect(calls[2]).toMatchObject({ method: 'POST', path: '/api/v1/messages/m1/read' });
  });

  test('returns support outcome without creating a partner message when safety gate triggers', async () => {
    const api = createFakeApiClient(() => ({ type: 'support' }));
    const client = createPartnerChatClient(api);
    const res = await client.sendMessage({ content: 'test' });
    expect(res).toEqual({ kind: 'support' });
  });
});

describe('userId:coupleId isolated chat cache', () => {
  test('never leaks cached messages across different userId or coupleId pairs', async () => {
    const kv = createMemoryKv();
    const cache = createChatCacheStorage(kv);

    expect(buildChatCacheKey('u1', 'c1')).not.toBe(buildChatCacheKey('u2', 'c1'));
    expect(buildChatCacheKey('u1', 'c1')).not.toBe(buildChatCacheKey('u1', 'c2'));

    const msg = mapApiMessageToChatMessage({
      id: 'm1',
      couple_id: 'c1',
      sender_id: 'u1',
      message_type: 'text',
      content: 'private-to-c1',
      created_at: 1797686400,
      delivered_at: 1797686400,
    });

    await cache.save('u1', 'c1', [msg]);
    expect(await cache.load('u1', 'c1')).toHaveLength(1);
    expect(await cache.load('u2', 'c1')).toEqual([]);
    expect(await cache.load('u1', 'c2')).toEqual([]);
  });

  test('recovers safely from corrupted JSON in storage', async () => {
    const kv = createMemoryKv();
    kv.map.set(buildChatCacheKey('u1', 'c1'), '{bad json');
    const cache = createChatCacheStorage(kv);
    expect(await cache.load('u1', 'c1')).toEqual([]);
  });
});
