import { Image, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { getDollLightVisual, useBreathingOpacity } from '../theme/breathingClock';
import type { DollLightState } from '../theme/tokens';

export interface DollGlowDotProps {
  state: DollLightState;
  dndEnabled?: boolean;
  size?: number;
  style?: StyleProp<ViewStyle>;
}

/**
 * Synchronized doll light indicator driven by the single global 4s breathing clock
 * and tinted `glow-dot.png` distance-field alpha mask (`spec.md` §1.2 & §1.3).
 */
export function DollGlowDot({
  state,
  dndEnabled = false,
  size = 10,
  style,
}: DollGlowDotProps) {
  const visual = getDollLightVisual(state, { dndEnabled });
  const breathingOpacity = useBreathingOpacity();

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

  const effectiveOpacity = visual.shouldPulse ? breathingOpacity : 0.72;
  const haloSize = size * 2.4;

  return (
    <View style={[styles.center, { width: haloSize, height: haloSize }, style]}>
      <Image
        source={require('../../assets/doll/glow-dot.png')}
        tintColor={visual.color}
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
          backgroundColor: visual.color,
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
