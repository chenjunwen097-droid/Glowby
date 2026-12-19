import { Asset } from 'expo-asset';
import { File, FileMode } from 'expo-file-system';
import { Platform } from 'react-native';
import {
  encodeBytesToGlbChunks,
  readFileInBase64Chunks,
  type BridgeGlbMessage,
} from './bridgeProtocol';
import {
  ROOM_GLB_ASSET_MODULE,
  ROOM_SKY_BOKEH_MODULE,
  ROOM_TREES_DOF_MODULE,
} from './roomAssets';

const B64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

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

export interface LoadedRoomAssets {
  glbMessages: BridgeGlbMessage[];
  skyBokehUri: string | null;
  treesDofUri: string | null;
}

function isFileUri(uri: string | null | undefined): uri is string {
  return typeof uri === 'string' && uri.startsWith('file://');
}

async function readSmallAssetAsDataUri(uri: string | null): Promise<string | null> {
  if (!uri) return null;
  if (uri.startsWith('data:')) return uri;
  try {
    if (isFileUri(uri)) {
      const b64 = await new File(uri).base64();
      return `data:image/webp;base64,${b64}`;
    }
    // Android Release APK may return a drawable/resource name without `file://`.
    // Fall back to fetch -> arrayBuffer -> base64 instead of throwing URI is not absolute.
    const resp = await fetch(uri);
    if (!resp.ok) return null;
    const bytes = new Uint8Array(await resp.arrayBuffer());
    return `data:image/webp;base64,${encodeUint8ToBase64(bytes)}`;
  } catch {
    return null;
  }
}

/**
 * Loads `immersive-room.glb` via chunked Base64 bridge (`786,432` chars max / `589,824` bytes)
 * using Expo SDK 58 `File.open(FileMode.ReadOnly)` for `file://` URIs and `fetch()` fallback
 * for Android Release resource URIs, avoiding blocked `fetch('file://')` inside Android WebView
 * and `IllegalArgumentException: URI is not absolute` on `FileSystemFile.base64()`.
 */
export async function loadRoomAssetsForBridge(transferId: string): Promise<LoadedRoomAssets> {
  const [glbAsset, skyAsset, treesAsset] = await Promise.all([
    Asset.fromModule(ROOM_GLB_ASSET_MODULE).downloadAsync(),
    Asset.fromModule(ROOM_SKY_BOKEH_MODULE).downloadAsync(),
    Asset.fromModule(ROOM_TREES_DOF_MODULE).downloadAsync(),
  ]);

  const glbMessages: BridgeGlbMessage[] = [];
  const glbUri = glbAsset.localUri ?? glbAsset.uri;
  let skyBokehUri: string | null = skyAsset.localUri ?? skyAsset.uri ?? null;
  let treesDofUri: string | null = treesAsset.localUri ?? treesAsset.uri ?? null;

  if (Platform.OS === 'web' || !isFileUri(glbUri)) {
    const resp = await fetch(glbUri);
    const bytes = new Uint8Array(await resp.arrayBuffer());
    encodeBytesToGlbChunks(bytes, transferId, encodeUint8ToBase64, (msg) => glbMessages.push(msg));
  } else {
    const file = new File(glbUri);
    const handle = file.open(FileMode.ReadOnly);
    await readFileInBase64Chunks(handle, transferId, encodeUint8ToBase64, (msg) =>
      glbMessages.push(msg),
    );
  }

  if (Platform.OS !== 'web') {
    [skyBokehUri, treesDofUri] = await Promise.all([
      readSmallAssetAsDataUri(skyBokehUri),
      readSmallAssetAsDataUri(treesDofUri),
    ]);
  }

  return {
    glbMessages,
    skyBokehUri,
    treesDofUri,
  };
}
