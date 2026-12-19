import type { ReactNode } from 'react';
import { Image, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { StatusBar } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useThemeMode, useThemeTokens, type ThemeMode } from '../theme';

const AMBIENT_ORB = require('../../assets/home/amber-glow-soft.png');

export interface ScreenProps {
  mode?: ThemeMode;
  safeAreaTop?: boolean;
  safeAreaBottom?: boolean;
  style?: StyleProp<ViewStyle>;
  children?: ReactNode;
}

/**
 * Full-bleed TimeMate ambient screen backdrop with 3 asymmetric orbs (`spec.md` §1.3).
 */
export function Screen({
  mode: modeOverride,
  safeAreaTop = true,
  safeAreaBottom = false,
  style,
  children,
}: ScreenProps) {
  const mode = useThemeMode(modeOverride);
  const tokens = useThemeTokens(mode);
  const insets = useSafeAreaInsets();
  const [topRightOrbColor, midOrbColor, bottomOrbColor] = tokens.orbs;
  const orbOpacity = tokens.orbOpacity;

  return (
    <View style={[styles.root, style]}>
      <StatusBar style={mode === 'dark' ? 'light' : 'dark'} />
      <LinearGradient
        colors={tokens.bgGradient}
        start={{ x: 0, y: 0 }}
        end={{ x: 0.2, y: 1 }}
        style={StyleSheet.absoluteFill}
        pointerEvents="none"
      />
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        <Image
          source={AMBIENT_ORB}
          tintColor={topRightOrbColor}
          resizeMode="stretch"
          style={[styles.orbTopRight, { opacity: orbOpacity[0] }]}
        />
        <Image
          source={AMBIENT_ORB}
          tintColor={midOrbColor}
          resizeMode="stretch"
          style={[
            mode === 'dark' ? styles.orbMidRight : styles.orbMidLeft,
            { opacity: orbOpacity[1] },
          ]}
        />
        <Image
          source={AMBIENT_ORB}
          tintColor={bottomOrbColor}
          resizeMode="stretch"
          style={[
            mode === 'dark' ? styles.orbBottom : styles.orbBottomRight,
            { opacity: orbOpacity[2] },
          ]}
        />
        <LinearGradient
          colors={tokens.bgVignette}
          start={{ x: 0, y: 0.3 }}
          end={{ x: 0, y: 1 }}
          style={StyleSheet.absoluteFill}
        />
      </View>
      <View
        style={[
          styles.content,
          {
            paddingTop: safeAreaTop ? insets.top : 0,
            paddingBottom: safeAreaBottom ? insets.bottom : 0,
          },
        ]}
      >
        {children}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  content: {
    flex: 1,
  },
  orbTopRight: {
    position: 'absolute',
    top: -150,
    right: -140,
    width: 440,
    height: 440,
  },
  orbMidRight: {
    position: 'absolute',
    top: '30%',
    right: -170,
    width: 400,
    height: 400,
  },
  orbMidLeft: {
    position: 'absolute',
    top: '28%',
    left: -170,
    width: 420,
    height: 420,
  },
  orbBottom: {
    position: 'absolute',
    bottom: -170,
    left: '4%',
    width: 460,
    height: 460,
  },
  orbBottomRight: {
    position: 'absolute',
    bottom: -160,
    right: -130,
    width: 440,
    height: 440,
  },
});
