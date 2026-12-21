import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from '@jest/globals';
import {
  computeBase64ByteLength,
  decodeBase64ChunkInto,
  loadRoomGlbBuffer,
  toNativeReadableGlbUri,
} from '../src/room/glbPullLoader';
import {
  clampDarkroomLiftY,
  darkroomRevealForLift,
  isHeldToWarmLight,
  shouldSnapToWarmLight,
} from '../src/room/darkroomReveal';

/**
 * Room presentation pipeline + darkroom lift-to-light interaction (#127).
 * The scene must pull the model through async chunk callbacks instead of
 * receiving megabytes of base64 as a prop: every host re-render would
 * re-serialize the payload across the bridge and rebuild the renderer,
 * which showed up as lag and a black scene on station switches.
 */
const readApp = (rel: string) => readFileSync(join(__dirname, '..', rel), 'utf8');

describe('glb pull loader URI routing', () => {
  test('http(s) model URLs stay on fetch (returns null)', () => {
    expect(
      toNativeReadableGlbUri('https://example.com/assets/immersive-room.glb', 'https://example.com/'),
    ).toBeNull();
    expect(
      toNativeReadableGlbUri('/assets/immersive-room.glb', 'http://localhost:8081/room'),
    ).toBeNull();
  });

  test('android_asset URLs map to asset:// for the native reader', () => {
    expect(
      toNativeReadableGlbUri(
        'file:///android_asset/www.bundle/assets/immersive-room.glb',
        'file:///android_asset/www.bundle/index.html',
      ),
    ).toBe('asset:///www.bundle/assets/immersive-room.glb');
  });

  test('plain file URLs pass through decoded', () => {
    expect(
      toNativeReadableGlbUri(
        'file:///data/user/0/app/files/immersive-room.glb',
        'file:///data/user/0/app/files/index.html',
      ),
    ).toBe('file:///data/user/0/app/files/immersive-room.glb');
  });

  test('rejects traversal and non-glb payloads', () => {
    expect(() =>
      toNativeReadableGlbUri('file:///data/../secret.glb', 'file:///data/index.html'),
    ).toThrow('Invalid room GLB URI');
    expect(() =>
      toNativeReadableGlbUri('file:///data/notes.txt', 'file:///data/index.html'),
    ).toThrow('Invalid room GLB URI');
  });
});

describe('glb pull loader chunk decoding', () => {
  test('computeBase64ByteLength handles padding', () => {
    expect(computeBase64ByteLength('')).toBe(0);
    expect(computeBase64ByteLength('Z2xURg==')).toBe(4); // "glTF"
    expect(computeBase64ByteLength('Z2xURg')).toBe(4);
    expect(computeBase64ByteLength(Buffer.from([1, 2, 3, 4, 5]).toString('base64'))).toBe(5);
  });

  test('decodeBase64ChunkInto writes at offset and advances', () => {
    const target = new Uint8Array(8);
    const next = decodeBase64ChunkInto(Buffer.from('glTF').toString('base64'), target, 2);
    expect(next).toBe(6);
    expect(Array.from(target.slice(2, 6))).toEqual([0x67, 0x6c, 0x54, 0x46]);
  });

  test('loadRoomGlbBuffer pulls native chunks in order and validates magic', async () => {
    const payload = new Uint8Array(64);
    payload.set([0x67, 0x6c, 0x54, 0x46], 0);
    for (let i = 4; i < payload.length; i += 1) payload[i] = i;
    const b64 = Buffer.from(payload).toString('base64');
    const chunkChars = 16;
    const reads: Array<[number, number]> = [];

    const buffer = await loadRoomGlbBuffer({
      resolvedUrl: 'file:///android_asset/www.bundle/assets/immersive-room.glb',
      pageHref: 'file:///android_asset/www.bundle/index.html',
      initNativeGlbRead: async (uri) => {
        expect(uri).toBe('asset:///www.bundle/assets/immersive-room.glb');
        return { totalChars: b64.length, totalBytes: payload.length, chunkChars };
      },
      readNativeGlbChunk: async (offset, length) => {
        reads.push([offset, length]);
        return b64.slice(offset, offset + length);
      },
    });

    expect(Buffer.compare(Buffer.from(buffer), Buffer.from(payload))).toBe(0);
    expect(reads.length).toBe(Math.ceil(b64.length / chunkChars));
    expect(reads[0]).toEqual([0, chunkChars]);
  });

  test('loadRoomGlbBuffer rejects truncated or non-glb payloads', async () => {
    const b64 = Buffer.from('not-a-model-payload!').toString('base64');
    await expect(
      loadRoomGlbBuffer({
        resolvedUrl: 'file:///data/immersive-room.glb',
        pageHref: 'file:///data/index.html',
        initNativeGlbRead: async () => ({
          totalChars: b64.length,
          totalBytes: 20,
          chunkChars: 786432,
        }),
        readNativeGlbChunk: async () => b64,
      }),
    ).rejects.toThrow('Invalid or incomplete room GLB payload');
  });

  test('loadRoomGlbBuffer fetches over http without the native reader', async () => {
    const payload = new Uint8Array([0x67, 0x6c, 0x54, 0x46, 2, 0, 0, 0, 0, 0, 0, 0]);
    const buffer = await loadRoomGlbBuffer({
      resolvedUrl: '/assets/immersive-room.glb',
      pageHref: 'http://localhost:8081/room',
      fetchImpl: async () =>
        ({ ok: true, status: 200, arrayBuffer: async () => payload.buffer }) as Response,
    });
    expect(new Uint8Array(buffer)).toEqual(payload);
  });
});

