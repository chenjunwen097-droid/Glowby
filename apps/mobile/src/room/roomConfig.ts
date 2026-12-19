/**
 * In-room camera stations and baked-light atmosphere rig for `/room`.
 *
 * The camera lives inside the room: a free 360° look-around at the center
 * station, plus six focus stations the view glides toward when a prop is
 * tapped. Atmosphere presets drive the baked lightmap intensity, fog,
 * hemisphere/window/lamp lights, bloom, and exposure as one rig.
 */

import type { RoomAtmosphere } from '../contracts/api';

export const ROOM_CAMERA_FOV_DEG = 52;

export type RoomStationId =
  | 'center'
  | 'desk'
  | 'bookshelf'
  | 'photowall'
  | 'sofa'
  | 'bed'
  | 'door';

export interface RoomStationSpec {
  id: RoomStationId;
  label: string;
  hint: string;
  /** Camera position, three.js Y-up (x east, y up, z south). */
  position: readonly [number, number, number];
  lookAt: readonly [number, number, number];
  fov: number;
  /** null = unrestricted 360° look-around; otherwise a ±degree yaw bound. */
  yawLimitDeg: number | null;
  pitchMinDeg: number;
  pitchMaxDeg: number;
}

export const ROOM_STATION_ORDER: readonly RoomStationId[] = [
  'center',
  'desk',
  'bookshelf',
  'photowall',
  'sofa',
  'bed',
  'door',
];

export const ROOM_STATIONS: Record<RoomStationId, RoomStationSpec> = {
  center: {
    id: 'center',
    label: '全屋环视',
    hint: '单指左右拖动 360° 环视整间屋子 · 轻触器物平滑走近',
    position: [0, 1.48, 0.42],
    lookAt: [-0.15, 1.24, -1.65],
    fov: ROOM_CAMERA_FOV_DEG,
    yawLimitDeg: null,
    pitchMinDeg: -20,
    pitchMaxDeg: 20,
  },
  desk: {
    id: 'desk',
    label: '窗前书桌',
    hint: '轻触暖灯传递共鸣 · 轻触胶片暗盒显影冲印',
    position: [-0.92, 1.4, -0.48],
    lookAt: [-0.08, 1.18, -1.72],
    fov: ROOM_CAMERA_FOV_DEG,
    yawLimitDeg: 32,
    pitchMinDeg: -22,
    pitchMaxDeg: 18,
  },
  bookshelf: {
    id: 'bookshelf',
    label: '胡桃木书架',
    hint: '轻触麦麦聊聊心事',
    position: [-0.72, 1.4, 0.42],
    lookAt: [1.24, 1.3, -1.86],
    fov: ROOM_CAMERA_FOV_DEG,
    yawLimitDeg: 28,
    pitchMinDeg: -20,
    pitchMaxDeg: 18,
  },
  photowall: {
    id: 'photowall',
    label: '晾片照片墙',
    hint: '轻触挂墙拍立得翻转看背面手记 · 轻触暗房台打开胶片冲印',
    position: [-0.28, 1.44, 0.72],
    lookAt: [-2.12, 1.22, -0.22],
    fov: ROOM_CAMERA_FOV_DEG,
    yawLimitDeg: 32,
    pitchMinDeg: -18,
    pitchMaxDeg: 18,
  },
  sofa: {
    id: 'sofa',
    label: '沙发与小猫',
    hint: '橘白小猫在燕麦布艺沙发与针织毯上轻轻呼吸 · 茶几琥珀烛光静静守候',
    position: [0.96, 1.44, 1.18],
    lookAt: [-1.02, 0.72, 0.42],
    fov: ROOM_CAMERA_FOV_DEG,
    yawLimitDeg: 32,
    pitchMinDeg: -18,
    pitchMaxDeg: 18,
  },
  bed: {
    id: 'bed',
    label: '休憩床铺',
    hint: '温润胡桃木与燕麦炭灰拼色床铺 · 床头暖光壁灯柔和漫射',
    position: [-0.94, 1.44, -0.46],
    lookAt: [1.42, 1.06, 0.44],
    fov: ROOM_CAMERA_FOV_DEG,
    yawLimitDeg: 30,
    pitchMinDeg: -18,
    pitchMaxDeg: 18,
  },
  door: {
    id: 'door',
    label: '玄关房门',
    hint: '实木雕板门与暖光磨砂气窗 · 再次轻触房门可离开房间',
    position: [-0.12, 1.46, 0.36],
    lookAt: [2.26, 1.28, -0.92],
    fov: ROOM_CAMERA_FOV_DEG,
    yawLimitDeg: 28,
    pitchMinDeg: -18,
    pitchMaxDeg: 20,
  },
};

/**
 * Rubber-band soft clamp: past the bound the offset keeps moving a little
 * with tanh falloff, so a bounded station never feels like hitting glass.
 */
export function softClampAngle(offsetRad: number, minRad: number, maxRad: number): number {
  if (offsetRad < minRad) {
    return minRad - Math.tanh((minRad - offsetRad) * 3.2) * 0.08;
  }
  if (offsetRad > maxRad) {
    return maxRad + Math.tanh((offsetRad - maxRad) * 3.2) * 0.08;
  }
  return offsetRad;
}

