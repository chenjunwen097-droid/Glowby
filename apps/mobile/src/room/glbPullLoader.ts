/**
 * Pull-based room model loading for the DOM scene.
 *
 * The scene receives only scalar props plus two async read callbacks; it
 * asks the host for the model in base64 chunks when it mounts. Passing the
 * whole model as a data prop instead would re-serialize megabytes across
 * the bridge on every host re-render and rebuild the renderer whenever the
 * array identity changed, which showed up as lag and a black scene on
 * station switches.
 */

export const GLB_PULL_CHUNK_CHARS = 786432;

export interface GlbPullMeta {
  totalChars: number;
  totalBytes: number;
  chunkChars: number;
}

/**
 * Resolves a bundled `.glb` URL against the current page location and
 * converts local `file://` / Android `file:///android_asset/` URLs into a
 * URI readable by the native file system, or returns `null` when standard
 * `fetch` over HTTP(S) should be used.
 */
export function toNativeReadableGlbUri(
  resolvedGlbUrl: string,
  pageLocationHref: string,
): string | null {
  try {
    if (decodeURIComponent(resolvedGlbUrl).split(/[\\/]/).includes('..')) {
      throw new Error('Invalid room GLB URI');
    }
  } catch {
    throw new Error('Invalid room GLB URI');
  }

  const fullUrl = new URL(resolvedGlbUrl, pageLocationHref).href;
  const cleanUrl = fullUrl.split('#')[0].split('?')[0];

  if (cleanUrl.startsWith('http://') || cleanUrl.startsWith('https://')) {
    return null;
  }

  let decodedPath = cleanUrl;
  try {
    decodedPath = decodeURIComponent(cleanUrl);
  } catch {
    throw new Error('Invalid room GLB URI');
  }

  const normalizedSegments = decodedPath.split(/[\\/]/);
  if (normalizedSegments.includes('..') || !cleanUrl.toLowerCase().endsWith('.glb')) {
    throw new Error('Invalid room GLB URI');
  }

  if (cleanUrl.startsWith('file:///android_asset/')) {
    const subpath = cleanUrl.slice('file:///android_asset/'.length).replace(/^\/+/, '');
    return `asset:///${subpath}`;
  }

  if (cleanUrl.startsWith('file:///') || cleanUrl.startsWith('asset:///')) {
    return cleanUrl;
  }

  return null;
}

/** Computes exact decoded byte length from a base64 string. */
export function computeBase64ByteLength(base64: string): number {
  const trimmed = base64.trim();
  if (trimmed.length === 0) return 0;
  let padding = 0;
  if (trimmed.endsWith('==')) padding = 2;
  else if (trimmed.endsWith('=')) padding = 1;
  return Math.floor((trimmed.length * 3) / 4) - padding;
}

const BASE64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/** Decodes a base64 chunk into `target` starting at `writeOffset`; returns the next offset. */
export function decodeBase64ChunkInto(
  chunk: string,
  target: Uint8Array,
  writeOffset: number,
): number {
  if (!chunk) return writeOffset;

  if (typeof globalThis.atob === 'function') {
    const bin = globalThis.atob(chunk);
    for (let i = 0; i < bin.length; i += 1) {
      target[writeOffset + i] = bin.charCodeAt(i);
    }
    return writeOffset + bin.length;
  }

  let outPos = writeOffset;
  let buffer = 0;
  let bits = 0;
  for (let i = 0; i < chunk.length; i += 1) {
    const ch = chunk[i];
    if (ch === '=') break;
    const val = BASE64_ALPHABET.indexOf(ch);
    if (val === -1) continue;
    buffer = (buffer << 6) | val;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      target[outPos] = (buffer >> bits) & 0xff;
      outPos += 1;
    }
  }
  return outPos;
}

export interface LoadRoomGlbBufferParams {
  resolvedUrl: string;
  pageHref: string;
  fetchImpl?: typeof fetch;
  initNativeGlbRead?: (nativeUri: string) => Promise<GlbPullMeta>;
  readNativeGlbChunk?: (offset: number, length: number) => Promise<string>;
}

/**
 * Loads the room `.glb` binary as an `ArrayBuffer`, routing `file://` and
 * `file:///android_asset/` URLs through the native chunk reader so the
 * Android WebView `fetch()` restriction on `file://` is bypassed.
 */
export async function loadRoomGlbBuffer(
  params: LoadRoomGlbBufferParams,
): Promise<ArrayBuffer> {
  const nativeUri = toNativeReadableGlbUri(params.resolvedUrl, params.pageHref);

  if (nativeUri === null) {
    const fetchFn = params.fetchImpl ?? fetch;
    const targetUrl = new URL(params.resolvedUrl, params.pageHref).href;
    const res = await fetchFn(targetUrl);
    if (!res.ok) {
      throw new Error(`Failed to fetch room GLB: ${res.status}`);
    }
    return res.arrayBuffer();
  }

  if (!params.initNativeGlbRead || !params.readNativeGlbChunk) {
    throw new Error('Native GLB reader bridge is unavailable');
  }

  const meta = await params.initNativeGlbRead(nativeUri);
  const out = new Uint8Array(meta.totalBytes);
  let writePos = 0;

  for (let offset = 0; offset < meta.totalChars; offset += meta.chunkChars) {
    const chunk = await params.readNativeGlbChunk(offset, meta.chunkChars);
    writePos = decodeBase64ChunkInto(chunk, out, writePos);
  }

  if (
    writePos !== meta.totalBytes ||
    out.byteLength < 12 ||
    out[0] !== 0x67 ||
    out[1] !== 0x6c ||
    out[2] !== 0x54 ||
    out[3] !== 0x46
  ) {
    throw new Error('Invalid or incomplete room GLB payload');
  }

  return out.buffer;
}
