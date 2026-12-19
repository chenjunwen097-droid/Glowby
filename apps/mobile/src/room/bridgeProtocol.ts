/**
 * Chunked Base64 Bridge protocol, VRAM budget estimator, and spec §1.1 raycast mapper.
 * Promoted from PROTO-02 (`prototype/room-3d@3007a16`).
 *
 * Pure TypeScript (zero DOM / React Native / Three.js imports) so both native host
 * and `'use dom'` WebGL2 scene share one single source of truth.
 */

export const GLB_BRIDGE_BASE64_CHUNK_CHARS = 786_432;
export const GLB_BRIDGE_RAW_BYTE_CHUNK = 589_824; // 786,432 * 3 / 4 (multiple of 3 => zero mid-stream '=')
/** Raised to 20 MiB to accommodate lossless 15–20 MiB room GLBs without stripping UVs/textures. */
export const MAX_GLB_BYTES = 20 * 1024 * 1024;
export const MAX_TOTAL_VRAM_MIB = 200;
export const MAX_PHOTO_WALL_DELTA_MIB = 30;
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

export type RoomStationHint =
  | 'center'
  | 'desk'
  | 'bookshelf'
  | 'photowall'
  | 'sofa'
  | 'bed'
  | 'door';

export type RoomActionKind =
  | 'warm_lamp'
  | 'open_darkroom'
  | 'flip_polaroid'
  | 'open_mamai'
  | 'cycle_atmosphere'
  | 'focus_station'
  | 'exit_room';

export interface RoomNodeAction {
  nodeName: string;
  action: RoomActionKind;
  slotIndex?: number;
  stationId?: RoomStationHint;
  label: string;
}

export interface BinaryReadHandle {
  size: number | null;
  readBytes(length: number): Promise<Uint8Array>;
  close(): void;
}

const FNV1A_OFFSET_BASIS = 0x811c9dc5;

function fnv1a32Update(hash: number, bytes: Uint8Array): number {
  let h = hash;
  for (let i = 0; i < bytes.length; i += 1) {
    h ^= bytes[i];
    h = Math.imul(h, 0x01000193);
  }
  return h;
}

