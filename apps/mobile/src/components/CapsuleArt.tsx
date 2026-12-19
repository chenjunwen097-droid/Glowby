import { Image, StyleSheet, View } from 'react-native';
import { useThemeMode } from '../theme';
import { useBreathingOpacity } from '../theme/breathingClock';

// 仓内发光胶囊资产（亲眼核对：暖琥珀胶囊体内含爱心光核，深/浅两版）。
const ARTIFACT_CAPSULE_DARK = require('../../assets/home/artifact-capsule-dark.png');
const ARTIFACT_CAPSULE_LIGHT = require('../../assets/home/artifact-capsule-light.png');
const AMBER_GLOW_SOFT = require('../../assets/home/amber-glow-soft.png');

export interface CapsuleArtProps {
  /** 统一尺寸，不按语音时长编码（旧版 CapsuleCardArt 口径）。 */
  size: number;
  /** 未拆：发光呼吸；已拆：余烬弱化（降透明、无光晕）。 */
  glowing: boolean;
}

/**
 * 胶囊本体（#69 恢复旧版呈现）：列表卡 68dp、发送预览 160dp 共用。
 * 呼吸走全局呼吸时钟与灯点同相位；不外露正文/转写/音频/时长。
 */
export function CapsuleArt({ size, glowing }: CapsuleArtProps) {
  const mode = useThemeMode();
  const breathing = useBreathingOpacity();
  const glowSize = Math.round(size * 1.55);
  return (
    <View style={[styles.wrap, { width: size, height: size }]}>
      {glowing ? (
        <Image
          source={AMBER_GLOW_SOFT}
          pointerEvents="none"
          style={[
            styles.glow,
            {
              width: glowSize,
              height: glowSize,
              top: (size - glowSize) / 2,
              left: (size - glowSize) / 2,
              opacity: 0.25 + 0.55 * breathing,
              transform: [{ scale: 0.92 + 0.14 * breathing }],
            },
          ]}
          resizeMode="contain"
        />
      ) : null}
      <Image
        source={mode === 'dark' ? ARTIFACT_CAPSULE_DARK : ARTIFACT_CAPSULE_LIGHT}
        style={{ width: size, height: size, opacity: glowing ? 1 : 0.65 }}
        resizeMode="contain"
        accessibilityLabel="情感胶囊"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', justifyContent: 'center' },
  glow: { position: 'absolute' },
});
