/**
 * Pure domain module for the 3D Immersive Room, 30-slot shared photo wall,
 * darkroom print planning, `room.*` realtime event reduction, and lifecycle gating.
 *
 * Enforces `spec.md` §1.1, §2.3.11, §6 & PROTO-02 findings:
 * - Hard cap of 30 polaroid prints (`1..30`); never silently overwrites at 30/30.
 * - Non-destructive removal/replacement: leaves source memories, status cards, and chat photos untouched.
 * - Polaroid textures clamped to fit inside `512×384` (no mipmaps => `22.50 MiB < 30 MiB` delta).
 * - Immediate render-loop pause + single `leaveRoom()` per active session + idempotent `dispose()`.
 */

import type { RealtimeEventEnvelope, RoomAtmosphere } from '../contracts/api';
import { ROOM_ATMOSPHERE_ORDER } from '../room/roomConfig';

export const ROOM_PHOTO_WALL_LIMIT = 30;
export const POLAROID_TARGET_WIDTH = 512;
export const POLAROID_TARGET_HEIGHT = 384;
export const POLAROID_NOTE_MAX_CHARS = 120;

export function formatSlotTag(slotIndex: number): string {
  return String(slotIndex).padStart(2, '0');
}

export type DarkroomPrintSourceType = 'upload' | 'status_card' | 'memory';

export interface RoomPrintDto {
  id: string;
  slotIndex: number; // 1..30
  sourceType: DarkroomPrintSourceType;
  sourceId: string | null;
  photoUrl: string | null;
  thumbnailWidth: number;
  thumbnailHeight: number;
  note: string;
  authorId: string;
  createdAt: string;
}

export interface RoomSnapshot {
  atmosphere: RoomAtmosphere;
  prints: RoomPrintDto[];
  partnerInRoom: boolean;
  lastLampLitByUserId: string | null;
  lastLampLitAt: string | null;
}

export interface PlanPhotoWallAddInput {
  id: string;
  sourceType: DarkroomPrintSourceType;
  sourceId: string | null;
  photoUrl: string | null;
  width: number;
  height: number;
  note: string;
  authorId: string;
  createdAt?: string;
  replaceSlotIndex?: number;
}

export type PlanPhotoWallAddResult =
  | { status: 'added'; print: RoomPrintDto; nextPrints: RoomPrintDto[] }
  | {
      status: 'replaced';
      replacedPrint: RoomPrintDto;
      print: RoomPrintDto;
      nextPrints: RoomPrintDto[];
    }
  | { status: 'full_requires_choice'; existingPrints: RoomPrintDto[] };

export function createInitialRoomSnapshot(input?: {
  atmosphere?: RoomAtmosphere;
  prints?: RoomPrintDto[];
}): RoomSnapshot {
  return {
    atmosphere: input?.atmosphere ?? 'warm_lamp',
    prints: input?.prints ? sortBySlot(input.prints) : [],
    partnerInRoom: false,
    lastLampLitByUserId: null,
    lastLampLitAt: null,
  };
}

