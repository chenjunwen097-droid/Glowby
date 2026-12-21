import { Asset } from 'expo-asset';
import { File, FileMode } from 'expo-file-system';
import { Platform } from 'react-native';
import { GLB_PULL_CHUNK_CHARS, computeBase64ByteLength, type GlbPullMeta } from './glbPullLoader';
import { ROOM_GLB_ASSET_MODULE } from './roomAssets';

const B64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
// Multiple of 3, so per-slice base64 joins without mid-stream padding.
const READ_SLICE_BYTES = 589824;

/** Hermes-safe Uint8Array -> Base64 encoder (zero Node Buffer dependency). */
export function encodeUint8ToBase64(bytes: Uint8Array): string {
  let out = '';
  const len = bytes.length;
  for (let i = 0; i < len; i += 3) {
    const a = bytes[i];
    const b = i + 1 < len ? bytes[i + 1] : 0;
    const c = i + 2 < len ? bytes[i + 2] : 0;
    const triple = (a << 16) | (b << 8) | c;
    out += B64_CHARS[(triple >> 18) & 63];
    out += B64_CHARS[(triple >> 12) & 63];
    out += i + 1 < len ? B64_CHARS[(triple >> 6) & 63] : '=';
    out += i + 2 < len ? B64_CHARS[triple & 63] : '=';
  }
  return out;
}

function isFileUri(uri: string | null | undefined): uri is string {
  return typeof uri === 'string' && uri.startsWith('file://');
}

export interface RoomGlbPullReader {
  initNativeGlbRead: (nativeUri: string) => Promise<GlbPullMeta>;
  readNativeGlbChunk: (offset: number, length: number) => Promise<string>;
  dispose: () => void;
}

/**
 * Host side of the pull-based model bridge. The scene asks for the model
 * once it mounts; the host reads the bundled `.glb` through the asset
 * system (which resolves Android resource URIs), caches it as base64 and
 * serves slices by offset. Nothing model-sized crosses the bridge during
 * ordinary re-renders, so station switches stay cheap and the scene is
 * never rebuilt under the user.
 */
export function createRoomGlbPullReader(): RoomGlbPullReader {
  let cache: string | null = null;

  const initNativeGlbRead = async (nativeUri: string): Promise<GlbPullMeta> => {
    const isAllowed =
      (nativeUri.startsWith('asset:///www.bundle/') || nativeUri.startsWith('file:///')) &&
      nativeUri.endsWith('.glb') &&
      !nativeUri.includes('..');
    if (!isAllowed) {
      throw new Error('Unsupported native GLB URI');
    }

    if (!cache) {
      const glbAsset = await Asset.fromModule(ROOM_GLB_ASSET_MODULE).downloadAsync();
      const glbUri = glbAsset.localUri ?? glbAsset.uri;
      if (Platform.OS === 'web' || !isFileUri(glbUri)) {
        const resp = await fetch(glbUri);
        const bytes = new Uint8Array(await resp.arrayBuffer());
        cache = encodeUint8ToBase64(bytes);
      } else {
        const file = new File(glbUri);
        const handle = file.open(FileMode.ReadOnly);
        try {
          const parts: string[] = [];
          for (;;) {
            const slice = await handle.readBytes(READ_SLICE_BYTES);
            if (slice.byteLength === 0) break;
            parts.push(encodeUint8ToBase64(slice));
            if (slice.byteLength < READ_SLICE_BYTES) break;
          }
          cache = parts.join('');
        } finally {
          handle.close();
        }
      }
    }

    return {
      totalChars: cache.length,
      totalBytes: computeBase64ByteLength(cache),
      chunkChars: GLB_PULL_CHUNK_CHARS,
    };
  };

  const readNativeGlbChunk = async (offset: number, length: number): Promise<string> => {
    const src = cache ?? '';
    const chunk = src.slice(offset, offset + length);
    if (offset + length >= src.length) {
      cache = null;
    }
    return chunk;
  };

  return {
    initNativeGlbRead,
    readNativeGlbChunk,
    dispose: () => {
      cache = null;
    },
  };
}
