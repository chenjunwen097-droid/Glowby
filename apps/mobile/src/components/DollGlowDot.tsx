import { Image, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { getDollLightVisual, useBreathingOpacity } from '../theme/breathingClock';
import { dollDotColors, useThemeMode, type DollLightState } from '../theme';

export interface DollGlowDotProps {
  state: DollLightState;
  dndEnabled?: boolean;
  size?: number;
  /** 亮度 0.1–1（滑条联动灯点，默认 1）；只缩放不透明度。 */
  brightness?: number;
  style?: StyleProp<ViewStyle>;
}

/**
 * Synchronized doll light indicator driven by the single global 4s breathing clock
 * (floor 0.15) and tinted `glow-dot.png` distance-field alpha mask.
 * 颜色照旧版双色：核心 core / 芯层 glow 均以边缘采样定义色为基准，
 * 浅色加深增强（见 tokens.dollDotColors）；亮度滑条联动 8 灯点。
 */
export function DollGlowDot({
  state,
  dndEnabled = false,
  size = 10,
  brightness = 1,
  style,
}: DollGlowDotProps) {
  const mode = useThemeMode();
  const visual = getDollLightVisual(state, { dndEnabled });
  const breathingOpacity = useBreathingOpacity();
  const { coreColor, glowColor } = dollDotColors(mode === 'dark', visual.state);

  if (visual.isOutlineOnly) {
    return (
      <View
        style={[
          styles.center,
          {
            width: size,
            height: size,
            borderRadius: size / 2,
            backgroundColor: '#000000',
            borderWidth: StyleSheet.hairlineWidth,
            borderColor: 'rgba(255,255,255,0.28)',
          },
          style,
        ]}
      />
    );
  }

  const effectiveOpacity = (visual.shouldPulse ? breathingOpacity : 0.72) * brightness;
  const haloSize = size * 2.4;

  return (
    <View style={[styles.center, { width: haloSize, height: haloSize }, style]}>
      <Image
        source={require('../../assets/doll/glow-dot.png')}
        tintColor={glowColor}
        style={{
          position: 'absolute',
          width: haloSize,
          height: haloSize,
          opacity: effectiveOpacity * 0.72,
        }}
        resizeMode="contain"
      />
      <View
        style={{
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: coreColor,
          opacity: effectiveOpacity,
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  center: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});
