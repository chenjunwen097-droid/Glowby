import { StyleSheet, View, type ViewStyle } from 'react-native';
import type { ThemeMode } from '../theme';

/**
 * LineIcon - thin gold line icons drawn with plain Views. The repo has no
 * icon library (@expo/vector-icons / react-native-svg are not dependencies)
 * and adding one is out of scope, so these glyphs are hand-drawn on a fixed
 * 22x22 canvas and scaled as a whole.
 *
 * Geometry rule (2026-12-19 fix): every stroke is a segment between two
 * explicit endpoints, and curves are arcs sampled into short segments, so
 * joints meet exactly instead of relying on centre/angle guesses or clip
 * boxes. The previous centre/angle + clip construction left glyphs visibly
 * incomplete at tile size: bluetooth was missing its left crossing diagonals
 * (read as a "B"), the link capsules barely touched, the shield diagonals
 * stepped in from the side walls, the cloud arrow head floated off its
 * shaft, and the moon occupied only half the canvas width. Glyphs now fill
 * a consistent ~17-19dp box on the canvas and the stroke is 1.9 (was 1.6)
 * so they stay complete in the 44dp tile in both modes.
 *
 * Colours are local constants (not theme tokens) per the ambient-glow polish
 * spec: dark gold #E9C48C / light gold #AC6A24 (darkened from #B8742A,
 * which sat at ~3.2:1 on the light tile and washed out); tile dark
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
  | 'cloudUpload'
  | 'heart';

const CANVAS = 22;
const STROKE = 1.9;

export const LINE_ICON_GOLD: Record<ThemeMode, string> = {
  dark: '#E9C48C',
  light: '#AC6A24',
};

const TILE_BG: Record<ThemeMode, string> = {
  dark: 'rgba(18,12,8,0.55)',
  light: 'rgba(249,212,167,0.35)',
};

const TILE_BORDER: Record<ThemeMode, string> = {
  dark: 'rgba(243,211,156,0.12)',
  light: 'rgba(184,116,42,0.18)',
};

/** A point on the 22 canvas: [x, y], origin top-left. */
type Point = readonly [number, number];

interface SegmentProps {
  from: Point;
  to: Point;
  color: string;
}

/** One straight stroke between two exact endpoints. The box extends one stroke past the endpoints so the round caps overlap at joints; without it short arc chords render as dotted pills with wedge gaps on the outer edge. */
function Segment({ from, to, color }: SegmentProps) {
  const dx = to[0] - from[0];
  const dy = to[1] - from[1];
  const length = Math.hypot(dx, dy);
  const angle = (Math.atan2(dy, dx) * 180) / Math.PI;
  return (
    <View
      style={[
        styles.line,
        {
          left: (from[0] + to[0]) / 2 - (length + STROKE) / 2,
          top: (from[1] + to[1]) / 2 - STROKE / 2,
          width: length + STROKE,
          backgroundColor: color,
          transform: [{ rotate: `${angle}deg` }],
        },
      ]}
    />
  );
}

interface PolylineProps {
  points: readonly Point[];
  color: string;
  closed?: boolean;
}

function Polyline({ points, color, closed = false }: PolylineProps) {
  const segments = points.slice(1).map((point, index) => (
    <Segment key={index} from={points[index]} to={point} color={color} />
  ));
  if (closed && points.length > 2) {
    segments.push(
      <Segment
        key="close"
        from={points[points.length - 1]}
        to={points[0]}
        color={color}
      />,
    );
  }
  return <>{segments}</>;
}

/**
 * Sample a circular arc into polyline points. Angles are degrees in screen
 * coordinates (0 = east, increasing clockwise). Pass an end angle beyond
 * +/-360 or below the start to control which way around the circle the arc
 * travels.
 */
function arc(
  cx: number,
  cy: number,
  radius: number,
  startDeg: number,
  endDeg: number,
  steps: number,
): Point[] {
  const points: Point[] = [];
  for (let i = 0; i <= steps; i += 1) {
    const angle = ((startDeg + ((endDeg - startDeg) * i) / steps) * Math.PI) / 180;
    points.push([cx + radius * Math.cos(angle), cy + radius * Math.sin(angle)]);
  }
  return points;
}

function rotatePoints(points: readonly Point[], degrees: number): Point[] {
  const angle = (degrees * Math.PI) / 180;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return points.map(([x, y]) => [
    CANVAS / 2 + (x - CANVAS / 2) * cos - (y - CANVAS / 2) * sin,
    CANVAS / 2 + (x - CANVAS / 2) * sin + (y - CANVAS / 2) * cos,
  ]);
}

function outline(color: string): ViewStyle {
  return { borderWidth: STROKE, borderColor: color, backgroundColor: 'transparent' };
}

