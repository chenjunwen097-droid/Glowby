import { StyleSheet, View } from 'react-native';
import {
  Bluetooth,
  CloudUpload,
  Heart,
  KeyRound,
  Link2,
  Moon,
  ShieldCheck,
  Smile,
  type LucideIcon,
} from 'lucide-react-native';
import type { ThemeMode } from '../theme';

/**
 * AppIcon - gold line icons backed by Lucide SVG paths (lucide-react-native
 * on react-native-svg). Replaces the hand-drawn View-based LineIcon, whose
 * segment/clip construction rendered incomplete glyphs at tile size.
 *
 * Colours stay local constants per the ambient-glow polish spec: dark gold
 * #E9C48C / light gold #AC6A24; tile dark rgba(18,12,8,0.55) + 1px
 * rgba(243,211,156,0.12), light rgba(249,212,167,0.35) with border
 * rgba(184,116,42,0.18). If these become design tokens later, move them
 * into theme/tokens.ts.
 */
export type AppIconName =
  | 'link'
  | 'moon'
  | 'shield'
  | 'key'
  | 'bluetooth'
  | 'smile'
  | 'cloudUpload'
  | 'heart';

const GLYPHS: Record<AppIconName, LucideIcon> = {
  link: Link2,
  moon: Moon,
  shield: ShieldCheck,
  key: KeyRound,
  bluetooth: Bluetooth,
  smile: Smile,
  cloudUpload: CloudUpload,
  heart: Heart,
};

export const APP_ICON_GOLD: Record<ThemeMode, string> = {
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

export interface AppIconProps {
  name: AppIconName;
  mode?: ThemeMode;
  /** Rendered size in dp. */
  size?: number;
  /** Overrides the per-mode gold. */
  color?: string;
  strokeWidth?: number;
}

export function AppIcon({
  name,
  mode = 'dark',
  size = 22,
  color,
  strokeWidth = 1.8,
}: AppIconProps) {
  const Glyph = GLYPHS[name];
  return (
    <Glyph
      size={size}
      color={color ?? APP_ICON_GOLD[mode]}
      strokeWidth={strokeWidth}
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    />
  );
}

export interface AppIconTileProps {
  name: AppIconName;
  mode?: ThemeMode;
}

/** 44dp rounded-square tile (radius 14) with a centred 24dp line icon. */
export function AppIconTile({ name, mode = 'dark' }: AppIconTileProps) {
  return (
    <View
      style={[
        styles.tile,
        { backgroundColor: TILE_BG[mode], borderColor: TILE_BORDER[mode] },
      ]}
    >
      <AppIcon name={name} mode={mode} size={24} />
    </View>
  );
}

const styles = StyleSheet.create({
  tile: {
    width: 44,
    height: 44,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
