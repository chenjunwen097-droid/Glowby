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
 * Full-bleed TimeMate ambient screen backdrop: clean gradient plus 3 very soft,
 * oversized ambient glows pushed mostly off-canvas so no visible spots form.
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
    top: -260,
    right: -240,
    width: 640,
    height: 640,
  },
  orbMidRight: {
    position: 'absolute',
    top: '30%',
    right: -300,
    width: 560,
    height: 560,
  },
  orbMidLeft: {
    position: 'absolute',
    top: '28%',
    left: -300,
    width: 560,
    height: 560,
  },
  orbBottom: {
    position: 'absolute',
    bottom: -330,
    left: '4%',
    width: 660,
    height: 660,
  },
  orbBottomRight: {
    position: 'absolute',
    bottom: -320,
    right: -260,
    width: 640,
    height: 640,
  },
});
