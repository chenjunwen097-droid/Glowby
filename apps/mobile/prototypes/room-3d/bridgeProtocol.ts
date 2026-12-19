/**
 * TimeMate PROTO-02 — Portable Chunked Base64 Bridge Protocol & Room Action Mapper.
 *
 * Pure TypeScript (zero DOM / React Native / Three.js imports) so FE-11 (#20) can lift
 * this directly into `apps/mobile/src/room/` after prototype validation.
 *
 * Why 786,432 Base64 chars / 589,824 raw bytes?
 *   786,432 = 589,824 * 4 / 3 (576 KiB raw).
 *   Because 589,824 is an exact multiple of 3, every non-final Base64 chunk contains
 *   zero `=` padding characters, preventing mid-stream corruption on concatenation or
 *   per-chunk `atob()` decoding.
 */

export const GLB_BRIDGE_BASE64_CHUNK_CHARS = 786_432;
export const GLB_BRIDGE_RAW_BYTE_CHUNK = 589_824;
export const MAX_GLB_BYTES = 10 * 1024 * 1024; // 10 MiB spec.md §1.1
export const MAX_TOTAL_VRAM_MIB = 200; // <= 200 MiB spec.md §1.1
export const MAX_PHOTO_WALL_DELTA_MIB = 30; // < 30 MiB spec.md §1.1
export const PHOTO_WALL_SLOTS = 30;

export type BridgeGlbMessage =
  | {
      type: 'ROOM_GLB_INIT';
      transferId: string;
      totalBytes: number;
      totalChunks: number;
      chunkRawBytes: number;
      chunkBase64MaxChars: number;
      fnv1a32Hex: string;
    }
  | {
      type: 'ROOM_GLB_CHUNK';
      transferId: string;
      index: number;
      byteLength: number;
      base64: string;
    }
  | {
      type: 'ROOM_GLB_COMMIT';
      transferId: string;
    }
  | {
      type: 'ROOM_GLB_ABORT';
      transferId: string;
      reason: string;
    };

export type RoomActionKind =
  | 'warm_lamp'
  | 'open_darkroom'
  | 'flip_polaroid'
  | 'open_mamai'
  | 'cycle_atmosphere'
  | 'toggle_vinyl'
  | 'exit_room';

export interface RoomNodeAction {
  nodeName: string;
  action: RoomActionKind;
  slotIndex?: number;
  label: string;
}

