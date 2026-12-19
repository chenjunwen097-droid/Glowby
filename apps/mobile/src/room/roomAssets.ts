import type { ImageSourcePropType } from 'react-native';
import type { RoomAtmosphere } from '../contracts/api';

export const ROOM_OVERVIEW_COVER: ImageSourcePropType = require('../../assets/room/room-overview-cover.webp');

export const ROOM_BACKDROP_SOURCES: Record<RoomAtmosphere, ImageSourcePropType> = {
  morning_glow: require('../../assets/room/backdrop-morning_glow.webp'),
  sunny_afternoon: require('../../assets/room/backdrop-sunny_afternoon.webp'),
  sunset_blush: require('../../assets/room/backdrop-sunset_blush.webp'),
  warm_lamp: require('../../assets/room/backdrop-warm_lamp.webp'),
  rainy_night: require('../../assets/room/backdrop-rainy_night.webp'),
};

export const ROOM_GLB_ASSET_MODULE: number = require('../../assets/room/immersive-room.glb');
export const ROOM_SKY_BOKEH_MODULE: number = require('../../assets/room/tex_window_sky_bokeh.webp');
export const ROOM_TREES_DOF_MODULE: number = require('../../assets/room/tex_window_trees_dof_rgba.webp');
