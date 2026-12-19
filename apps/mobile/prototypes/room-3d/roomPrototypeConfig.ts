/**
 * TimeMate PROTO-02 — Validated Lighting, Camera & Atmosphere Spec (ADR-0004 / spec.md §1.1).
 * Liftable into FE-11 (#20).
 */

import type { RoomAtmosphere } from '../../src/contracts/api';

export const ROOM_CAMERA_FOV_DEG = 52;

export interface CameraStation {
  id: string;
  label: string;
  position: readonly [number, number, number];
  target: readonly [number, number, number];
}

/**
 * Coordinates in Three.js Y-up meters (x = East, y = Up, z = South).
 * Default `overview` uses a 3/4 diagonal framing that captures North wall, West photo wall,
 * roof beams, desk lamp hero zone, sofa/cat, bed corner, bookshelf MaMai, and entry door.
 */
export const ROOM_CAMERA_STATIONS: readonly CameraStation[] = [
  {
    id: 'overview',
    label: '全景 3/4',
    position: [3.25, 1.88, 3.05],
    target: [-0.62, 1.05, -0.78],
  },
  {
    id: 'lamp_desk',
    label: '暖灯书桌',
    position: [-0.24, 1.44, -0.18],
    target: [-0.95, 0.96, -1.72],
  },
  {
    id: 'darkroom',
    label: '胶片暗房',
    position: [-0.22, 1.32, -0.62],
    target: [-0.62, 0.80, -1.74],
  },
  {
    id: 'photo_wall',
    label: '照片墙',
    position: [-0.25, 1.64, 0.12],
    target: [-2.35, 1.68, 0.04],
  },
  {
    id: 'mamai',
    label: '麦麦书架',
    position: [0.86, 1.36, -0.52],
    target: [0.76, 1.24, -1.94],
  },
  {
    id: 'window_vinyl',
    label: '窗景唱片',
    position: [0.28, 1.56, -0.18],
    target: [-0.42, 1.42, -2.02],
  },
  {
    id: 'sofa_cat',
    label: '沙发小猫',
    position: [0.35, 1.18, 0.85],
    target: [-1.72, 0.56, 0.02],
  },
  {
    id: 'door',
    label: '玄关房门',
    position: [0.65, 1.38, -0.18],
    target: [1.72, 1.06, -2.14],
  },
];

export interface AtmosphereLightingPreset {
  id: RoomAtmosphere;
  label: string;
  backgroundHex: number;
  hemiSkyHex: number;
  hemiGroundHex: number;
  hemiIntensity: number;
  envIntensity: number;
  lampIntensity: number;
  lampColorHex: number;
  lampDistance: number;
  windowFillHex: number;
  windowFillIntensity: number;
  bloomStrength: number;
  bloomThreshold: number;
  skyTintHex: number;
  exposure: number;
}

/**
 * All dark/night presets strictly enforce ADR-0004 anti-plastic lighting:
 *   - No ceiling fill light
 *   - HemisphereLight.intensity = 0.08 on hero `warm_lamp`
 *   - scene.environmentIntensity = 0.28 on hero `warm_lamp`
 *   - Selective Warm Bloom threshold = 0.82, intensity = 0.24
 */
export const ROOM_ATMOSPHERES: Record<RoomAtmosphere, AtmosphereLightingPreset> = {
  warm_lamp: {
    id: 'warm_lamp',
    label: '深夜暖灯',
    backgroundHex: 0x0c0907,
    hemiSkyHex: 0x3b4d70,
    hemiGroundHex: 0x26170e,
    hemiIntensity: 0.08,
    envIntensity: 0.28,
    lampIntensity: 4.4,
    lampColorHex: 0xff9e40,
    lampDistance: 6.2,
    windowFillHex: 0x233f75,
    windowFillIntensity: 1.35,
    bloomStrength: 0.24,
    bloomThreshold: 0.82,
    skyTintHex: 0xbad2ff,
    exposure: 0.96,
  },
  rainy_night: {
    id: 'rainy_night',
    label: '微雨夜',
    backgroundHex: 0x070c16,
    hemiSkyHex: 0x2e4e85,
    hemiGroundHex: 0x161210,
    hemiIntensity: 0.07,
    envIntensity: 0.22,
    lampIntensity: 4.6,
    lampColorHex: 0xff9536,
    lampDistance: 5.8,
    windowFillHex: 0x3c6ec4,
    windowFillIntensity: 2.3,
    bloomStrength: 0.26,
    bloomThreshold: 0.82,
    skyTintHex: 0x6ea0f5,
    exposure: 0.94,
  },
  sunset_blush: {
    id: 'sunset_blush',
    label: '日落晚霞',
    backgroundHex: 0x18100f,
    hemiSkyHex: 0xd98762,
    hemiGroundHex: 0x2e1a12,
    hemiIntensity: 0.14,
    envIntensity: 0.34,
    lampIntensity: 7.4,
    lampColorHex: 0xffa64a,
    lampDistance: 5.8,
    windowFillHex: 0xe68452,
    windowFillIntensity: 3.1,
    bloomStrength: 0.22,
    bloomThreshold: 0.84,
    skyTintHex: 0xffad88,
    exposure: 1.06,
  },
  sunny_afternoon: {
    id: 'sunny_afternoon',
    label: '午后晴光',
    backgroundHex: 0x1c1712,
    hemiSkyHex: 0xe8d9c0,
    hemiGroundHex: 0x453122,
    hemiIntensity: 0.22,
    envIntensity: 0.42,
    lampIntensity: 3.0,
    lampColorHex: 0xffbb72,
    lampDistance: 4.5,
    windowFillHex: 0xfff0d4,
    windowFillIntensity: 4.6,
    bloomStrength: 0.16,
    bloomThreshold: 0.88,
    skyTintHex: 0xfff3de,
    exposure: 1.02,
  },
  morning_glow: {
    id: 'morning_glow',
    label: '晨光微亮',
    backgroundHex: 0x181412,
    hemiSkyHex: 0xf4cfa6,
    hemiGroundHex: 0x3b2a1e,
    hemiIntensity: 0.18,
    envIntensity: 0.36,
    lampIntensity: 4.5,
    lampColorHex: 0xffb363,
    lampDistance: 5.0,
    windowFillHex: 0xffdfba,
    windowFillIntensity: 3.6,
    bloomStrength: 0.18,
    bloomThreshold: 0.86,
    skyTintHex: 0xffe4c4,
    exposure: 1.04,
  },
};
