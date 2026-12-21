'use dom';

/**
 * Immersive room scene: the camera stands inside the room.
 *
 * - Center station: damped 360° look-around by dragging.
 * - Six focus stations: tapping a prop glides the camera closer along a
 *   spline; bounded yaw/pitch with rubber-band soft clamping.
 * - Lighting is baked-first: the model's occlusion channel becomes a full
 *   lightmap whose intensity follows the atmosphere preset, layered with
 *   hemisphere/window/lamp lights, exponential fog, AgX tone mapping and a
 *   painted dynamic sky outside the window.
 */

import { useEffect, useRef } from 'react';
import type { DOMProps } from 'expo/dom';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import type { RoomAtmosphere } from '../contracts/api';
import { resolveRoomNodeAction, type RoomActionKind } from '../room/bridgeProtocol';
import { loadRoomGlbBuffer, type GlbPullMeta } from '../room/glbPullLoader';
import {
  ROOM_ATMOSPHERES,
  ROOM_STATIONS,
  softClampAngle,
  type RoomStationId,
  type RoomStationSpec,
} from '../room/roomConfig';
import {
  POLAROID_TARGET_HEIGHT,
  POLAROID_TARGET_WIDTH,
  formatSlotTag,
  type RoomPrintDto,
} from '../state/room';

export interface RoomScene3DDomProps {
  dom?: DOMProps;
  /** Pull-based model bridge: the scene asks the host for model chunks. */
  onInitGlbRead?: (nativeUri: string) => Promise<GlbPullMeta>;
  onReadGlbChunk?: (offset: number, length: number) => Promise<string>;
  /** Bump to rebuild the scene after a load failure. */
  reloadToken?: number;
  atmosphere: RoomAtmosphere;
  stationId: RoomStationId;
  paused: boolean;
  warmPulseToken: number;
  partnerInRoom?: boolean;
  prints: RoomPrintDto[];
  activeSlotIndex: number | null;
  onNodeAction: (action: RoomActionKind, slotIndex?: number, stationId?: RoomStationId) => void;
  onReady: () => void;
  onError: (message: string) => void;
}

interface PolaroidSlotEntry {
  slotIndex: number;
  pivot: THREE.Object3D;
  frontMesh: THREE.Mesh;
  backMesh: THREE.Mesh;
  baseRotY: number;
  currentFlip: number;
  targetFlip: number;
  flipped: boolean;
  frontSignature: string;
  backNoteRendered: string | null;
  frontTex: THREE.Texture | null;
  backTex: THREE.CanvasTexture | null;
}

/* ------------------------------------------------------------------ */
/* Polaroid canvas textures                                            */
/* ------------------------------------------------------------------ */

function drawPolaroidFrontBase(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  slotIdx: number,
  occupied: boolean,
) {
  ctx.fillStyle = '#F4EEE2';
  ctx.fillRect(0, 0, w, h);
  const tag = formatSlotTag(slotIdx);
  if (occupied) {
    const hues = [28, 36, 18, 212, 342, 44, 152, 24];
    const hue = hues[slotIdx % hues.length];
    const g = ctx.createLinearGradient(0, 24, 0, 300);
    g.addColorStop(0, `hsl(${hue}, 34%, ${26 + (slotIdx % 4) * 6}%)`);
    g.addColorStop(1, `hsl(${(hue + 18) % 360}, 42%, ${46 + (slotIdx % 3) * 8}%)`);
    ctx.fillStyle = g;
    ctx.fillRect(28, 24, 456, 286);
    ctx.fillStyle = '#6C533C';
    ctx.font = 'bold 22px sans-serif';
    ctx.fillText(`记忆 #${tag}`, 32, 352);
  } else {
    ctx.strokeStyle = 'rgba(140, 108, 78, 0.35)';
    ctx.setLineDash([8, 8]);
    ctx.strokeRect(28, 24, 456, 286);
    ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(110, 82, 58, 0.55)';
    ctx.font = '20px sans-serif';
    ctx.fillText(`空夹 #${tag}`, 32, 352);
  }
}

function createPolaroidFrontTexture(
  slotIdx: number,
  dto: RoomPrintDto | null,
): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = POLAROID_TARGET_WIDTH;
  c.height = POLAROID_TARGET_HEIGHT;
  const ctx = c.getContext('2d');
  if (ctx) drawPolaroidFrontBase(ctx, c.width, c.height, slotIdx, Boolean(dto));
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = false;
  tex.minFilter = THREE.LinearFilter;

  if (dto?.photoUrl && ctx) {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const frameX = 28;
      const frameY = 24;
      const frameW = 456;
      const frameH = 286;
      const scale = Math.max(frameW / img.width, frameH / img.height);
      const sw = frameW / scale;
      const sh = frameH / scale;
      const sx = (img.width - sw) * 0.5;
      const sy = (img.height - sh) * 0.5;
      ctx.drawImage(img, sx, sy, sw, sh, frameX, frameY, frameW, frameH);
      tex.needsUpdate = true;
    };
    img.src = dto.photoUrl;
  }
  return tex;
}

function createPolaroidBackNoteTexture(slotIdx: number, note: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = POLAROID_TARGET_WIDTH;
  c.height = POLAROID_TARGET_HEIGHT;
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#EFE5D6';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.strokeStyle = 'rgba(120,90,62,0.20)';
    ctx.lineWidth = 2;
    for (let y = 104; y <= 316; y += 34) {
      ctx.beginPath();
      ctx.moveTo(40, y);
      ctx.lineTo(472, y);
      ctx.stroke();
    }
    ctx.fillStyle = '#5C4028';
    ctx.font = 'bold 26px sans-serif';
    ctx.fillText(`#${formatSlotTag(slotIdx)} 背面手记`, 40, 62);

    ctx.font = '20px sans-serif';
    const text = (note || '还未写下手记，点进卡片可以补充。').slice(0, 120);
    const maxW = 428;
    const lines: string[] = [];
    let current = '';
    for (const ch of text) {
      const next = current + ch;
      if (ctx.measureText(next).width > maxW && current.length > 0) {
        lines.push(current);
        current = ch;
        if (lines.length === 7) break;
      } else {
        current = next;
      }
    }
    if (lines.length < 7 && current) lines.push(current);
    lines.forEach((line, idx) => ctx.fillText(line, 40, 98 + idx * 34));

    ctx.fillStyle = '#9B744F';
    ctx.font = '16px sans-serif';
    ctx.fillText('2400K · 暗房冲印', 40, 356);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = false;
  tex.minFilter = THREE.LinearFilter;
  return tex;
}

function disposeMaterialMaps(mat: THREE.Material) {
  const keys = [
    'map',
    'normalMap',
    'roughnessMap',
    'metalnessMap',
    'emissiveMap',
    'aoMap',
    'lightMap',
    'alphaMap',
  ] as const;
  const record = mat as unknown as Record<string, unknown>;
  for (const k of keys) {
    const val = record[k];
    if (val instanceof THREE.Texture) val.dispose();
  }
  mat.dispose();
}