describe('darkroom lift-to-warm-light gesture math', () => {
  test('lift is clamped to upward-only travel', () => {
    expect(clampDarkroomLiftY(40)).toBe(0);
    expect(clampDarkroomLiftY(-40)).toBe(-40);
    expect(clampDarkroomLiftY(-400)).toBe(-110);
  });

  test('reveal progress reaches full positive before the lift limit', () => {
    expect(darkroomRevealForLift(0)).toBe(0);
    expect(darkroomRevealForLift(-44)).toBeCloseTo(0.5);
    expect(darkroomRevealForLift(-88)).toBe(1);
    expect(darkroomRevealForLift(-110)).toBe(1);
  });

  test('held-to-light and snap thresholds', () => {
    expect(isHeldToWarmLight(0.65)).toBe(false);
    expect(isHeldToWarmLight(0.66)).toBe(true);
    expect(shouldSnapToWarmLight(0.55)).toBe(false);
    expect(shouldSnapToWarmLight(0.56)).toBe(true);
  });
});

describe('room scene bridge contract (#127)', () => {
  test('scene pulls the model via callbacks, never via a data prop', () => {
    const scene = readApp('src/components/RoomScene3DDom.tsx');
    expect(scene).not.toContain('glbMessages');
    expect(scene).toContain('onInitGlbRead');
    expect(scene).toContain('onReadGlbChunk');
    expect(scene).toContain('loadRoomGlbBuffer');
  });

  test('host no longer preloads model chunks into state', () => {
    const host = readApp('app/room.tsx');
    expect(host).not.toContain('glbMessages');
    expect(host).not.toContain('loadRoomAssetsForBridge');
    expect(host).toContain('onInitGlbRead');
    expect(host).toContain('onReadGlbChunk');
  });

  test('host keeps HUD shortcuts and station dock', () => {
    const host = readApp('app/room.tsx');
    expect(host).toContain('accessibilityLabel="胶片暗盒"');
    expect(host).toContain('accessibilityLabel="去聊天"');
    expect(host).toContain('ROOM_STATION_ORDER');
  });

  test('darkroom sheet has the negative lift-to-light stage', () => {
    const sheet = readApp('src/components/DarkroomPrintSheet.tsx');
    expect(sheet).toContain('GestureDetector');
    expect(sheet).toContain('向上拖起底片举向暖灯');
    expect(sheet).toContain('举到暖灯下');
    expect(sheet).toContain('放回底片');
    expect(sheet).toContain('暗房安全灯显影中');
  });
});