function finalizeFnv1a32Hex(hash: number): string {
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export function fnv1a32Hex(bytes: Uint8Array): string {
  return finalizeFnv1a32Hex(fnv1a32Update(FNV1A_OFFSET_BASIS, bytes));
}

export function encodeBytesToGlbChunks(
  bytes: Uint8Array,
  transferId: string,
  encodeBase64: (slice: Uint8Array) => string,
  emit: (message: BridgeGlbMessage) => void,
): void {
  if (bytes.byteLength <= 0 || bytes.byteLength > MAX_GLB_BYTES) {
    throw new Error(`Invalid GLB size: ${bytes.byteLength} bytes`);
  }
  const totalChunks = Math.ceil(bytes.byteLength / GLB_BRIDGE_RAW_BYTE_CHUNK);
  emit({
    type: 'ROOM_GLB_INIT',
    transferId,
    totalBytes: bytes.byteLength,
    totalChunks,
    chunkRawBytes: GLB_BRIDGE_RAW_BYTE_CHUNK,
    chunkBase64MaxChars: GLB_BRIDGE_BASE64_CHUNK_CHARS,
    fnv1a32Hex: fnv1a32Hex(bytes),
  });

  for (let index = 0; index < totalChunks; index += 1) {
    const start = index * GLB_BRIDGE_RAW_BYTE_CHUNK;
    const slice = bytes.subarray(
      start,
      Math.min(bytes.byteLength, start + GLB_BRIDGE_RAW_BYTE_CHUNK),
    );
    const base64 = encodeBase64(slice);
    if (base64.length > GLB_BRIDGE_BASE64_CHUNK_CHARS) {
      throw new Error(`Chunk ${index} exceeded ${GLB_BRIDGE_BASE64_CHUNK_CHARS} Base64 chars`);
    }
    emit({
      type: 'ROOM_GLB_CHUNK',
      transferId,
      index,
      byteLength: slice.byteLength,
      base64,
    });
  }

  emit({ type: 'ROOM_GLB_COMMIT', transferId });
}

/**
 * Streams a local GLB using Expo SDK 58 `File.open(FileMode.ReadOnly)` handle semantics.
 * Always closes the handle in `finally` to prevent leaking Android file descriptors.
 */
export async function readFileInBase64Chunks(
  handle: BinaryReadHandle,
  transferId: string,
  encodeBase64: (slice: Uint8Array) => string,
  emit: (message: BridgeGlbMessage) => void,
): Promise<void> {
  try {
    const totalBytes = handle.size ?? 0;
    if (totalBytes <= 0 || totalBytes > MAX_GLB_BYTES) {
      throw new Error(`Invalid GLB size: ${totalBytes} bytes`);
    }
    const totalChunks = Math.ceil(totalBytes / GLB_BRIDGE_RAW_BYTE_CHUNK);
    let hash = FNV1A_OFFSET_BASIS;
    const chunks: Array<{ index: number; byteLength: number; base64: string }> = [];
    let index = 0;

    while (true) {
      const slice = await handle.readBytes(GLB_BRIDGE_RAW_BYTE_CHUNK);
      if (slice.byteLength === 0) {
        break;
      }
      hash = fnv1a32Update(hash, slice);
      chunks.push({
        index,
        byteLength: slice.byteLength,
        base64: encodeBase64(slice),
      });
      index += 1;
    }

    emit({
      type: 'ROOM_GLB_INIT',
      transferId,
      totalBytes,
      totalChunks,
      chunkRawBytes: GLB_BRIDGE_RAW_BYTE_CHUNK,
      chunkBase64MaxChars: GLB_BRIDGE_BASE64_CHUNK_CHARS,
      fnv1a32Hex: finalizeFnv1a32Hex(hash),
    });
    for (const chunk of chunks) {
      emit({ type: 'ROOM_GLB_CHUNK', transferId, ...chunk });
    }
    emit({ type: 'ROOM_GLB_COMMIT', transferId });
  } finally {
    handle.close();
  }
}

/**
 * Raycast mapping for the room model: exact `TM_Hit_01..08` proxy names win
 * first, then named-prop prefixes. Every action carries the station the
 * camera glides to, so a first tap from elsewhere walks closer and a tap
 * already at that station triggers the action itself.
 */
const TM_HIT_PROXY_ACTIONS: Readonly<
  Record<
    string,
    {
      action: RoomActionKind;
      stationId: RoomStationHint;
      label: string;
    }
  >
> = {
  TM_Hit_01: { action: 'focus_station', stationId: 'sofa', label: '沙发小猫' },
  TM_Hit_02: { action: 'warm_lamp', stationId: 'desk', label: '书桌暖灯 · 触碰传暖' },
  TM_Hit_03: { action: 'cycle_atmosphere', stationId: 'desk', label: '窗户与唱片机 · 昼夜氛围切换' },
  TM_Hit_04: { action: 'open_mamai', stationId: 'bookshelf', label: '麦麦摆件 · 聊聊心事' },
  TM_Hit_05: { action: 'open_darkroom', stationId: 'desk', label: '胶片暗盒 · 暗房冲印' },
  TM_Hit_06: { action: 'focus_station', stationId: 'desk', label: '书桌' },
  TM_Hit_07: { action: 'focus_station', stationId: 'sofa', label: '布艺沙发' },
  TM_Hit_08: { action: 'focus_station', stationId: 'bed', label: '休憩床铺' },
};

const PREFIX_ACTIONS: ReadonlyArray<{
  prefixes: readonly string[];
  action: RoomActionKind;
  stationId: RoomStationHint;
  label: string;
}> = [
  {
    prefixes: ['Hero_GooseneckLamp', 'Hero_AI02_GooseneckLamp', 'Lamp_GlowingBulbCore'],
    action: 'warm_lamp',
    stationId: 'desk',
    label: '书桌暖灯 · 触碰传暖',
  },
  {
    prefixes: ['Hero_FilmCanister', 'Hero_AI05_FilmCanister'],
    action: 'open_darkroom',
    stationId: 'desk',
    label: '胶片暗盒 · 暗房冲印',
  },
  {
    prefixes: ['Hero_MaMai', 'Hero_AI04_MaMai'],
    action: 'open_mamai',
    stationId: 'bookshelf',
    label: '麦麦摆件 · 聊聊心事',
  },
  {
    prefixes: [
      'WinGlass',
      'WinFrame_',
      'WinMullion_',
      'Outside_NightBackdrop',
      'Outside_TreeCanopyArc',
      'Hero_VinylPlayer',
      'Hero_AI03_VinylPlayer',
    ],
    action: 'cycle_atmosphere',
    stationId: 'desk',
    label: '窗户与唱片机 · 昼夜氛围切换',
  },
  {
    prefixes: ['Door_', 'DoorFrame_', 'DoorMold_', 'DoorField_'],
    action: 'exit_room',
    stationId: 'door',
    label: '玄关房门 · 离开房间',
  },
  {
    prefixes: ['Darkroom_', 'LIB04_', 'Deco_TwineGarlands'],
    action: 'open_darkroom',
    stationId: 'photowall',
    label: '暗房台 · 胶片冲印',
  },
  {
    prefixes: ['Hero_AI01_SleepingCat', 'LIB01_', 'LIB03_'],
    action: 'focus_station',
    stationId: 'sofa',
    label: '沙发与小猫',
  },
  {
    prefixes: ['LIB02_', 'Bedside_WallSconce', 'Nightstand_'],
    action: 'focus_station',
    stationId: 'bed',
    label: '休憩床铺',
  },
  {
    prefixes: ['Deco_BookshelfBooks', 'LIB05_', 'Bookshelf_', 'Shelf_'],
    action: 'focus_station',
    stationId: 'bookshelf',
    label: '胡桃木书架',
  },
  {
    prefixes: ['Desk_', 'Diary_'],
    action: 'focus_station',
    stationId: 'desk',
    label: '窗前书桌',
  },
];

export function resolveRoomNodeAction(nodeNamesChain: readonly string[]): RoomNodeAction | null {
  for (const rawName of nodeNamesChain) {
    if (!rawName) continue;

    const tmHit = TM_HIT_PROXY_ACTIONS[rawName];
    if (tmHit) {
      return {
        nodeName: rawName,
        action: tmHit.action,
        ...(tmHit.stationId ? { stationId: tmHit.stationId } : {}),
        label: tmHit.label,
      };
    }

    const polaroidMatch = /^(?:PolaroidPhoto|PolaroidCard|Socket_Wall_Clip)_(\d{2})$/.exec(rawName);
    if (polaroidMatch) {
      const slotIndex = Number(polaroidMatch[1]);
      if (slotIndex >= 1 && slotIndex <= PHOTO_WALL_SLOTS) {
        return {
          nodeName: rawName,
          action: 'flip_polaroid',
          slotIndex,
          stationId: 'photowall',
          label: `共享照片墙 #${polaroidMatch[1]} · 点击翻面看手记`,
        };
      }
    }

    for (const rule of PREFIX_ACTIONS) {
      if (rule.prefixes.some((p) => rawName.startsWith(p))) {
        return {
          nodeName: rawName,
          action: rule.action,
          ...(rule.stationId ? { stationId: rule.stationId } : {}),
          label: rule.label,
        };
      }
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
        throw new Error(`Chunk ${msg.index} exceeded ${GLB_BRIDGE_BASE64_CHUNK_CHARS} Base64 chars`);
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
    items.push({
      label: 'geometry+shadow+bloom_buffers',
      mib: Number(geometryAndShadowMib.toFixed(2)),
    });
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