function glyph(name: LineIconName, color: string) {
  switch (name) {
    case 'link':
      // Two facing "C" brackets joined by a centre bar (link-2 style). The
      // previous pair of horizontal capsules only touched at one corner and
      // read as two separate pills.
      return (
        <>
          <Polyline
            color={color}
            points={[[9.9, 5.5], [7, 5.5], ...arc(7, 11, 5.5, -90, -270, 14).slice(1), [9.9, 16.5]]}
          />
          <Polyline
            color={color}
            points={[[12.1, 5.5], [15, 5.5], ...arc(15, 11, 5.5, -90, 90, 14).slice(1), [12.1, 16.5]]}
          />
          <Segment from={[7.5, 11]} to={[14.5, 11]} color={color} />
        </>
      );
    case 'moon': {
      // Crescent from two arcs sharing the same tip points: outer circle
      // centre (12.5, 11) r8.5, inner circle centre (15.5, 11) r6.96; both
      // pass through (17.96, 4.49) and (17.96, 17.51), so the tips close.
      const points = rotatePoints(
        [...arc(12.5, 11, 8.5, -50, -310, 22), ...arc(15.5, 11, 6.96, 69.3, 290.7, 18)],
        -8,
      );
      return <Polyline color={color} points={points} closed />;
    }
    case 'shield':
      // One closed outline: rounded top corners, straight sides, diagonals
      // meeting at the bottom point, so no step between wall and diagonal.
      return (
        <>
          <Polyline
            color={color}
            closed
            points={[
              ...arc(7, 6, 3, 180, 270, 6),
              [15, 3],
              ...arc(15, 6, 3, -90, 0, 6).slice(1),
              [18, 12.5],
              [11, 19.5],
              [4, 12.5],
            ]}
          />
          <Polyline color={color} points={[[7.8, 10.8], [10.2, 13.2], [14.6, 7.8]]} />
        </>
      );
    case 'key':
      // Ring plus a diagonal shaft; both teeth start exactly on the shaft
      // and protrude to one side only.
      return (
        <>
          <View style={[styles.abs, outline(color), styles.keyRing]} />
          <Segment from={[10.2, 10.2]} to={[18, 18]} color={color} />
          <Segment from={[14.6, 14.6]} to={[12.48, 16.72]} color={color} />
          <Segment from={[18, 18]} to={[15.88, 20.12]} color={color} />
        </>
      );
    case 'bluetooth':
      // Full bluetooth rune as a single polyline, including the diagonals
      // that cross the spine to the left; without them it reads as a "B".
      return (
        <Polyline
          color={color}
          points={[[6, 6], [16, 16], [11, 20], [11, 2], [16, 6], [6, 16]]}
        />
      );
    case 'smile':
      return (
        <>
          <View style={[styles.abs, outline(color), styles.smileFace]} />
          <View style={[styles.abs, styles.smileEye, { left: 6.3, top: 8, backgroundColor: color }]} />
          <View style={[styles.abs, styles.smileEye, { left: 13.3, top: 8, backgroundColor: color }]} />
          <Polyline color={color} points={arc(11, 11.2, 4.6, 30, 150, 12)} />
        </>
      );
    case 'cloudUpload':
      // Two-bump cloud outline: small arc centre (6.5, 13) r4.5 and big arc
      // centre (13.5, 11.5) r6.5 intersect at (7.66, 8.65), where the arcs
      // join; the closing segment is the flat cloud base. The arrow head
      // tip sits on the shaft so the arrow is one connected shape.
      return (
        <>
          <Polyline
            color={color}
            closed
            points={[...arc(6.5, 13, 4.5, 90, 284.9, 16), ...arc(13.5, 11.5, 6.5, 205.9, 425, 22).slice(1)]}
          />
          <Segment from={[11, 16.4]} to={[11, 10.4]} color={color} />
          <Segment from={[11, 9.8]} to={[8.2, 12.6]} color={color} />
          <Segment from={[11, 9.8]} to={[13.8, 12.6]} color={color} />
        </>
      );
    case 'heart':
      // Two lobe arcs whose circles intersect at the top dip (11, 7.35),
      // joined by diagonals to the bottom point. Replaces the thin text
      // glyph that used to stand in for the pink quote heart.
      return (
        <Polyline
          color={color}
          closed
          points={[...arc(7.2, 8.6, 4, -18.2, -210, 16), [11, 19], ...arc(14.8, 8.6, 4, 30, -161.8, 16)]}
        />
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

/** 44dp rounded-square tile (radius 14) with a centred 24dp line icon. */
export function LineIconTile({ name, mode = 'dark' }: LineIconTileProps) {
  return (
    <View
      style={[
        styles.tile,
        { backgroundColor: TILE_BG[mode], borderColor: TILE_BORDER[mode] },
      ]}
    >
      <LineIcon name={name} mode={mode} size={24} />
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
  keyRing: { left: 2, top: 2, width: 10, height: 10, borderRadius: 5 },
  smileFace: { left: 2, top: 2, width: 18, height: 18, borderRadius: 9 },
  smileEye: { width: 2.4, height: 2.4, borderRadius: 1.2 },
});
