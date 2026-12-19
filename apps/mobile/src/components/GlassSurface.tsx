import type { ReactNode } from 'react';
import { Image, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useThemeMode, type ThemeMode } from '../theme';
import { getSurfaceStyleContract, type SurfaceLevel } from './surfaceStyles';

export interface GlassSurfaceProps {
  level?: SurfaceLevel;
  mode?: ThemeMode;
  borderRadius?: number;
  hasExplicitHeight?: boolean;
  opaque?: boolean;
  style?: StyleProp<ViewStyle>;
  contentStyle?: StyleProp<ViewStyle>;
  children?: ReactNode;
}

/**
 * Tiered frosted-glass container implementing Surface L1 / L2 / L3 (`spec.md` §1.3 & §6).
 */
export function GlassSurface({
  level = 'L2',
  mode: modeOverride,
  borderRadius,
  hasExplicitHeight = false,
  opaque = false,
  style,
  contentStyle,
  children,
}: GlassSurfaceProps) {
  const mode = useThemeMode(modeOverride);
  const contract = getSurfaceStyleContract(level, mode, {
    borderRadius,
    hasExplicitHeight,
    opaque,
  });

  const innerBody = (
    <View style={[contract.contentStyle, contentStyle]}>
      {contract.backgroundGradient ? (
        <LinearGradient
          colors={contract.backgroundGradient}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
        />
      ) : null}
      {contract.glowAlpha > 0 ? (
        <Image
          source={require('../../assets/home/amber-glow-soft.png')}
          tintColor={contract.glowColor}
          pointerEvents="none"
          style={[
            styles.topLeftGlow,
            {
              opacity: contract.glowAlpha,
            },
          ]}
          resizeMode="contain"
        />
      ) : null}
      {contract.ambientGlowAlpha > 0 ? (
        <Image
          source={require('../../assets/home/amber-glow-soft.png')}
          tintColor={contract.glowColor}
          pointerEvents="none"
          style={[
            styles.bottomRightGlow,
            {
              opacity: contract.ambientGlowAlpha,
            },
          ]}
          resizeMode="contain"
        />
      ) : null}
      {contract.borderGradient ? (
        <>
          <LinearGradient
            colors={contract.innerShade}
            start={{ x: 0, y: 0.35 }}
            end={{ x: 0, y: 1 }}
            style={StyleSheet.absoluteFill}
            pointerEvents="none"
          />
          <View
            pointerEvents="none"
            style={[styles.rimHighlight, { backgroundColor: contract.rimHighlight }]}
          />
        </>
      ) : null}
      {children}
    </View>
  );

  if (!contract.borderGradient) {
    return <View style={[contract.outerStyle, style]}>{innerBody}</View>;
  }

  return (
    <View style={[contract.outerStyle, style]}>
      <LinearGradient
        colors={contract.borderGradient}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={[
          hasExplicitHeight ? styles.flexFill : undefined,
          {
            borderRadius: contract.borderRadius,
            padding: contract.borderWidth,
          },
        ]}
      >
        {innerBody}
      </LinearGradient>
    </View>
  );
}

export const Surface = GlassSurface;

const styles = StyleSheet.create({
  flexFill: {
    flex: 1,
  },
  topLeftGlow: {
    position: 'absolute',
    top: -48,
    left: -48,
    width: 160,
    height: 160,
    borderRadius: 80,
  },
  bottomRightGlow: {
    position: 'absolute',
    bottom: -64,
    right: -56,
    width: 200,
    height: 200,
    borderRadius: 100,
  },
  rimHighlight: {
    position: 'absolute',
    top: 0,
    left: 18,
    right: 18,
    height: StyleSheet.hairlineWidth,
    opacity: 0.55,
  },
});
