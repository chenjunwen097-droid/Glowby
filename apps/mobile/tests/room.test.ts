import { statSync } from 'fs';
import { join } from 'path';
import { describe, expect, test } from '@jest/globals';
import {
  ChunkedGlbAssembler,
  GLB_BRIDGE_BASE64_CHUNK_CHARS,
  GLB_BRIDGE_RAW_BYTE_CHUNK,
  MAX_GLB_BYTES,
  encodeBytesToGlbChunks,
  estimateRoomVramBudget,
  readFileInBase64Chunks,
  resolveRoomNodeAction,
  type BridgeGlbMessage,
} from '../src/room/bridgeProtocol';

const encodeBase64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64');
const decodeBase64 = (b64: string) => new Uint8Array(Buffer.from(b64, 'base64'));

describe('room bridgeProtocol', () => {
  test('chunks multi-megabyte GLB into 589,824-byte / 786,432-char frames with zero mid-stream padding', () => {
    const size = GLB_BRIDGE_RAW_BYTE_CHUNK * 3 + 12345;
    const input = new Uint8Array(size);
    for (let i = 0; i < size; i += 1) {
      input[i] = (i * 37 + 11) & 0xff;
    }

    const messages: BridgeGlbMessage[] = [];
    encodeBytesToGlbChunks(input, 't-1', encodeBase64, (m) => messages.push(m));

    const chunkMsgs = messages.filter(
      (m): m is Extract<BridgeGlbMessage, { type: 'ROOM_GLB_CHUNK' }> => m.type === 'ROOM_GLB_CHUNK',
    );
    expect(chunkMsgs).toHaveLength(4);
    expect(chunkMsgs[0].base64.length).toBe(GLB_BRIDGE_BASE64_CHUNK_CHARS);
    expect(chunkMsgs[0].base64.includes('=')).toBe(false);
    expect(chunkMsgs[1].base64.includes('=')).toBe(false);
    expect(chunkMsgs[2].base64.includes('=')).toBe(false);

    const assembler = new ChunkedGlbAssembler();
    let result = null;
    for (const msg of messages) {
      result = assembler.accept(msg, decodeBase64) ?? result;
    }
    expect(result).not.toBeNull();
    expect(result!.checksumOk).toBe(true);
    expect(result!.totalBytes).toBe(size);
    expect(result!.totalChunks).toBe(4);
    expect(result!.maxChunkChars).toBe(GLB_BRIDGE_BASE64_CHUNK_CHARS);
    expect(Buffer.compare(Buffer.from(result!.buffer), Buffer.from(input))).toBe(0);
  });

  test('rejects out-of-order chunk messages', () => {
    const assembler = new ChunkedGlbAssembler();
    assembler.accept(
      {
        type: 'ROOM_GLB_INIT',
        transferId: 'bad-order',
        totalBytes: 6,
        totalChunks: 2,
        chunkRawBytes: 3,
        chunkBase64MaxChars: 4,
        fnv1a32Hex: '00000000',
      },
      decodeBase64,
    );
    expect(() =>
      assembler.accept(
        {
          type: 'ROOM_GLB_CHUNK',
          transferId: 'bad-order',
          index: 1,
          byteLength: 3,
          base64: 'AAAA',
        },
        decodeBase64,
      ),
    ).toThrow(/Out-of-order/i);
  });

  test('readFileInBase64Chunks always closes the SDK 58 FileHandle even on read failure', async () => {
    let closed = false;
    const handle = {
      size: 100,
      async readBytes() {
        throw new Error('disk boom');
      },
      close() {
        closed = true;
      },
    };
    await expect(
      readFileInBase64Chunks(handle, 't-err', encodeBase64, () => {}),
    ).rejects.toThrow('disk boom');
    expect(closed).toBe(true);
  });

  test('allows lossless 15-20 MiB GLBs and rejects payloads over MAX_GLB_BYTES', () => {
    expect(MAX_GLB_BYTES).toBe(20 * 1024 * 1024);
    const glbPath = join(__dirname, '..', 'assets', 'room', 'immersive-room.glb');
    const glbSize = statSync(glbPath).size;
    expect(glbSize).toBeGreaterThan(0);
    expect(glbSize).toBeLessThanOrEqual(MAX_GLB_BYTES);

    const assembler = new ChunkedGlbAssembler();
    expect(() =>
      assembler.accept(
        {
          type: 'ROOM_GLB_INIT',
          transferId: 'ok-18m',
          totalBytes: 18 * 1024 * 1024,
          totalChunks: 32,
          chunkRawBytes: GLB_BRIDGE_RAW_BYTE_CHUNK,
          chunkBase64MaxChars: GLB_BRIDGE_BASE64_CHUNK_CHARS,
          fnv1a32Hex: '00000000',
        },
        decodeBase64,
      ),
    ).not.toThrow();

    expect(() =>
      assembler.accept(
        {
          type: 'ROOM_GLB_INIT',
          transferId: 'too-big',
          totalBytes: MAX_GLB_BYTES + 1,
          totalChunks: 36,
          chunkRawBytes: GLB_BRIDGE_RAW_BYTE_CHUNK,
          chunkBase64MaxChars: GLB_BRIDGE_BASE64_CHUNK_CHARS,
          fnv1a32Hex: '00000000',
        },
        decodeBase64,
      ),
    ).toThrow(/Invalid GLB size/i);
  });

  test('maps every TM_Hit_01..08 proxy and R2 node alias to room actions', () => {
    expect(resolveRoomNodeAction(['TM_Hit_01'])).toMatchObject({
      action: 'focus_station',
      stationId: 'sofa',
    });
    expect(resolveRoomNodeAction(['TM_Hit_02'])?.action).toBe('warm_lamp');
    expect(resolveRoomNodeAction(['TM_Hit_03'])?.action).toBe('cycle_atmosphere');
    expect(resolveRoomNodeAction(['TM_Hit_04'])?.action).toBe('open_mamai');
    expect(resolveRoomNodeAction(['TM_Hit_05'])?.action).toBe('open_darkroom');
    expect(resolveRoomNodeAction(['TM_Hit_06'])).toMatchObject({
      action: 'focus_station',
      stationId: 'desk',
    });
    expect(resolveRoomNodeAction(['TM_Hit_07'])).toMatchObject({
      action: 'focus_station',
      stationId: 'sofa',
    });
    expect(resolveRoomNodeAction(['TM_Hit_08'])).toMatchObject({
      action: 'focus_station',
      stationId: 'bed',
    });
    expect(resolveRoomNodeAction(['Hero_AI01_SleepingCat'])).toMatchObject({
      action: 'focus_station',
      stationId: 'sofa',
    });
    expect(resolveRoomNodeAction(['Diary_Cover'])).toMatchObject({
      action: 'focus_station',
      stationId: 'desk',
    });
    expect(resolveRoomNodeAction(['LIB01_FabricSofaBlanket'])).toMatchObject({
      action: 'focus_station',
      stationId: 'sofa',
    });
    expect(resolveRoomNodeAction(['LIB02_AI_NeutralBed'])).toMatchObject({
      action: 'focus_station',
      stationId: 'bed',
    });
    expect(resolveRoomNodeAction(['WinGlass'])?.action).toBe('cycle_atmosphere');
    expect(resolveRoomNodeAction(['Door_HandleLever'])?.action).toBe('exit_room');
  });

  test('maps every spec §1.1 node prefix and polaroid slot 01..30 to room actions', () => {
    expect(resolveRoomNodeAction(['Hero_GooseneckLamp_Shade'])?.action).toBe('warm_lamp');
    expect(resolveRoomNodeAction(['Lamp_GlowingBulbCore'])?.action).toBe('warm_lamp');
    expect(resolveRoomNodeAction(['Hero_FilmCanister_Body'])?.action).toBe('open_darkroom');
    expect(resolveRoomNodeAction(['PolaroidPhoto_05_Front', 'PolaroidPhoto_05'])).toMatchObject({
      action: 'flip_polaroid',
      slotIndex: 5,
    });
    expect(resolveRoomNodeAction(['Socket_Wall_Clip_30'])).toMatchObject({
      action: 'flip_polaroid',
      slotIndex: 30,
    });
    expect(resolveRoomNodeAction(['PolaroidPhoto_31'])).toBeNull();
    expect(resolveRoomNodeAction(['Hero_MaMai_Head'])?.action).toBe('open_mamai');
    expect(resolveRoomNodeAction(['Hero_VinylPlayer_Platter'])?.action).toBe('cycle_atmosphere');
    expect(resolveRoomNodeAction(['WinGlass_Main'])?.action).toBe('cycle_atmosphere');
    expect(resolveRoomNodeAction(['Door_Entry'])?.action).toBe('exit_room');
    expect(resolveRoomNodeAction(['Struct_Floor'])).toBeNull();
  });

  test('VRAM estimator flags 512x512 mipmapped photo wall over 30 MiB and passes 512x384 no-mip', () => {
    const over = estimateRoomVramBudget(
      [{ label: 'polaroid_fronts', width: 512, height: 512, count: 30, mipmapped: true }],
      29.8,
    );
    expect(over.photoWallDeltaMib).toBe(40);
    expect(over.withinPhotoWallBudget).toBe(false);

    const validated = estimateRoomVramBudget(
      [
        { label: 'window_layers', width: 1024, height: 1024, count: 2, mipmapped: true },
        { label: 'hero_glb_textures', width: 1024, height: 1024, count: 12, mipmapped: true },
        { label: 'polaroid_fronts_4x3', width: 512, height: 384, count: 30, mipmapped: false },
        { label: 'polaroid_active_back', width: 512, height: 384, count: 1, mipmapped: false },
      ],
      19.1,
    );
    expect(validated.photoWallDeltaMib).toBe(23.25);
    expect(validated.withinPhotoWallBudget).toBe(true);
    expect(validated.withinTotalBudget).toBe(true);
  });
});