export interface AtmosphereLightingPreset {
  id: RoomAtmosphere;
  label: string;
  description: string;
  swatchHex: string;
  /** Scene background and fog colour. */
  backgroundHex: string;
  fogDensity: number;
  /** Baked lightmap strength for this mood. */
  lightMapIntensity: number;
  envIntensity: number;
  hemiSkyHex: string;
  hemiGroundHex: string;
  hemiIntensity: number;
  windowLightHex: string;
  windowLightIntensity: number;
  lampPointIntensity: number;
  bulbEmissiveIntensity: number;
  /** Desk-lamp shade emissive; zero in daylight. */
  shadeEmissiveIntensity: number;
  /** Night-sky backdrop emissive when the painted sky is shown. */
  skyEmissiveIntensity: number;
  bloomStrength: number;
  bloomRadius: number;
  bloomThreshold: number;
  exposure: number;
}

export const ROOM_ATMOSPHERE_ORDER: readonly RoomAtmosphere[] = [
  'morning_glow',
  'sunny_afternoon',
  'sunset_blush',
  'warm_lamp',
  'rainy_night',
];

export const ROOM_ATMOSPHERES: Record<RoomAtmosphere, AtmosphereLightingPreset> = {
  morning_glow: {
    id: 'morning_glow',
    label: '清晨微光',
    description: '微亮暖杏透过北窗洒在木桌',
    swatchHex: '#F0C493',
    backgroundHex: '#241D17',
    fogDensity: 0.012,
    lightMapIntensity: 1.25,
    envIntensity: 0.65,
    hemiSkyHex: '#FFE5B8',
    hemiGroundHex: '#4A3828',
    hemiIntensity: 0.72,
    windowLightHex: '#FFD699',
    windowLightIntensity: 1.35,
    lampPointIntensity: 0.65,
    bulbEmissiveIntensity: 1.4,
    shadeEmissiveIntensity: 0.95,
    skyEmissiveIntensity: 0.92,
    bloomStrength: 0.22,
    bloomRadius: 0.5,
    bloomThreshold: 0.88,
    exposure: 1.04,
  },
  sunny_afternoon: {
    id: 'sunny_afternoon',
    label: '晴空午后',
    description: '柔和午后斜照，安静写信',
    swatchHex: '#EED1A2',
    backgroundHex: '#2B251F',
    fogDensity: 0.008,
    lightMapIntensity: 0.65,
    envIntensity: 0.85,
    hemiSkyHex: '#E6F2FF',
    hemiGroundHex: '#6B5440',
    hemiIntensity: 1.2,
    windowLightHex: '#FFF8E8',
    windowLightIntensity: 1.85,
    lampPointIntensity: 0,
    bulbEmissiveIntensity: 0.08,
    shadeEmissiveIntensity: 0,
    skyEmissiveIntensity: 0.78,
    bloomStrength: 0.22,
    bloomRadius: 0.5,
    bloomThreshold: 0.88,
    exposure: 1.04,
  },
  sunset_blush: {
    id: 'sunset_blush',
    label: '红晕晚霞',
    description: '橘粉余晖与书桌暖灯交融',
    swatchHex: '#D9865F',
    backgroundHex: '#221614',
    fogDensity: 0.015,
    lightMapIntensity: 1.65,
    envIntensity: 0.52,
    hemiSkyHex: '#FF9E7D',
    hemiGroundHex: '#38241C',
    hemiIntensity: 0.55,
    windowLightHex: '#FF7E5F',
    windowLightIntensity: 1.25,
    lampPointIntensity: 1.1,
    bulbEmissiveIntensity: 3.2,
    shadeEmissiveIntensity: 0.95,
    skyEmissiveIntensity: 1.25,
    bloomStrength: 0.22,
    bloomRadius: 0.5,
    bloomThreshold: 0.88,
    exposure: 1.04,
  },
  warm_lamp: {
    id: 'warm_lamp',
    label: '深夜暖灯',
    description: '2400K 琥珀台灯与深靛窗夜',
    swatchHex: '#F59E2D',
    backgroundHex: '#120E0B',
    fogDensity: 0.008,
    lightMapIntensity: 2.3,
    envIntensity: 0.38,
    hemiSkyHex: '#FFD298',
    hemiGroundHex: '#5A3B22',
    hemiIntensity: 0.15,
    windowLightHex: '#8CA8D8',
    windowLightIntensity: 0.14,
    lampPointIntensity: 1.38,
    bulbEmissiveIntensity: 3.2,
    shadeEmissiveIntensity: 0.95,
    skyEmissiveIntensity: 1.35,
    bloomStrength: 0.22,
    bloomRadius: 0.5,
    bloomThreshold: 0.88,
    exposure: 1.04,
  },
  rainy_night: {
    id: 'rainy_night',
    label: '雨夜窗景',
    description: '冷靛蓝雨夜反差，暖灯守候',
    swatchHex: '#4E75B8',
    backgroundHex: '#101318',
    fogDensity: 0.01,
    lightMapIntensity: 2.05,
    envIntensity: 0.36,
    hemiSkyHex: '#B8CCE6',
    hemiGroundHex: '#4A3828',
    hemiIntensity: 0.16,
    windowLightHex: '#6B93C8',
    windowLightIntensity: 0.28,
    lampPointIntensity: 1.38,
    bulbEmissiveIntensity: 3.2,
    shadeEmissiveIntensity: 0.95,
    skyEmissiveIntensity: 1.25,
    bloomStrength: 0.22,
    bloomRadius: 0.5,
    bloomThreshold: 0.88,
    exposure: 1.04,
  },
};