/** Deterministic FNV-1a 32-bit checksum for fast cross-bridge binary verification. */
export function fnv1a32Hex(bytes: Uint8Array): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i += 1) {
    hash ^= bytes[i];
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

/**
 * Pure prefix matcher following `spec.md` §1.1 raycast node naming contract.
 * Also walks upward through parent group names if a child mesh lacks the prefix.
 */
export function resolveRoomNodeAction(nodeNamesChain: readonly string[]): RoomNodeAction | null {
  for (const rawName of nodeNamesChain) {
    if (!rawName) continue;

    if (
      rawName.startsWith('Hero_GooseneckLamp') ||
      rawName.startsWith('Lamp_GlowingBulbCore')
    ) {
      return { nodeName: rawName, action: 'warm_lamp', label: '书桌暖灯 · 触碰传暖' };
    }

    if (rawName.startsWith('Hero_FilmCanister') || rawName.startsWith('Darkroom_Tray')) {
      return { nodeName: rawName, action: 'open_darkroom', label: '胶片暗盒 · 暗房冲印' };
    }

    const polaroidMatch = /^(?:PolaroidPhoto|Socket_Wall_Clip)_(\d{2})$/.exec(rawName);
    if (polaroidMatch) {
      const slotIndex = Number(polaroidMatch[1]);
      if (slotIndex >= 1 && slotIndex <= PHOTO_WALL_SLOTS) {
        return {
          nodeName: rawName,
          action: 'flip_polaroid',
          slotIndex,
          label: `共享照片墙 #${polaroidMatch[1]} · 点击翻面看手记`,
        };
      }
    }

    if (rawName.startsWith('Hero_MaMai')) {
      return { nodeName: rawName, action: 'open_mamai', label: '麦麦摆件 · 跳转麦麦私聊' };
    }

    if (rawName.startsWith('Hero_VinylPlayer')) {
      return { nodeName: rawName, action: 'toggle_vinyl', label: '黑胶唱机 · 氛围切换' };
    }

    if (rawName.startsWith('WinGlass') || rawName.startsWith('WinFrame_')) {
      return { nodeName: rawName, action: 'cycle_atmosphere', label: '北向高窗 · 昼夜氛围切换' };
    }

    if (rawName.startsWith('Door_')) {
      return { nodeName: rawName, action: 'exit_room', label: '玄关房门 · 退出沉浸房间' };
    }
  }
  return null;
}

export interface AssembledGlbResult {
  transferId: string;
  buffer: ArrayBuffer;
  totalBytes: number;
  totalChunks: number;
  maxChunkChars: number;
  checksumOk: boolean;
  expectedChecksum: string;
  actualChecksum: string;
}

/**
 * Stateful receiver that validates ordering, chunk size caps, total byte length,
 * and FNV-1a checksum before returning a transferable `ArrayBuffer` for `GLTFLoader.parse`.
 */
export class ChunkedGlbAssembler {
  private transferId: string | null = null;
  private totalBytes = 0;
  private totalChunks = 0;
  private expectedChecksum = '';
  private nextIndex = 0;
  private writeOffset = 0;
  private maxChunkChars = 0;
  private target: Uint8Array | null = null;

  accept(
    msg: BridgeGlbMessage,
    decodeBase64: (b64: string) => Uint8Array,
  ): AssembledGlbResult | null {
    if (msg.type === 'ROOM_GLB_ABORT') {
      this.reset();
      return null;
    }

    if (msg.type === 'ROOM_GLB_INIT') {
      if (msg.totalBytes <= 0 || msg.totalBytes > MAX_GLB_BYTES) {
        throw new Error(`Invalid GLB size: ${msg.totalBytes} bytes`);
      }
      if (msg.chunkBase64MaxChars > GLB_BRIDGE_BASE64_CHUNK_CHARS) {
        throw new Error(`Chunk char cap exceeded: ${msg.chunkBase64MaxChars}`);
      }
      this.transferId = msg.transferId;
      this.totalBytes = msg.totalBytes;
      this.totalChunks = msg.totalChunks;
      this.expectedChecksum = msg.fnv1a32Hex;
      this.nextIndex = 0;
      this.writeOffset = 0;
      this.maxChunkChars = 0;
      this.target = new Uint8Array(msg.totalBytes);
      return null;
    }

    if (!this.target || msg.transferId !== this.transferId) {
      throw new Error(`Unexpected message ${msg.type} for transfer ${msg.transferId}`);
    }

    if (msg.type === 'ROOM_GLB_CHUNK') {
      if (msg.index !== this.nextIndex) {
        throw new Error(`Out-of-order chunk: expected ${this.nextIndex}, got ${msg.index}`);
      }
      if (msg.base64.length > GLB_BRIDGE_BASE64_CHUNK_CHARS) {
        throw new Error(`Chunk ${msg.index} exceeded ${GLB_BRIDGE_BASE64_CHUNK_CHARS} base64 chars`);
      }
      const decoded = decodeBase64(msg.base64);
      if (decoded.byteLength !== msg.byteLength) {
        throw new Error(
          `Chunk ${msg.index} length mismatch: expected ${msg.byteLength}, decoded ${decoded.byteLength}`,
        );
      }
      if (this.writeOffset + decoded.byteLength > this.totalBytes) {
        throw new Error(`Chunk ${msg.index} overflows declared totalBytes ${this.totalBytes}`);
      }
      this.target.set(decoded, this.writeOffset);
      this.writeOffset += decoded.byteLength;
      this.nextIndex += 1;
      if (msg.base64.length > this.maxChunkChars) {
        this.maxChunkChars = msg.base64.length;
      }
      return null;
    }

    // ROOM_GLB_COMMIT
    if (this.nextIndex !== this.totalChunks || this.writeOffset !== this.totalBytes) {
      throw new Error(
        `Incomplete GLB transfer: chunks ${this.nextIndex}/${this.totalChunks}, bytes ${this.writeOffset}/${this.totalBytes}`,
      );
    }

    const actualChecksum = fnv1a32Hex(this.target);
    const result: AssembledGlbResult = {
      transferId: this.transferId,
      buffer: this.target.buffer.slice(
        this.target.byteOffset,
        this.target.byteOffset + this.target.byteLength,
      ) as ArrayBuffer,
      totalBytes: this.totalBytes,
      totalChunks: this.totalChunks,
      maxChunkChars: this.maxChunkChars,
      checksumOk: actualChecksum === this.expectedChecksum,
      expectedChecksum: this.expectedChecksum,
      actualChecksum,
    };
    this.reset();
    return result;
  }

  reset(): void {
    this.transferId = null;
    this.totalBytes = 0;
    this.totalChunks = 0;
    this.expectedChecksum = '';
    this.nextIndex = 0;
    this.writeOffset = 0;
    this.maxChunkChars = 0;
    this.target = null;
  }
}

export interface TextureAllocation {
  label: string;
  width: number;
  height: number;
  count: number;
  bytesPerPixel?: number;
  mipmapped: boolean;
}

export interface VramBudgetReport {
  items: Array<{ label: string; mib: number }>;
  totalTextureMib: number;
  photoWallDeltaMib: number;
  withinTotalBudget: boolean;
  withinPhotoWallBudget: boolean;
}

export function estimateRoomVramBudget(
  allocations: readonly TextureAllocation[],
  geometryAndShadowMib = 0,
): VramBudgetReport {
  const mib = 1024 * 1024;
  let totalTexBytes = 0;
  let photoWallBytes = 0;
  const items: Array<{ label: string; mib: number }> = [];

  for (const a of allocations) {
    const bpp = a.bytesPerPixel ?? 4;
    const mipFactor = a.mipmapped ? 4 / 3 : 1;
    const bytes = a.width * a.height * bpp * mipFactor * a.count;
    totalTexBytes += bytes;
    if (a.label.toLowerCase().includes('polaroid') || a.label.toLowerCase().includes('photo')) {
      photoWallBytes += bytes;
    }
    items.push({ label: a.label, mib: Number((bytes / mib).toFixed(2)) });
  }

  if (geometryAndShadowMib > 0) {
    items.push({ label: 'geometry+shadow+bloom_buffers', mib: Number(geometryAndShadowMib.toFixed(2)) });
  }

  const totalTextureMib = Number((totalTexBytes / mib + geometryAndShadowMib).toFixed(2));
  const photoWallDeltaMib = Number((photoWallBytes / mib).toFixed(2));

  return {
    items,
    totalTextureMib,
    photoWallDeltaMib,
    withinTotalBudget: totalTextureMib <= MAX_TOTAL_VRAM_MIB,
    withinPhotoWallBudget: photoWallDeltaMib < MAX_PHOTO_WALL_DELTA_MIB,
  };
}