import {
  POLAROID_TARGET_HEIGHT,
  POLAROID_TARGET_WIDTH,
  ROOM_PHOTO_WALL_LIMIT,
  applyRoomRealtimeEvent,
  clampPolaroidDimensions,
  createInitialRoomSnapshot,
  createRoomLifecycleController,
  planPhotoWallAdd,
  removePhotoWallPrint,
  type RoomPrintDto,
} from '../src/state/room';

describe('room state & 30-slot photo wall', () => {
  const makePrint = (slotIndex: number): RoomPrintDto => ({
    id: `print-${slotIndex}`,
    slotIndex,
    sourceType: 'memory',
    sourceId: `mem-${slotIndex}`,
    photoUrl: `https://media.example/${slotIndex}.webp`,
    thumbnailWidth: 512,
    thumbnailHeight: 384,
    note: `第 ${slotIndex} 张`,
    authorId: 'u1',
    createdAt: '2026-12-19T02:00:00.000Z',
  });

  test('blocks silent overwrite when wall hits 30/30 and supports explicit replacement', () => {
    const fullWall = Array.from({ length: ROOM_PHOTO_WALL_LIMIT }, (_, i) => makePrint(i + 1));
    const blocked = planPhotoWallAdd(fullWall, {
      id: 'print-new',
      sourceType: 'upload',
      sourceId: null,
      photoUrl: 'https://media.example/new.webp',
      width: 2048,
      height: 1536,
      note: '想挂上去的新拍立得',
      authorId: 'u1',
    });
    expect(blocked.status).toBe('full_requires_choice');
    if (blocked.status === 'full_requires_choice') {
      expect(blocked.existingPrints).toHaveLength(30);
    }

    const replaced = planPhotoWallAdd(fullWall, {
      id: 'print-new',
      sourceType: 'status_card',
      sourceId: 'sc-99',
      photoUrl: 'https://media.example/new.webp',
      width: 2048,
      height: 1536,
      note: '替换第 7 号位',
      authorId: 'u1',
      replaceSlotIndex: 7,
    });
    expect(replaced.status).toBe('replaced');
    if (replaced.status === 'replaced') {
      expect(replaced.replacedPrint.sourceId).toBe('mem-7');
      expect(replaced.print.slotIndex).toBe(7);
      expect(replaced.print.thumbnailWidth).toBe(POLAROID_TARGET_WIDTH);
      expect(replaced.print.thumbnailHeight).toBe(POLAROID_TARGET_HEIGHT);
      expect(replaced.nextPrints).toHaveLength(30);
    }
  });

  test('removes only the wall print and reuses the freed lowest slot index', () => {
    const prints = [makePrint(1), makePrint(2), makePrint(3)];
    const removed = removePhotoWallPrint(prints, 2);
    expect(removed.removed?.slotIndex).toBe(2);
    expect(removed.nextPrints.map((p) => p.slotIndex)).toEqual([1, 3]);

    const added = planPhotoWallAdd(removed.nextPrints, {
      id: 'print-reused',
      sourceType: 'memory',
      sourceId: 'mem-100',
      photoUrl: null,
      width: 800,
      height: 800,
      note: '重新挂上 2 号夹子',
      authorId: 'u2',
    });
    expect(added.status).toBe('added');
    if (added.status === 'added') {
      expect(added.print.slotIndex).toBe(2);
    }
  });

  test('clamps polaroid texture dimensions to fit inside 512x384 preserving aspect ratio', () => {
    expect(clampPolaroidDimensions(4000, 3000)).toEqual({ width: 512, height: 384 });
    expect(clampPolaroidDimensions(1000, 2000)).toEqual({ width: 192, height: 384 });
    expect(clampPolaroidDimensions(320, 240)).toEqual({ width: 320, height: 240 });
  });

  test('applies room.* realtime events cleanly', () => {
    const snap = createInitialRoomSnapshot({ atmosphere: 'warm_lamp', prints: [] });
    const withPartner = applyRoomRealtimeEvent(snap, {
      seq: 1,
      type: 'room.copresence',
      coupleId: 'c1',
      timestamp: '2026-12-19T02:01:00.000Z',
      payload: { partnerInRoom: true },
    });
    expect(withPartner.partnerInRoom).toBe(true);

    const withAtmo = applyRoomRealtimeEvent(withPartner, {
      seq: 2,
      type: 'room.atmosphere_updated',
      coupleId: 'c1',
      timestamp: '2026-12-19T02:02:00.000Z',
      payload: { atmosphere: 'rainy_night' },
    });
    expect(withAtmo.atmosphere).toBe('rainy_night');

    const withLamp = applyRoomRealtimeEvent(withAtmo, {
      seq: 3,
      type: 'room.lamp_resonance',
      coupleId: 'c1',
      timestamp: '2026-12-19T02:03:00.000Z',
      payload: { byUserId: 'partner-1', at: '2026-12-19T02:03:00.000Z' },
    });
    expect(withLamp.lastLampLitByUserId).toBe('partner-1');

    const p1 = makePrint(1);
    const withAdded = applyRoomRealtimeEvent(withLamp, {
      seq: 4,
      type: 'room.print_added',
      coupleId: 'c1',
      timestamp: '2026-12-19T02:04:00.000Z',
      payload: { print: p1 },
    });
    expect(withAdded.prints).toHaveLength(1);

    const withRemoved = applyRoomRealtimeEvent(withAdded, {
      seq: 5,
      type: 'room.print_removed',
      coupleId: 'c1',
      timestamp: '2026-12-19T02:05:00.000Z',
      payload: { slotIndex: 1 },
    });
    expect(withRemoved.prints).toHaveLength(0);
  });

  test('lifecycle controller pauses immediately, notifies leaveRoom once per session, and disposes idempotently', () => {
    const calls: string[] = [];
    const ctrl = createRoomLifecycleController({
      onPause: () => calls.push('pause'),
      onResume: () => calls.push('resume'),
      onLeaveRoom: () => calls.push('leave'),
      onDispose: () => calls.push('dispose'),
    });

    ctrl.onFocus();
    ctrl.onBlur();
    ctrl.onBlur();
    ctrl.onFocus();
    ctrl.onAppStateChange('background');
    ctrl.onAppStateChange('active');
    ctrl.dispose();
    ctrl.dispose();

    expect(calls).toEqual([
      'resume',
      'pause',
      'leave',
      'resume',
      'pause',
      'leave',
      'resume',
      'pause',
      'leave',
      'dispose',
    ]);
  });
});

