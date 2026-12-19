import { StyleSheet, View, type ViewStyle } from 'react-native';
import type { ThemeMode } from '../theme';

/**
 * LineIcon 閳?thin gold line icons drawn with plain Views (borders + rotated
 * line segments). The repo has no icon library (@expo/vector-icons /
 * react-native-svg are not dependencies) and adding one is out of scope, so
 * these glyphs are hand-drawn on a fixed 22x22 canvas and scaled as a whole.
 * Stroke width is uniform (1.6 on the 22 canvas) across every glyph.
 *
 * Colours are local constants (not theme tokens) per the ambient-glow polish
 * spec: dark gold #E9C48C / light gold #B8742A; tile dark
 * rgba(18,12,8,0.55) + 1px rgba(243,211,156,0.12), light
 * rgba(249,212,167,0.35) (light border inferred rgba(184,116,42,0.18)).
 * If these become design tokens later, move them into theme/tokens.ts.
 */
export type LineIconName =
  | 'link'
  | 'moon'
  | 'shield'
  | 'key'
  | 'bluetooth'
  | 'smile'
  | 'cloudUpload';

const CANVAS = 22;
const STROKE = 1.6;

export const LINE_ICON_GOLD: Record<ThemeMode, string> = {
  dark: '#E9C48C',
  light: '#B8742A',
};

const TILE_BG: Record<ThemeMode, string> = {
  dark: 'rgba(18,12,8,0.55)',
  light: 'rgba(249,212,167,0.35)',
};

const TILE_BORDER: Record<ThemeMode, string> = {
  dark: 'rgba(243,211,156,0.12)',
  light: 'rgba(184,116,42,0.18)',
};

interface LineProps {
  /** Centre x on the 22 canvas. */
  x: number;
  /** Centre y on the 22 canvas. */
  y: number;
  length: number;
  /** Degrees, clockwise (React Native rotate direction). */
  angle: number;
  color: string;
}

function Line({ x, y, length, angle, color }: LineProps) {
  return (
    <View
      style={[
        styles.line,
        {
          left: x - length / 2,
          top: y - STROKE / 2,
          width: length,
          backgroundColor: color,
          transform: [{ rotate: `${angle}deg` }],
        },
      ]}
    />
  );
}

function outline(color: string): ViewStyle {
  return { borderWidth: STROKE, borderColor: color, backgroundColor: 'transparent' };
}

function glyph(name: LineIconName, color: string) {
  switch (name) {
    case 'link':
      // Two overlapping rounded-rect links, offset diagonally (chain link).
      return (
        <>
          <View style={[styles.abs, outline(color), styles.linkPill, { left: 1, top: 6 }]} />
          <View style={[styles.abs, outline(color), styles.linkPill, { left: 10, top: 9.5 }]} />
        </>
      );
    case 'moon':
      // Crescent: clip container cuts both circles at their intersection
      // points, leaving the closed crescent outline (no background mask).
      return (
        <View style={[styles.abs, styles.moonClip]}>
          <View style={[styles.abs, outline(color), styles.moonOuter]} />
          <View style={[styles.abs, outline(color), styles.moonInner]} />
        </View>
      );
    case 'shield':
      return (
        <>
          <View style={[styles.abs, outline(color), styles.shieldBody]} />
          <Line x={7.5} y={16.75} length={8.9} angle={38} color={color} />
          <Line x={14.5} y={16.75} length={8.9} angle={-38} color={color} />
          <Line x={8.6} y={10} length={4.6} angle={45} color={color} />
          <Line x={12.6} y={8.4} length={7.4} angle={-45} color={color} />
        </>
      );
    case 'key':
      return (
        <>
          <View style={[styles.abs, outline(color), styles.keyRing]} />
          <Line x={13.8} y={13.8} length={11} angle={45} color={color} />
          <Line x={13.2} y={16.8} length={4.2} angle={-45} color={color} />
          <Line x={16.2} y={19.8} length={4.2} angle={-45} color={color} />
        </>
      );
    case 'bluetooth':
      // Bluetooth rune: vertical spine + two right-pointing triangles.
      return (
        <>
          <Line x={11} y={11} length={16.5} angle={90} color={color} />
          <Line x={13.8} y={5.4} length={7.4} angle={40} color={color} />
          <Line x={13.8} y={9.4} length={6.8} angle={-32} color={color} />
          <Line x={13.8} y={12.6} length={6.8} angle={32} color={color} />
          <Line x={13.8} y={16.6} length={7.4} angle={-40} color={color} />
        </>
      );
    case 'smile':
      return (
        <>
          <View style={[styles.abs, outline(color), styles.smileFace]} />
          <View style={[styles.abs, styles.smileEye, { left: 7, top: 8.5, backgroundColor: color }]} />
          <View style={[styles.abs, styles.smileEye, { left: 13, top: 8.5, backgroundColor: color }]} />
          <View style={[styles.abs, styles.smileMouthClip]}>
            <View style={[styles.abs, outline(color), styles.smileMouth]} />
          </View>
        </>
      );
    case 'cloudUpload':
      // Simplified single-dome cloud (the reference has a double bump; a
      // two-bump outline cannot be clipped cleanly with plain Views) with an
      // up arrow inside.
      return (
        <>
          <View style={[styles.abs, outline(color), styles.cloudBody]} />
          <Line x={11} y={14.2} length={5.6} angle={90} color={color} />
          <Line x={9.5} y={11.2} length={4} angle={-45} color={color} />
          <Line x={12.5} y={11.2} length={4} angle={45} color={color} />
        </>
      );
  }
}