/* ------------------------------------------------------------------ */
/* Environment, halo, painted sky                                      */
/* ------------------------------------------------------------------ */

function createWarmRoomEnvironment(renderer: THREE.WebGLRenderer): THREE.WebGLRenderTarget {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  const disposables: Array<{ dispose: () => void }> = [];

  const boxGeo = new THREE.BoxGeometry(10, 8, 10);
  const boxMat = new THREE.MeshBasicMaterial({ color: '#35281E', side: THREE.BackSide });
  envScene.add(new THREE.Mesh(boxGeo, boxMat));
  disposables.push(boxGeo, boxMat);

  const panels: Array<{
    pos: [number, number, number];
    rot: [number, number, number];
    size: [number, number];
    color: string;
  }> = [
    { pos: [0.2, 1.3, -3.6], rot: [0, 0, 0], size: [2.2, 1.6], color: '#FFE0B5' },
    { pos: [3.6, 1.8, -0.4], rot: [0, -Math.PI / 2, 0], size: [1.6, 1.4], color: '#FFD8A6' },
    { pos: [3.6, 2.5, -1.2], rot: [0, -Math.PI / 2, 0], size: [1.4, 0.9], color: '#FFD096' },
    { pos: [-0.8, 1.8, -4.4], rot: [0, 0, 0], size: [2.6, 2.6], color: '#7090C4' },
    { pos: [0, 3.6, 0], rot: [Math.PI / 2, 0, 0], size: [4.2, 3.8], color: '#9E744C' },
    { pos: [0, -3.6, 0], rot: [-Math.PI / 2, 0, 0], size: [4.2, 3.8], color: '#4A3422' },
  ];
  for (const p of panels) {
    const geo = new THREE.PlaneGeometry(p.size[0], p.size[1]);
    const mat = new THREE.MeshBasicMaterial({ color: p.color, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(...p.pos);
    mesh.rotation.set(...p.rot);
    envScene.add(mesh);
    disposables.push(geo, mat);
  }

  const rt = pmrem.fromScene(envScene, 0.04);
  for (const d of disposables) d.dispose();
  pmrem.dispose();
  return rt;
}

function createHaloTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(64, 64, 4, 64, 64, 64);
    grad.addColorStop(0, 'rgba(255, 214, 130, 0.78)');
    grad.addColorStop(0.35, 'rgba(255, 168, 68, 0.34)');
    grad.addColorStop(0.72, 'rgba(235, 128, 36, 0.08)');
    grad.addColorStop(1, 'rgba(235, 128, 36, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

type Rgba = [number, number, number, number];

function paintCloudCluster(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  scaleX: number,
  scaleY: number,
  seed: number,
  top: Rgba,
  shadow: Rgba,
) {
  const puffs = 14;
  const pass = (rgba: Rgba, lift: number, shrink: number) => {
    for (let i = 0; i < puffs; i += 1) {
      const t = i / (puffs - 1) - 0.5;
      const dome = Math.cos(t * Math.PI * 0.92);
      const px = cx + t * scaleX * 1.6 + Math.sin(seed * 11.7 + i * 5.9) * scaleX * 0.16;
      const py =
        cy - dome * scaleY * lift + Math.cos(seed + i * 3.7) * scaleY * 0.12 + (1 - shrink) * scaleY;
      const rx = scaleX * (0.24 + dome * 0.24) * shrink;
      const ry = scaleY * (0.36 + dome * 0.3) * shrink;
      const r = Math.max(8, (rx + ry) * 0.55);
      ctx.save();
      ctx.translate(px, py);
      ctx.scale(rx / r, ry / r);
      const g = ctx.createRadialGradient(0, -r * 0.1, r * 0.05, 0, 0, r);
      g.addColorStop(0, `rgba(${rgba[0]}, ${rgba[1]}, ${rgba[2]}, ${rgba[3]})`);
      g.addColorStop(0.6, `rgba(${rgba[0]}, ${rgba[1]}, ${rgba[2]}, ${(rgba[3] * 0.45).toFixed(3)})`);
      g.addColorStop(1, `rgba(${rgba[0]}, ${rgba[1]}, ${rgba[2]}, 0)`);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  };
  pass(shadow, 0.05, 1.08);
  pass(top, 0.34, 0.94);
}

function paintSky(ctx: CanvasRenderingContext2D, mood: RoomAtmosphere, elapsed: number) {
  const w = ctx.canvas.width;
  const h = ctx.canvas.height;
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  const drift = (base: number, speed: number, span: number) =>
    (((base * w + elapsed * speed) % (w + span)) + w + span) % (w + span) - span / 2;

  if (mood === 'morning_glow') {
    grad.addColorStop(0, '#5678A4');
    grad.addColorStop(0.38, '#9598B2');
    grad.addColorStop(0.66, '#E2B494');
    grad.addColorStop(0.86, '#F7D4A8');
    grad.addColorStop(1, '#FDE5BF');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
    paintCloudCluster(ctx, w * 0.34, h * 0.3, 120, 22, 1.4, [255, 240, 222, 0.32], [202, 166, 152, 0.18]);
    paintCloudCluster(ctx, w * 0.68, h * 0.26, 135, 24, 3.1, [255, 238, 214, 0.28], [194, 158, 148, 0.16]);
    const sunX = w * 0.44;
    const sunY = h * 0.42;
    const glow = ctx.createRadialGradient(sunX, sunY, 4, sunX, sunY, 110);
    glow.addColorStop(0, 'rgba(255, 253, 245, 0.95)');
    glow.addColorStop(0.14, 'rgba(255, 245, 216, 0.8)');
    glow.addColorStop(0.42, 'rgba(255, 228, 178, 0.28)');
    glow.addColorStop(1, 'rgba(255, 200, 138, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);
    const mist = ctx.createLinearGradient(0, h * 0.74, 0, h);
    mist.addColorStop(0, 'rgba(253, 226, 188, 0)');
    mist.addColorStop(1, 'rgba(255, 236, 206, 0.42)');
    ctx.fillStyle = mist;
    ctx.fillRect(0, h * 0.74, w, h * 0.26);
    return;
  }

  if (mood === 'sunny_afternoon') {
    grad.addColorStop(0, '#2B6BB5');
    grad.addColorStop(0.42, '#5696DC');
    grad.addColorStop(0.76, '#A9D4F5');
    grad.addColorStop(1, '#DFF0FC');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
    const wisps: Array<[number, number, number, number, number, number]> = [
      [0.2, 0.2, 145, 22, 2.2, 1.1],
      [0.62, 0.17, 165, 24, 3.0, 2.7],
      [0.92, 0.24, 130, 20, 2.5, 4.3],
    ];
    for (const [bx, by, sx, sy, spd, seed] of wisps) {
      paintCloudCluster(ctx, drift(bx, spd, sx * 2.4), by * h, sx, sy, seed, [255, 255, 255, 0.34], [190, 216, 242, 0.16]);
    }
    const cumulus: Array<[number, number, number, number, number, number]> = [
      [0.18, 0.44, 128, 46, 5.2, 5.1],
      [0.46, 0.36, 152, 54, 4.4, 8.4],
      [0.74, 0.48, 138, 48, 5.8, 11.9],
      [0.95, 0.4, 118, 42, 4.8, 14.2],
    ];
    for (const [bx, by, sx, sy, spd, seed] of cumulus) {
      paintCloudCluster(ctx, drift(bx, spd, sx * 2.6), by * h, sx, sy, seed, [248, 250, 255, 0.72], [142, 176, 212, 0.44]);
    }
    const haze = ctx.createLinearGradient(0, h * 0.78, 0, h);
    haze.addColorStop(0, 'rgba(232, 245, 255, 0)');
    haze.addColorStop(1, 'rgba(244, 250, 255, 0.5)');
    ctx.fillStyle = haze;
    ctx.fillRect(0, h * 0.78, w, h * 0.22);
    return;
  }

  if (mood === 'sunset_blush') {
    grad.addColorStop(0, '#211B38');
    grad.addColorStop(0.36, '#643652');
    grad.addColorStop(0.66, '#C8634E');
    grad.addColorStop(0.88, '#EC9764');
    grad.addColorStop(1, '#F9C082');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
    const bands: Array<[number, number, number, number, number, number]> = [
      [0.24, 0.34, 150, 34, 2.4, 6.2],
      [0.54, 0.44, 175, 38, 2.8, 9.7],
      [0.82, 0.38, 145, 32, 2.2, 13.5],
    ];
    for (const [bx, by, sx, sy, spd, seed] of bands) {
      paintCloudCluster(ctx, drift(bx, spd, sx * 2.4), by * h, sx, sy, seed, [92, 54, 78, 0.56], [248, 154, 96, 0.48]);
    }
    const glow = ctx.createLinearGradient(0, h * 0.72, 0, h);
    glow.addColorStop(0, 'rgba(249, 178, 114, 0)');
    glow.addColorStop(1, 'rgba(255, 204, 138, 0.36)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, h * 0.72, w, h * 0.28);
    return;
  }

  // rainy_night: overcast sky, two rain layers, sliding beads, mist bokeh.
  grad.addColorStop(0, '#070C15');
  grad.addColorStop(0.45, '#0F1A2C');
  grad.addColorStop(0.82, '#172538');
  grad.addColorStop(1, '#1F2F42');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < 4; i += 1) {
    paintCloudCluster(
      ctx,
      drift(i * 0.29, 4.5 + i, 320),
      h * (0.22 + (i % 2) * 0.18),
      170,
      48,
      20 + i * 3.7,
      [26, 40, 62, 0.42],
      [8, 14, 24, 0.48],
    );
  }
  const bokeh: Array<[number, number, number, string]> = [
    [0.24, 0.84, 24, 'rgba(255, 198, 128, 0.10)'],
    [0.42, 0.88, 30, 'rgba(176, 206, 244, 0.08)'],
    [0.58, 0.82, 22, 'rgba(255, 204, 136, 0.11)'],
    [0.74, 0.87, 28, 'rgba(180, 212, 248, 0.08)'],
  ];
  for (const [bx, by, br, col] of bokeh) {
    const bg = ctx.createRadialGradient(bx * w, by * h, 1, bx * w, by * h, br);
    bg.addColorStop(0, col);
    bg.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.arc(bx * w, by * h, br, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.lineCap = 'round';
  const rainLayer = (count: number, baseSpeed: number, baseLen: number, alpha: number, widthPx: number) => {
    for (let i = 0; i < count; i += 1) {
      const speedY = baseSpeed + (i % 7) * 28;
      const lenY = baseLen + (i % 5) * 7;
      const dx = -lenY * 0.15;
      const rx = (((i * 97.3 - elapsed * 46) % (w + 80)) + w + 80) % (w + 80) - 40;
      const ry = ((i * 127.7 + elapsed * speedY) % (h + 90)) - 45;
      const rg = ctx.createLinearGradient(rx, ry, rx + dx, ry + lenY);
      rg.addColorStop(0, 'rgba(190, 214, 246, 0)');
      rg.addColorStop(0.7, `rgba(205, 226, 252, ${alpha})`);
      rg.addColorStop(1, 'rgba(232, 244, 255, 0.05)');
      ctx.strokeStyle = rg;
      ctx.lineWidth = widthPx;
      ctx.beginPath();
      ctx.moveTo(rx, ry);
      ctx.lineTo(rx + dx, ry + lenY);
      ctx.stroke();
    }
  };
  rainLayer(68, 260, 26, 0.22, 0.85);
  rainLayer(46, 440, 42, 0.44, 1.35);
  for (let i = 0; i < 22; i += 1) {
    const dx = ((i * 173.9) % (w - 80)) + 40;
    const dy = ((i * 97.1 + elapsed * (18 + (i % 4) * 7)) % (h + 30)) - 15;
    const r = 1.8 + (i % 3) * 0.7;
    ctx.fillStyle = 'rgba(214, 232, 252, 0.24)';
    ctx.beginPath();
    ctx.ellipse(dx, dy, r * 0.75, r * 1.4, 0, 0, Math.PI * 2);
    ctx.fill();
  }
}

/* ------------------------------------------------------------------ */
/* Scene component                                                     */
/* ------------------------------------------------------------------ */

function resolveGlbUrl(): string {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const asset = require('../../assets/room/immersive-room.glb');
  if (typeof asset === 'string') return asset;
  if (asset && typeof asset === 'object' && 'uri' in asset && typeof asset.uri === 'string') {
    return asset.uri;
  }
  return String(asset);
}

export default function RoomScene3DDom({
  onInitGlbRead,
  onReadGlbChunk,
  reloadToken = 0,
  atmosphere,
  stationId,
  paused,
  warmPulseToken,
  partnerInRoom,
  prints,
  activeSlotIndex,
  onNodeAction,
  onReady,
  onError,
}: RoomScene3DDomProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const stateRef = useRef({
    atmosphere,
    stationId,
    paused,
    partnerInRoom: Boolean(partnerInRoom),
    prints,
    onNodeAction,
    onReady,
    onError,
    onInitGlbRead,
    onReadGlbChunk,
  });
  stateRef.current = {
    atmosphere,
    stationId,
    paused,
    partnerInRoom: Boolean(partnerInRoom),
    prints,
    onNodeAction,
    onReady,
    onError,
    onInitGlbRead,
    onReadGlbChunk,
  };

  const runtimeRef = useRef<{
    applyAtmosphere: (id: RoomAtmosphere) => void;
    goToStation: (id: RoomStationId) => void;
    triggerPulse: () => void;
    setPaused: (next: boolean) => void;
    syncPrints: (nextPrints: RoomPrintDto[]) => void;
    syncActiveSlot: (slotIndex: number | null) => void;
  } | null>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return undefined;

    let disposed = false;
    let rafId = 0;
    let loopRunning = false;
    let resonanceBoost = 0;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    } catch (err) {
      stateRef.current.onError(err instanceof Error ? err.message : 'WebGL2 unavailable');
      return undefined;
    }

    const width = Math.max(host.clientWidth, 1);
    const height = Math.max(host.clientHeight, 1);
    const initialPreset = ROOM_ATMOSPHERES[stateRef.current.atmosphere];
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.AgXToneMapping ?? THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = initialPreset.exposure;
    // Soft shadows are baked into the lightmaps; no shadow maps needed.
    renderer.shadowMap.enabled = false;
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.touchAction = 'none';
    renderer.domElement.style.filter = 'saturate(1.16) contrast(1.06)';
    host.innerHTML = '';
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(initialPreset.backgroundHex);
    scene.fog = new THREE.FogExp2(initialPreset.backgroundHex, initialPreset.fogDensity);

    const camera = new THREE.PerspectiveCamera(52, width / height, 0.06, 22);
    camera.rotation.order = 'YXZ';

    let composer: EffectComposer | null = null;
    let bloomPass: UnrealBloomPass | null = null;
    let composerRT: THREE.WebGLRenderTarget | null = null;
    try {
      const pr = renderer.getPixelRatio();
      const halfFloat =
        renderer.extensions.has('EXT_color_buffer_float') ||
        renderer.extensions.has('EXT_color_buffer_half_float');
      composerRT = new THREE.WebGLRenderTarget(
        Math.max(1, Math.floor(width * pr)),
        Math.max(1, Math.floor(height * pr)),
        { type: halfFloat ? THREE.HalfFloatType : THREE.UnsignedByteType },
      );
      composer = new EffectComposer(renderer, composerRT);
      composer.setPixelRatio(pr);
      composer.setSize(width, height);
      composer.addPass(new RenderPass(scene, camera));
      bloomPass = new UnrealBloomPass(
        new THREE.Vector2(width, height),
        initialPreset.bloomStrength,
        initialPreset.bloomRadius,
        initialPreset.bloomThreshold,
      );
      composer.addPass(bloomPass);
      composer.addPass(new OutputPass());
    } catch {
      composer?.dispose();
      composerRT?.dispose();
      composer = null;
      bloomPass = null;
      composerRT = null;
    }

    const envRT = createWarmRoomEnvironment(renderer);
    scene.environment = envRT.texture;
    scene.environmentIntensity = initialPreset.envIntensity;

    /* Light rig: hemisphere + window direction + warm practical points. */
    const hemiLight = new THREE.HemisphereLight(
      initialPreset.hemiSkyHex,
      initialPreset.hemiGroundHex,
      initialPreset.hemiIntensity,
    );
    scene.add(hemiLight);

    const windowLight = new THREE.DirectionalLight(
      initialPreset.windowLightHex,
      initialPreset.windowLightIntensity,
    );
    windowLight.position.set(-0.35, 2.35, -3.2);
    scene.add(windowLight);

    const lampPointLight = new THREE.PointLight('#FFB866', initialPreset.lampPointIntensity, 3.8, 1.75);
    lampPointLight.position.set(0.03, 1.01, -1.64);
    scene.add(lampPointLight);

    const practicals: Array<{ light: THREE.PointLight; day: number; night: number }> = [];
    const addPractical = (
      color: string,
      night: number,
      day: number,
      distance: number,
      pos: [number, number, number],
    ) => {
      const light = new THREE.PointLight(color, night, distance, 1.75);
      light.position.set(...pos);
      scene.add(light);
      practicals.push({ light, day, night });
      return light;
    };
    addPractical('#FFA64A', 1.08, 0.12, 3.0, [-0.48, 0.72, 0.72]); // candle
    addPractical('#FFAE54', 1.65, 0.22, 3.8, [1.52, 1.48, 0.72]); // bedside sconce
    addPractical('#FFB45E', 1.22, 0.26, 3.2, [1.18, 1.42, -1.05]); // bookshelf
    addPractical('#FFA248', 1.02, 0.16, 3.0, [-1.62, 1.48, -0.22]); // darkroom nightlight

    const haloTex = createHaloTexture();
    const lampHaloMat = new THREE.SpriteMaterial({
      map: haloTex,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      opacity: 0.28,
    });
    const lampHalo = new THREE.Sprite(lampHaloMat);
    lampHalo.position.copy(lampPointLight.position);
    lampHalo.scale.set(0.32, 0.32, 1);
    scene.add(lampHalo);

    const steamPuffs: THREE.Sprite[] = [];
    for (let i = 0; i < 3; i += 1) {
      const mat = new THREE.SpriteMaterial({
        map: haloTex,
        color: '#F5E6D3',
        transparent: true,
        depthWrite: false,
        opacity: 0.12,
      });
      const sp = new THREE.Sprite(mat);
      sp.scale.set(0.07, 0.09, 1);
      sp.position.set(-0.46, 0.55 + i * 0.05, 0.72);
      scene.add(sp);
      steamPuffs.push(sp);
    }

    const dustCount = 38;
    const dustPos = new Float32Array(dustCount * 3);
    const dustSeed = new Float32Array(dustCount);
    for (let i = 0; i < dustCount; i += 1) {
      dustPos[i * 3] = -0.35 + Math.sin(i * 12.9898) * 1.1;
      dustPos[i * 3 + 1] = 0.85 + ((i * 0.618033) % 1) * 1.45;
      dustPos[i * 3 + 2] = -1.65 + Math.cos(i * 78.233) * 1.1;
      dustSeed[i] = i * 1.37;
    }
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
    const dustMat = new THREE.PointsMaterial({
      map: haloTex,
      color: '#FFE0A8',
      size: 0.022,
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    scene.add(new THREE.Points(dustGeo, dustMat));

    /* Painted sky, swapped onto the window backdrop mesh per atmosphere. */
    const skyCanvas = document.createElement('canvas');
    skyCanvas.width = 1024;
    skyCanvas.height = 512;
    const skyCtx = skyCanvas.getContext('2d');
    const skyTex = new THREE.CanvasTexture(skyCanvas);
    skyTex.flipY = false;
    skyTex.colorSpace = THREE.SRGBColorSpace;

    /* Model-populated references. */
    const disposables: Array<{ dispose: () => void }> = [];
    const lightmappedMats: THREE.MeshStandardMaterial[] = [];
    const clickableMeshes: THREE.Object3D[] = [];
    const clipPivots: THREE.Object3D[] = [];
    const polaroidEntries = new Map<number, PolaroidSlotEntry>();
    let roomRoot: THREE.Group | null = null;
    let catNode: THREE.Object3D | null = null;
    let catBaseScaleY = 1;
    let candleFlame: THREE.Object3D | null = null;
    let candleBaseScaleY = 1;
    let bulbMat: THREE.MeshStandardMaterial | null = null;
    let shadeMat: THREE.MeshPhysicalMaterial | null = null;
    let nightSkyMat: THREE.MeshStandardMaterial | null = null;
    let bakedSkyTex: THREE.Texture | null = null;
    let treeArc: THREE.Object3D | null = null;
    let treeArcBaseRotY = 0;

    const applyAtmosphere = (id: RoomAtmosphere) => {
      const p = ROOM_ATMOSPHERES[id];
      scene.background = new THREE.Color(p.backgroundHex);
      if (scene.fog instanceof THREE.FogExp2) {
        scene.fog.color.set(p.backgroundHex);
        scene.fog.density = p.fogDensity;
      }
      hemiLight.color.set(p.hemiSkyHex);
      hemiLight.groundColor.set(p.hemiGroundHex);
      hemiLight.intensity = p.hemiIntensity;
      windowLight.color.set(p.windowLightHex);
      windowLight.intensity = p.windowLightIntensity;
      lampPointLight.intensity = p.lampPointIntensity;
      const daytime = id === 'sunny_afternoon';
      for (const item of practicals) {
        item.light.intensity = daytime ? item.day : item.night;
      }
      scene.environmentIntensity = p.envIntensity;
      lampHaloMat.opacity = daytime ? 0 : 0.24;
      for (const mat of lightmappedMats) mat.lightMapIntensity = p.lightMapIntensity;
      if (bulbMat) bulbMat.emissiveIntensity = p.bulbEmissiveIntensity;
      if (shadeMat) shadeMat.emissiveIntensity = p.shadeEmissiveIntensity;
      if (bloomPass) {
        bloomPass.strength = p.bloomStrength;
        bloomPass.radius = p.bloomRadius;
        bloomPass.threshold = p.bloomThreshold;
      }
      renderer.toneMappingExposure = p.exposure;
      if (nightSkyMat) {
        if (id === 'warm_lamp' && bakedSkyTex) {
          nightSkyMat.map = bakedSkyTex;
          nightSkyMat.emissiveMap = bakedSkyTex;
        } else {
          if (skyCtx) paintSky(skyCtx, id, 0);
          skyTex.needsUpdate = true;
          nightSkyMat.map = skyTex;
          nightSkyMat.emissiveMap = skyTex;
        }
        nightSkyMat.emissiveIntensity = p.skyEmissiveIntensity;
        nightSkyMat.needsUpdate = true;
      }
    };

    /* ---------------- Camera station state machine ---------------- */
    const baseAnglesFor = (station: RoomStationSpec) => {
      const dummy = new THREE.PerspectiveCamera();
      dummy.rotation.order = 'YXZ';
      dummy.position.set(...station.position);
      dummy.lookAt(...station.lookAt);
      return { yaw: dummy.rotation.y, pitch: dummy.rotation.x };
    };

    let currentStation: RoomStationSpec =
      ROOM_STATIONS[stateRef.current.stationId] ?? ROOM_STATIONS.center;
    camera.position.set(...currentStation.position);
    camera.fov = currentStation.fov;
    camera.updateProjectionMatrix();
    let baseAngles = baseAnglesFor(currentStation);
    let targetYawOffset = 0;
    let targetPitchOffset = 0;
    let currentYaw = baseAngles.yaw;
    let currentPitch = baseAngles.pitch;
    camera.rotation.set(currentPitch, currentYaw, 0, 'YXZ');

    let dollyCurve: THREE.CatmullRomCurve3 | null = null;
    let dollyProgress = 1;
    let dollyFrom = { yaw: currentYaw, pitch: currentPitch, fov: camera.fov };
    let dollyTo = { yaw: currentYaw, pitch: currentPitch, fov: camera.fov };

    const goToStation = (nextId: RoomStationId) => {
      const next = ROOM_STATIONS[nextId] ?? ROOM_STATIONS.center;
      if (
        next.id === currentStation.id &&
        dollyProgress >= 1 &&
        Math.abs(targetYawOffset) < 0.015 &&
        Math.abs(targetPitchOffset) < 0.015
      ) {
        return;
      }
      const startPt = camera.position.clone();
      const endPt = new THREE.Vector3(...next.position);
      const midPt = startPt.clone().lerp(endPt, 0.5);
      midPt.y += 0.06;
      dollyCurve = new THREE.CatmullRomCurve3([startPt, midPt, endPt]);
      dollyProgress = 0;
      const nextBase = baseAnglesFor(next);
      const deltaYaw = Math.atan2(
        Math.sin(nextBase.yaw - currentYaw),
        Math.cos(nextBase.yaw - currentYaw),
      );
      dollyFrom = { yaw: currentYaw, pitch: currentPitch, fov: camera.fov };
      dollyTo = { yaw: currentYaw + deltaYaw, pitch: nextBase.pitch, fov: next.fov };
      currentStation = next;
      baseAngles = nextBase;
      targetYawOffset = 0;
      targetPitchOffset = 0;
    };

    /* ---------------- Polaroid wall sync ---------------- */
    const releaseBackTexture = (entry: PolaroidSlotEntry) => {
      if (!entry.backTex) return;
      if (entry.backMesh.material instanceof THREE.MeshStandardMaterial) {
        entry.backMesh.material.map = null;
        entry.backMesh.material.needsUpdate = true;
      }
      entry.backTex.dispose();
      entry.backTex = null;
      entry.backNoteRendered = null;
    };

    const flipEntry = (entry: PolaroidSlotEntry, shouldFlip: boolean, noteText: string) => {
      entry.flipped = shouldFlip;
      entry.targetFlip = shouldFlip ? Math.PI : 0;
      if (shouldFlip) {
        if (entry.backNoteRendered !== noteText) {
          releaseBackTexture(entry);
          entry.backTex = createPolaroidBackNoteTexture(entry.slotIndex, noteText);
          entry.backNoteRendered = noteText;
          if (entry.backMesh.material instanceof THREE.MeshStandardMaterial) {
            entry.backMesh.material.map = entry.backTex;
            entry.backMesh.material.needsUpdate = true;
          }
        }
      } else {
        releaseBackTexture(entry);
      }
    };

    const syncPrints = (nextPrints: RoomPrintDto[]) => {
      const bySlot = new Map(nextPrints.map((p) => [p.slotIndex, p]));
      for (const [slotIndex, entry] of polaroidEntries.entries()) {
        const dto = bySlot.get(slotIndex) ?? null;
        const signature = dto ? `${dto.id}|${dto.photoUrl ?? ''}` : 'empty';
        if (signature !== entry.frontSignature) {
          entry.frontTex?.dispose();
          entry.frontTex = createPolaroidFrontTexture(slotIndex, dto);
          entry.frontSignature = signature;
          if (entry.frontMesh.material instanceof THREE.MeshStandardMaterial) {
            entry.frontMesh.material.map = entry.frontTex;
            entry.frontMesh.material.needsUpdate = true;
          }
          flipEntry(entry, false, '');
        } else if (entry.flipped && dto && entry.backNoteRendered !== dto.note) {
          flipEntry(entry, true, dto.note);
        }
      }
    };

    const syncActiveSlot = (slot: number | null) => {
      const bySlot = new Map(stateRef.current.prints.map((p) => [p.slotIndex, p]));
      for (const [slotIndex, entry] of polaroidEntries.entries()) {
        const dto = bySlot.get(slotIndex);
        if (slot !== null && slotIndex === slot && dto) {
          flipEntry(entry, true, dto.note);
        } else if (entry.flipped) {
          flipEntry(entry, false, '');
        }
      }
    };

    /* ---------------- Model load + material pass ---------------- */
    const upgradeMaterial = (rawMat: THREE.Material, seen: Set<THREE.Material>): THREE.Material => {
      const std = rawMat as THREE.MeshStandardMaterial;
      if (std.name === 'Mat_LampAmberDome') {
        if (!shadeMat) {
          shadeMat = new THREE.MeshPhysicalMaterial({
            name: std.name,
            color: new THREE.Color('#D98632'),
            roughness: 0.18,
            metalness: 0,
            clearcoat: 1,
            clearcoatRoughness: 0.12,
            envMapIntensity: 1.15,
            emissive: new THREE.Color('#FF9638'),
            emissiveIntensity: ROOM_ATMOSPHERES[stateRef.current.atmosphere].shadeEmissiveIntensity,
            transparent: true,
            opacity: 0.62,
            depthWrite: false,
            side: THREE.DoubleSide,
          });
        }
        return shadeMat;
      }
      if (std.name === 'Mat_AmberJarGlass' || std.name === 'Mat_DarkroomAmberBottle') {
        const isJar = std.name === 'Mat_AmberJarGlass';
        return new THREE.MeshPhysicalMaterial({
          name: std.name,
          color: new THREE.Color(isJar ? '#DF7E12' : '#4E1A04'),
          roughness: isJar ? 0.08 : 0.06,
          metalness: 0,
          clearcoat: 1,
          clearcoatRoughness: 0.05,
          envMapIntensity: 1.95,
          emissive: new THREE.Color(isJar ? '#FF7A10' : '#5A1C03'),
          emissiveIntensity: isJar ? 0.18 : 0.025,
          transparent: true,
          opacity: isJar ? 0.44 : 0.84,
          depthWrite: false,
        });
      }
      if (std.name === 'Mat_WindowArchGlass' || std.name === 'alarm_clock_01_Glass') {
        return new THREE.MeshPhysicalMaterial({
          name: std.name,
          color: new THREE.Color('#DCE8FA'),
          roughness: 0.05,
          metalness: 0,
          clearcoat: 1,
          clearcoatRoughness: 0.04,
          envMapIntensity: 1.35,
          transparent: true,
          opacity: std.name === 'Mat_WindowArchGlass' ? 0.1 : 0.12,
          depthWrite: false,
        });
      }
      if (std.name === 'Mat_CeramicMug') {
        return new THREE.MeshPhysicalMaterial({
          name: std.name,
          color: new THREE.Color('#7A6652'),
          roughness: 0.28,
          metalness: 0,
          clearcoat: 0.65,
          clearcoatRoughness: 0.22,
          envMapIntensity: 1.35,
        });
      }

      if (!seen.has(rawMat)) {
        seen.add(rawMat);
        const maxAniso = Math.min(renderer.capabilities.getMaxAnisotropy(), 4);
        for (const t of [std.map, std.normalMap, std.roughnessMap, std.emissiveMap, std.aoMap]) {
          if (t) t.anisotropy = maxAniso;
        }
        if (std.name === 'Mat_BulbCore') {
          std.emissive = new THREE.Color('#FFD08A');
          bulbMat = std;
        } else if (std.name === 'Mat_NightSkyTex') {
          nightSkyMat = std;
          bakedSkyTex = std.map;
        } else if (std.name === 'Mat_WindowTreeCanopyArc') {
          std.transparent = true;
          std.depthWrite = false;
          std.side = THREE.DoubleSide;
          std.needsUpdate = true;
        } else if (std.name === 'Mat_CatContactDecal') {
          std.transparent = true;
          std.depthWrite = false;
          std.polygonOffset = true;
          std.polygonOffsetFactor = -1;
          std.needsUpdate = true;
        }

        // The occlusion slot (TEXCOORD_1) carries the baked RGB lightmap.
        if (std.aoMap) {
          const lm = std.aoMap;
          lm.colorSpace = THREE.SRGBColorSpace;
          lm.channel = 1;
          std.lightMap = lm;
          std.lightMapIntensity =
            ROOM_ATMOSPHERES[stateRef.current.atmosphere].lightMapIntensity;
          std.aoMap = null;
          std.needsUpdate = true;
          lightmappedMats.push(std);
        }
      }
      return rawMat;
    };

    void loadRoomGlbBuffer({
      resolvedUrl: resolveGlbUrl(),
      pageHref: window.location.href,
      initNativeGlbRead: (uri) => {
        if (!stateRef.current.onInitGlbRead) {
          return Promise.reject(new Error('Native GLB reader unavailable'));
        }
        return stateRef.current.onInitGlbRead(uri);
      },
      readNativeGlbChunk: (offset, length) => {
        if (!stateRef.current.onReadGlbChunk) {
          return Promise.reject(new Error('Native GLB chunk reader unavailable'));
        }
        return stateRef.current.onReadGlbChunk(offset, length);
      },
    })
      .then((buffer) => {
        if (disposed) return;
        new GLTFLoader().parse(
          buffer,
          '',
          (gltf) => {
            if (disposed) return;
            roomRoot = gltf.scene;
            const seenMats = new Set<THREE.Material>();

            roomRoot.traverse((obj) => {
              if (obj.name === 'Hero_AI01_SleepingCat') {
                catNode = obj;
                catBaseScaleY = obj.scale.y;
              } else if (obj.name === 'Socket_Lamp_Bulb') {
                const worldPos = new THREE.Vector3();
                obj.getWorldPosition(worldPos);
                lampPointLight.position.set(worldPos.x, worldPos.y - 0.05, worldPos.z);
                lampHalo.position.set(worldPos.x, worldPos.y - 0.07, worldPos.z);
              } else if (obj.name === 'LIB03_InnerCandleFlame') {
                candleFlame = obj;
                candleBaseScaleY = obj.scale.y;
              } else if (obj.name.startsWith('Socket_Wall_Clip_')) {
                clipPivots.push(obj);
              } else if (obj.name === 'Outside_TreeCanopyArc') {
                treeArc = obj;
                treeArcBaseRotY = obj.rotation.y;
              }

              if (!(obj instanceof THREE.Mesh)) return;
              clickableMeshes.push(obj);
              const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
              const upgraded = mats.map((m) => upgradeMaterial(m, seenMats));
              obj.material = Array.isArray(obj.material) ? upgraded : upgraded[0];

              const pm = /^PolaroidPhoto_(\d{2})$/.exec(obj.name);
              if (pm) {
                const slotIndex = Number(pm[1]);
                const planeGeo = new THREE.PlaneGeometry(0.146, 0.172);
                const frontMat = new THREE.MeshStandardMaterial({ roughness: 0.78, metalness: 0 });
                const backMat = new THREE.MeshStandardMaterial({ color: 0xefe5d6, roughness: 0.88 });
                obj.geometry.computeBoundingBox();
                const bb = obj.geometry.boundingBox!;
                const cy = (bb.min.y + bb.max.y) * 0.5;
                const cz = (bb.min.z + bb.max.z) * 0.5;
                const frontMesh = new THREE.Mesh(planeGeo, frontMat);
                frontMesh.rotation.y = Math.PI / 2;
                frontMesh.position.set(bb.max.x + 0.0015, cy, cz);
                frontMesh.name = `PolaroidPhoto_${pm[1]}_Front`;
                const backMesh = new THREE.Mesh(planeGeo, backMat);
                backMesh.rotation.y = -Math.PI / 2;
                backMesh.position.set(bb.min.x - 0.0015, cy, cz);
                backMesh.name = `PolaroidPhoto_${pm[1]}_Back`;
                obj.add(frontMesh);
                obj.add(backMesh);
                clickableMeshes.push(frontMesh, backMesh);
                polaroidEntries.set(slotIndex, {
                  slotIndex,
                  pivot: obj,
                  frontMesh,
                  backMesh,
                  baseRotY: obj.rotation.y,
                  currentFlip: 0,
                  targetFlip: 0,
                  flipped: false,
                  frontSignature: '',
                  backNoteRendered: null,
                  frontTex: null,
                  backTex: null,
                });
                disposables.push(planeGeo, frontMat, backMat);
              }
            });

            scene.add(roomRoot);
            syncPrints(stateRef.current.prints);
            applyAtmosphere(stateRef.current.atmosphere);
            renderFrame(0, 0);
            stateRef.current.onReady();
            if (!stateRef.current.paused) startLoop();
          },
          (err) => {
            if (!disposed) {
              stateRef.current.onError(err instanceof Error ? err.message : 'GLTF parse failed');
            }
          },
        );
      })
      .catch((err) => {
        if (!disposed) {
          stateRef.current.onError(
            err instanceof Error ? err.message : '房间模型加载失败，请轻触重试',
          );
        }
      });

    /* ---------------- Gestures: drag look + tap props ---------------- */
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    const activePointers = new Map<number, { x: number; y: number }>();
    let downX = 0;
    let downY = 0;
    let lastX = 0;
    let lastY = 0;
    let totalDrag = 0;
    let pinchStartDist = 0;

    const onPointerDown = (e: PointerEvent) => {
      activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (activePointers.size === 1) {
        downX = e.clientX;
        downY = e.clientY;
        lastX = e.clientX;
        lastY = e.clientY;
        totalDrag = 0;
      } else if (activePointers.size === 2) {
        const pts = Array.from(activePointers.values());
        pinchStartDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!activePointers.has(e.pointerId)) return;
      activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

      if (activePointers.size === 2 && pinchStartDist > 20) {
        const pts = Array.from(activePointers.values());
        const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        if (dist < pinchStartDist * 0.72 && currentStation.id !== 'center') {
          pinchStartDist = 0;
          stateRef.current.onNodeAction('focus_station', undefined, 'center');
        }
        return;
      }
      if (activePointers.size !== 1) return;

      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      lastX = e.clientX;
      lastY = e.clientY;
      totalDrag += Math.hypot(dx, dy);

      const sensitivity = 0.0044;
      targetYawOffset += dx * sensitivity;
      targetPitchOffset += dy * sensitivity;
      if (currentStation.yawLimitDeg !== null) {
        const maxYaw = THREE.MathUtils.degToRad(currentStation.yawLimitDeg);
        targetYawOffset = softClampAngle(targetYawOffset, -maxYaw, maxYaw);
      }
      targetPitchOffset = softClampAngle(
        targetPitchOffset,
        THREE.MathUtils.degToRad(currentStation.pitchMinDeg),
        THREE.MathUtils.degToRad(currentStation.pitchMaxDeg),
      );
    };

    const onPointerUp = (e: PointerEvent) => {
      const wasSingle = activePointers.size === 1;
      activePointers.delete(e.pointerId);
      if (!wasSingle) return;
      if (totalDrag >= 10 || Math.hypot(e.clientX - downX, e.clientY - downY) >= 10) return;

      const rect = renderer.domElement.getBoundingClientRect();
      pointerNdc.x = ((e.clientX - rect.left) / Math.max(rect.width, 1)) * 2 - 1;
      pointerNdc.y = -((e.clientY - rect.top) / Math.max(rect.height, 1)) * 2 + 1;
      raycaster.setFromCamera(pointerNdc, camera);
      const hits = raycaster.intersectObjects(clickableMeshes, false);

      for (const hit of hits) {
        const chain: string[] = [];
        let cur: THREE.Object3D | null = hit.object;
        while (cur) {
          if (cur.name) chain.push(cur.name);
          cur = cur.parent;
        }
        const act = resolveRoomNodeAction(chain);
        if (!act) continue;
        if (act.action === 'warm_lamp') resonanceBoost = 1;
        if (act.action === 'flip_polaroid' && act.slotIndex && currentStation.id === 'photowall') {
          const dto = stateRef.current.prints.find((p) => p.slotIndex === act.slotIndex);
          const entry = polaroidEntries.get(act.slotIndex);
          if (entry && dto) flipEntry(entry, !entry.flipped, dto.note);
        }
        stateRef.current.onNodeAction(act.action, act.slotIndex, act.stationId);
        break;
      }
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);

    const onResize = () => {
      if (disposed) return;
      const w = Math.max(host.clientWidth, 1);
      const h = Math.max(host.clientHeight, 1);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      composer?.setSize(w, h);
      bloomPass?.resolution.set(w, h);
    };
    window.addEventListener('resize', onResize);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      stateRef.current.onError('WebGL2 上下文已中断，请返回重试');
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);

    /* ---------------- Render loop ---------------- */
    const clock = new THREE.Clock();
    let skyTimer = 0;

    function renderFrame(dt: number, elapsed: number) {
      if (dollyProgress < 1 && dollyCurve) {
        dollyProgress = Math.min(1, dollyProgress + dt / 0.58);
        const ease = 1 - Math.pow(1 - dollyProgress, 3);
        camera.position.copy(dollyCurve.getPointAt(ease));
        camera.fov = THREE.MathUtils.lerp(dollyFrom.fov, dollyTo.fov, ease);
        camera.updateProjectionMatrix();
        currentYaw = THREE.MathUtils.lerp(dollyFrom.yaw, dollyTo.yaw, ease);
        currentPitch = THREE.MathUtils.lerp(dollyFrom.pitch, dollyTo.pitch, ease);
      } else {
        // Ease any rubber-band overshoot back inside the station bounds.
        const settle = (value: number, min: number, max: number) =>
          value > max
            ? THREE.MathUtils.lerp(value, max, 8 * dt)
            : value < min
              ? THREE.MathUtils.lerp(value, min, 8 * dt)
              : value;
        if (currentStation.yawLimitDeg !== null) {
          const maxYaw = THREE.MathUtils.degToRad(currentStation.yawLimitDeg);
          targetYawOffset = settle(targetYawOffset, -maxYaw, maxYaw);
        }
        targetPitchOffset = settle(
          targetPitchOffset,
          THREE.MathUtils.degToRad(currentStation.pitchMinDeg),
          THREE.MathUtils.degToRad(currentStation.pitchMaxDeg),
        );
        const damp = 1 - Math.exp(-11 * dt);
        currentYaw = THREE.MathUtils.lerp(currentYaw, baseAngles.yaw + targetYawOffset, damp);
        currentPitch = THREE.MathUtils.lerp(
          currentPitch,
          baseAngles.pitch + targetPitchOffset,
          damp,
        );
      }
      camera.rotation.set(currentPitch, currentYaw, 0, 'YXZ');

      if (catNode) {
        catNode.scale.y = catBaseScaleY * (1 + Math.sin(elapsed * 1.85) * 0.028);
      }
      for (let i = 0; i < clipPivots.length; i += 1) {
        clipPivots[i].rotation.z = Math.sin(elapsed * 1.1 + i * 0.85) * 0.022;
      }
      for (const entry of polaroidEntries.values()) {
        if (Math.abs(entry.targetFlip - entry.currentFlip) > 0.002) {
          entry.currentFlip += (entry.targetFlip - entry.currentFlip) * Math.min(1, dt * 10);
          entry.pivot.rotation.y = entry.baseRotY + entry.currentFlip;
        }
      }
      for (let i = 0; i < steamPuffs.length; i += 1) {
        const cyc = (elapsed * 0.36 + i * 0.33) % 1;
        const sp = steamPuffs[i];
        sp.position.y = 0.53 + cyc * 0.16;
        sp.position.x = -0.46 + Math.sin(elapsed * 1.8 + i) * 0.012;
        (sp.material as THREE.SpriteMaterial).opacity = Math.sin(cyc * Math.PI) * 0.16;
      }
      if (candleFlame) {
        const flicker = 1 + Math.sin(elapsed * 9.5) * 0.06 + Math.cos(elapsed * 14.2) * 0.04;
        candleFlame.scale.y = candleBaseScaleY * flicker;
      }
      if (treeArc) {
        treeArc.rotation.y = treeArcBaseRotY + Math.sin(elapsed * 0.55) * 0.004;
      }
      const dustAttr = dustGeo.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < dustCount; i += 1) {
        dustAttr.setY(i, 0.85 + (((dustSeed[i] * 0.13 + elapsed * 0.018) % 1) * 1.45));
      }
      dustAttr.needsUpdate = true;

      if (resonanceBoost > 0.001) {
        resonanceBoost = Math.max(0, resonanceBoost - dt * 1.15);
      }
      const preset = ROOM_ATMOSPHERES[stateRef.current.atmosphere];
      if (preset.lampPointIntensity > 0) {
        const coPresence = stateRef.current.partnerInRoom
          ? 0.14 + Math.sin(elapsed * 2.6) * 0.08
          : 0;
        const pulseScale =
          1 + Math.sin(elapsed * 2.1) * 0.03 + resonanceBoost * 0.45 + coPresence;
        lampHalo.scale.set(0.32 * pulseScale, 0.32 * pulseScale, 1);
        lampPointLight.intensity =
          preset.lampPointIntensity * (1 + resonanceBoost * 0.65 + coPresence * 0.5);
      }

      const mood = stateRef.current.atmosphere;
      if (mood === 'rainy_night' || mood === 'sunny_afternoon' || mood === 'sunset_blush') {
        skyTimer += dt;
        if (skyTimer >= 0.04 && skyCtx) {
          skyTimer = 0;
          paintSky(skyCtx, mood, elapsed);
          skyTex.needsUpdate = true;
        }
      }

      if (composer) {
        try {
          composer.render();
        } catch {
          composer.dispose();
          composerRT?.dispose();
          composer = null;
          bloomPass = null;
          composerRT = null;
          renderer.render(scene, camera);
        }
      } else {
        renderer.render(scene, camera);
      }
    }

    const animate = () => {
      if (disposed || !loopRunning) return;
      rafId = requestAnimationFrame(animate);
      const dt = Math.min(clock.getDelta(), 0.05);
      renderFrame(dt, clock.elapsedTime);
    };

    function startLoop() {
      if (disposed || loopRunning) return;
      loopRunning = true;
      clock.getDelta();
      rafId = requestAnimationFrame(animate);
    }

    const setPaused = (nextPaused: boolean) => {
      if (nextPaused) {
        loopRunning = false;
        cancelAnimationFrame(rafId);
        rafId = 0;
      } else {
        startLoop();
      }
    };

    runtimeRef.current = {
      applyAtmosphere,
      goToStation,
      triggerPulse: () => {
        resonanceBoost = 1;
      },
      setPaused,
      syncPrints,
      syncActiveSlot,
    };

    return () => {
      disposed = true;
      loopRunning = false;
      runtimeRef.current = null;
      cancelAnimationFrame(rafId);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
      window.removeEventListener('resize', onResize);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      polaroidEntries.clear();
      if (roomRoot) {
        roomRoot.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            obj.geometry?.dispose();
            const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
            for (const mat of mats) disposeMaterialMaps(mat);
          }
        });
        scene.remove(roomRoot);
      }
      for (const d of disposables) d.dispose();
      for (const sp of steamPuffs) (sp.material as THREE.Material).dispose();
      lampHaloMat.dispose();
      haloTex.dispose();
      dustGeo.dispose();
      dustMat.dispose();
      skyTex.dispose();
      envRT.dispose();
      composer?.dispose();
      composerRT?.dispose();
      renderer.dispose();
    };
  }, [reloadToken]);

  useEffect(() => {
    runtimeRef.current?.applyAtmosphere(atmosphere);
  }, [atmosphere]);

  useEffect(() => {
    runtimeRef.current?.goToStation(stationId);
  }, [stationId]);

  useEffect(() => {
    runtimeRef.current?.setPaused(paused);
  }, [paused]);

  useEffect(() => {
    if (warmPulseToken > 0) runtimeRef.current?.triggerPulse();
  }, [warmPulseToken]);

  useEffect(() => {
    runtimeRef.current?.syncPrints(prints);
  }, [prints]);

  useEffect(() => {
    runtimeRef.current?.syncActiveSlot(activeSlotIndex);
  }, [activeSlotIndex]);

  return (
    <div
      ref={hostRef}
      style={{
        width: '100vw',
        height: '100vh',
        overflow: 'hidden',
        backgroundColor: 'transparent',
        touchAction: 'none',
        userSelect: 'none',
        WebkitUserSelect: 'none',
      }}
    />
  );
}