import {
  ROOM_ATMOSPHERES,
  ROOM_STATION_ORDER,
  ROOM_STATIONS,
  softClampAngle,
} from '../src/room/roomConfig';

describe('room presentation config', () => {
  test('seven in-room stations with center free-look and bounded focus stations', () => {
    expect(ROOM_STATION_ORDER).toEqual([
      'center',
      'desk',
      'bookshelf',
      'photowall',
      'sofa',
      'bed',
      'door',
    ]);
    const center = ROOM_STATIONS.center;
    expect(center.position).toEqual([0, 1.48, 0.42]);
    expect(center.yawLimitDeg).toBeNull();
    for (const id of ROOM_STATION_ORDER) {
      const station = ROOM_STATIONS[id];
      expect(station.fov).toBe(52);
      expect(station.label.length).toBeGreaterThan(0);
      expect(station.hint.length).toBeGreaterThan(0);
      // Every camera sits inside the room volume, never outside looking in.
      expect(Math.abs(station.position[0])).toBeLessThan(2.4);
      expect(Math.abs(station.position[2])).toBeLessThan(2.2);
      if (id !== 'center') {
        expect(station.yawLimitDeg).not.toBeNull();
        expect(station.pitchMinDeg).toBeLessThan(station.pitchMaxDeg);
      }
    }
  });

  test('five manual atmospheres carry baked-light rig parameters', () => {
    expect(Object.keys(ROOM_ATMOSPHERES).sort()).toEqual([
      'morning_glow',
      'rainy_night',
      'sunny_afternoon',
      'sunset_blush',
      'warm_lamp',
    ]);
    expect(ROOM_ATMOSPHERES.warm_lamp.lightMapIntensity).toBeCloseTo(2.3);
    expect(ROOM_ATMOSPHERES.sunny_afternoon.lightMapIntensity).toBeCloseTo(0.65);
    expect(ROOM_ATMOSPHERES.sunny_afternoon.lampPointIntensity).toBe(0);
    for (const preset of Object.values(ROOM_ATMOSPHERES)) {
      expect(preset.fogDensity).toBeGreaterThan(0);
      expect(preset.bloomStrength).toBeGreaterThan(0);
      expect(preset.exposure).toBeGreaterThan(0);
    }
  });

  test('softClampAngle rubber-bands past the limit instead of hard-stopping', () => {
    const limit = Math.PI / 6;
    expect(softClampAngle(0.1, -limit, limit)).toBeCloseTo(0.1);
    const beyond = softClampAngle(limit + 0.5, -limit, limit);
    expect(beyond).toBeGreaterThan(limit);
    expect(beyond).toBeLessThan(limit + 0.09);
    const below = softClampAngle(-limit - 0.5, -limit, limit);
    expect(below).toBeLessThan(-limit);
    expect(below).toBeGreaterThan(-limit - 0.09);
  });

  test('node actions carry their focus station for walk-closer taps', () => {
    expect(resolveRoomNodeAction(['TM_Hit_02'])).toMatchObject({
      action: 'warm_lamp',
      stationId: 'desk',
    });
    expect(resolveRoomNodeAction(['TM_Hit_04'])).toMatchObject({
      action: 'open_mamai',
      stationId: 'bookshelf',
    });
    expect(resolveRoomNodeAction(['TM_Hit_05'])).toMatchObject({
      action: 'open_darkroom',
      stationId: 'desk',
    });
    expect(resolveRoomNodeAction(['PolaroidPhoto_07'])).toMatchObject({
      action: 'flip_polaroid',
      slotIndex: 7,
      stationId: 'photowall',
    });
    expect(resolveRoomNodeAction(['Bookshelf_Furn_WalnutDark'])).toMatchObject({
      action: 'focus_station',
      stationId: 'bookshelf',
    });
    expect(resolveRoomNodeAction(['Darkroom_Sideboard_Body'])).toMatchObject({
      action: 'open_darkroom',
      stationId: 'photowall',
    });
    expect(resolveRoomNodeAction(['Door_Arch_WalnutDark'])).toMatchObject({
      action: 'exit_room',
      stationId: 'door',
    });
  });
});

export {};