export function createDemoRoomPrints(): RoomPrintDto[] {
  const now = '2026-12-18T14:30:00.000Z';
  return [
    {
      id: 'demo-print-1',
      slotIndex: 1,
      sourceType: 'memory',
      sourceId: 'demo-mem-1',
      photoUrl: null,
      thumbnailWidth: POLAROID_TARGET_WIDTH,
      thumbnailHeight: POLAROID_TARGET_HEIGHT,
      note: '今晚窗外很安静，想和你坐在这盏灯下。',
      authorId: 'guest-sandbox',
      createdAt: now,
    },
    {
      id: 'demo-print-2',
      slotIndex: 2,
      sourceType: 'status_card',
      sourceId: 'demo-sc-2',
      photoUrl: null,
      thumbnailWidth: POLAROID_TARGET_WIDTH,
      thumbnailHeight: POLAROID_TARGET_HEIGHT,
      note: '刚泡了一杯热红茶，给你留了一半月光。',
      authorId: 'partner-demo',
      createdAt: '2026-12-18T13:10:00.000Z',
    },
    {
      id: 'demo-print-3',
      slotIndex: 5,
      sourceType: 'memory',
      sourceId: 'demo-mem-3',
      photoUrl: null,
      thumbnailWidth: POLAROID_TARGET_WIDTH,
      thumbnailHeight: POLAROID_TARGET_HEIGHT,
      note: '“能好好表达，也能安心沉默。”',
      authorId: 'guest-sandbox',
      createdAt: '2026-12-17T22:45:00.000Z',
    },
    {
      id: 'demo-print-4',
      slotIndex: 12,
      sourceType: 'upload',
      sourceId: null,
      photoUrl: null,
      thumbnailWidth: POLAROID_TARGET_WIDTH,
      thumbnailHeight: POLAROID_TARGET_HEIGHT,
      note: '下次见面一起去洗这卷 35mm 胶片。',
      authorId: 'partner-demo',
      createdAt: '2026-12-16T19:00:00.000Z',
    },
  ];
}

function sortBySlot(prints: readonly RoomPrintDto[]): RoomPrintDto[] {
  return [...prints].sort((a, b) => a.slotIndex - b.slotIndex);
}

/** Scales any input image down to fit inside `512×384` (no-mip budget = 22.50 MiB for 30 slots). */
export function clampPolaroidDimensions(
  rawWidth: number,
  rawHeight: number,
): { width: number; height: number } {
  const safeW = Math.max(1, Math.round(rawWidth));
  const safeH = Math.max(1, Math.round(rawHeight));
  const scale = Math.min(1, POLAROID_TARGET_WIDTH / safeW, POLAROID_TARGET_HEIGHT / safeH);
  return {
    width: Math.max(1, Math.round(safeW * scale)),
    height: Math.max(1, Math.round(safeH * scale)),
  };
}

function findLowestFreeSlot(prints: readonly RoomPrintDto[]): number | null {
  const used = new Set(prints.map((p) => p.slotIndex));
  for (let slot = 1; slot <= ROOM_PHOTO_WALL_LIMIT; slot += 1) {
    if (!used.has(slot)) return slot;
  }
  return null;
}

function buildPrintDto(
  slotIndex: number,
  input: PlanPhotoWallAddInput,
  dims: { width: number; height: number },
  note: string,
  createdAt: string,
): RoomPrintDto {
  return {
    id: input.id,
    slotIndex,
    sourceType: input.sourceType,
    sourceId: input.sourceId,
    photoUrl: input.photoUrl,
    thumbnailWidth: dims.width,
    thumbnailHeight: dims.height,
    note,
    authorId: input.authorId,
    createdAt,
  };
}

export function planPhotoWallAdd(
  prints: readonly RoomPrintDto[],
  input: PlanPhotoWallAddInput,
): PlanPhotoWallAddResult {
  const dims = clampPolaroidDimensions(input.width, input.height);
  const note = input.note.trim().slice(0, POLAROID_NOTE_MAX_CHARS);
  const createdAt = input.createdAt ?? new Date().toISOString();

  if (input.replaceSlotIndex !== undefined) {
    const targetIdx = prints.findIndex((p) => p.slotIndex === input.replaceSlotIndex);
    if (
      input.replaceSlotIndex < 1 ||
      input.replaceSlotIndex > ROOM_PHOTO_WALL_LIMIT ||
      targetIdx < 0
    ) {
      return { status: 'full_requires_choice', existingPrints: sortBySlot(prints) };
    }
    const replacedPrint = prints[targetIdx];
    const print = buildPrintDto(input.replaceSlotIndex, input, dims, note, createdAt);
    const nextPrints = prints.map((p, idx) => (idx === targetIdx ? print : p));
    return { status: 'replaced', replacedPrint, print, nextPrints: sortBySlot(nextPrints) };
  }

  if (prints.length >= ROOM_PHOTO_WALL_LIMIT) {
    return { status: 'full_requires_choice', existingPrints: sortBySlot(prints) };
  }

  const slotIndex = findLowestFreeSlot(prints);
  if (slotIndex === null) {
    return { status: 'full_requires_choice', existingPrints: sortBySlot(prints) };
  }

  const print = buildPrintDto(slotIndex, input, dims, note, createdAt);
  return { status: 'added', print, nextPrints: sortBySlot([...prints, print]) };
}