export interface LineIconProps {
  name: LineIconName;
  mode?: ThemeMode;
  /** Rendered size in dp; the 22 canvas (and its stroke) scales with it. */
  size?: number;
  /** Overrides the per-mode gold. */
  color?: string;
}

export function LineIcon({ name, mode = 'dark', size = 22, color }: LineIconProps) {
  const strokeColor = color ?? LINE_ICON_GOLD[mode];
  const offset = (size - CANVAS) / 2;
  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ width: size, height: size }}
    >
      <View
        style={[
          styles.canvas,
          { left: offset, top: offset, transform: [{ scale: size / CANVAS }] },
        ]}
      >
        {glyph(name, strokeColor)}
      </View>
    </View>
  );
}

export interface LineIconTileProps {
  name: LineIconName;
  mode?: ThemeMode;
}

/** 44dp rounded-square tile (radius 14) with a centred 22dp line icon. */
export function LineIconTile({ name, mode = 'dark' }: LineIconTileProps) {
  return (
    <View
      style={[
        styles.tile,
        { backgroundColor: TILE_BG[mode], borderColor: TILE_BORDER[mode] },
      ]}
    >
      <LineIcon name={name} mode={mode} size={22} />
    </View>
  );
}

const styles = StyleSheet.create({
  abs: { position: 'absolute' },
  canvas: { position: 'absolute', width: CANVAS, height: CANVAS },
  line: { position: 'absolute', height: STROKE, borderRadius: STROKE / 2 },
  tile: {
    width: 44,
    height: 44,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  linkPill: { width: 11, height: 6.5, borderRadius: 3.25 },
  moonClip: {
    left: 3,
    top: 3,
    width: 11.2,
    height: 16,
    overflow: 'hidden',
    transform: [{ rotate: '-18deg' }],
  },
  moonOuter: { left: 0, top: 0, width: 16, height: 16, borderRadius: 8 },
  moonInner: { left: 5, top: 0.5, width: 15, height: 15, borderRadius: 7.5 },
  // Shield outline: rounded-top body with no bottom border, closed by two
  // diagonal lines meeting at the bottom point (see glyph()).
  shieldBody: {
    left: 3.5,
    top: 2.5,
    width: 15,
    height: 11.5,
    borderTopLeftRadius: 5,
    borderTopRightRadius: 5,
    borderBottomWidth: 0,
  },
  keyRing: { left: 2, top: 2, width: 9, height: 9, borderRadius: 4.5 },
  smileFace: { left: 2.5, top: 2.5, width: 17, height: 17, borderRadius: 8.5 },
  smileEye: { width: 2, height: 2, borderRadius: 1 },
  smileMouthClip: { left: 6.5, top: 11.5, width: 9, height: 4, overflow: 'hidden' },
  smileMouth: { left: 0, top: -5, width: 9, height: 9, borderRadius: 4.5 },
  cloudBody: {
    left: 2.5, top: 4.5, width: 17, height: 13.5,
    borderTopLeftRadius: 8.5,
    borderTopRightRadius: 8.5,
    borderBottomLeftRadius: 5,
    borderBottomRightRadius: 5,
  },
});