/**
 * Removes ONLY the polaroid entry from the shared wall.
 * Original chat messages, status cards, and common memories stay intact.
 */
export function removePhotoWallPrint(
  prints: readonly RoomPrintDto[],
  slotIndex: number,
): { removed: RoomPrintDto | null; nextPrints: RoomPrintDto[] } {
  const target = prints.find((p) => p.slotIndex === slotIndex) ?? null;
  if (!target) {
    return { removed: null, nextPrints: sortBySlot(prints) };
  }
  return {
    removed: target,
    nextPrints: sortBySlot(prints.filter((p) => p.slotIndex !== slotIndex)),
  };
}

export function applyRoomRealtimeEvent(
  snapshot: RoomSnapshot,
  event: RealtimeEventEnvelope<unknown>,
): RoomSnapshot {
  const payload = (event.payload ?? {}) as Record<string, unknown>;
  switch (event.type) {
    case 'room.copresence':
      return {
        ...snapshot,
        partnerInRoom: Boolean(payload.partnerInRoom),
      };
    case 'room.atmosphere_updated': {
      const atmosphere = payload.atmosphere;
      if (
        typeof atmosphere === 'string' &&
        (ROOM_ATMOSPHERE_ORDER as readonly string[]).includes(atmosphere)
      ) {
        return { ...snapshot, atmosphere: atmosphere as RoomAtmosphere };
      }
      return snapshot;
    }
    case 'room.lamp_resonance':
      return {
        ...snapshot,
        lastLampLitByUserId: typeof payload.byUserId === 'string' ? payload.byUserId : null,
        lastLampLitAt: typeof payload.at === 'string' ? payload.at : event.timestamp,
      };
    case 'room.print_added': {
      const print = payload.print as RoomPrintDto | undefined;
      if (!print || typeof print.slotIndex !== 'number') return snapshot;
      const withoutSlot = snapshot.prints.filter((p) => p.slotIndex !== print.slotIndex);
      return { ...snapshot, prints: sortBySlot([...withoutSlot, print]) };
    }
    case 'room.print_removed': {
      const slotIndex = payload.slotIndex;
      if (typeof slotIndex !== 'number') return snapshot;
      return {
        ...snapshot,
        prints: removePhotoWallPrint(snapshot.prints, slotIndex).nextPrints,
      };
    }
    default:
      return snapshot;
  }
}

export interface RoomLifecycleHooks {
  initialAppState?: string;
  onPause: () => void;
  onResume: () => void;
  onLeaveRoom: () => void;
  onDispose: () => void;
}

/**
 * Guarantees immediate render-loop pause, single `leaveRoom()` per active session,
 * and idempotent `dispose()` on focus loss, backgrounding, or unmount (`spec.md` §1.1).
 */
export function createRoomLifecycleController(hooks: RoomLifecycleHooks) {
  let focused = false;
  let appActive = (hooks.initialAppState ?? 'active') === 'active';
  let running = false;
  let disposed = false;

  const sync = () => {
    if (disposed) return;
    const shouldRun = focused && appActive;
    if (shouldRun && !running) {
      running = true;
      hooks.onResume();
    } else if (!shouldRun && running) {
      running = false;
      hooks.onPause();
      hooks.onLeaveRoom();
    }
  };

  return {
    onFocus() {
      focused = true;
      sync();
    },
    onBlur() {
      focused = false;
      sync();
    },
    onAppStateChange(state: string) {
      appActive = state === 'active';
      sync();
    },
    dispose() {
      if (disposed) return;
      if (running) {
        running = false;
        hooks.onPause();
        hooks.onLeaveRoom();
      }
      disposed = true;
      hooks.onDispose();
    },
  };
}
