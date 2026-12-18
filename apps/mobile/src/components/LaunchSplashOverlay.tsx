import { useEffect, useRef, useState } from 'react';
import { Animated, Image, StyleSheet } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useThemeTokens, type ThemeMode } from '../theme';

export interface LaunchSplashOverlayProps {
  visible: boolean;
  mode?: ThemeMode;
  maxDurationMs?: number;
  onHidden?: () => void;
}

/**
 * Transparent-cutout brand launch overlay with a failsafe auto-dismiss timeout
 * so startup never stalls (`spec.md` §1.2).
 */
export function LaunchSplashOverlay({
  visible,
  mode: modeOverride,
  maxDurationMs = 3000,
  onHidden,
}: LaunchSplashOverlayProps) {
  const tokens = useThemeTokens(modeOverride);
  const opacity = useRef(new Animated.Value(1)).current;
  const onHiddenRef = useRef(onHidden);
  onHiddenRef.current = onHidden;
  const [mounted, setMounted] = useState(visible);
  const [hiding, setHiding] = useState(false);

  useEffect(() => {
    if (visible) {
      setMounted(true);
      setHiding(false);
      opacity.setValue(1);
    }
  }, [visible, opacity]);

  useEffect(() => {
    if (!mounted) {
      return;
    }

    const startFadeOut = () => {
      setHiding(true);
      Animated.timing(opacity, {
        toValue: 0,
        duration: 280,
        useNativeDriver: true,
      }).start(({ finished }) => {
        if (finished) {
          setMounted(false);
          onHiddenRef.current?.();
        }
      });
    };

    if (!visible) {
      startFadeOut();
      return;
    }

    const timer = setTimeout(startFadeOut, maxDurationMs);
    return () => {
      clearTimeout(timer);
    };
  }, [visible, mounted, maxDurationMs, opacity]);

  if (!mounted) {
    return null;
  }

  return (
    <Animated.View
      pointerEvents={hiding ? 'none' : 'auto'}
      style={[StyleSheet.absoluteFill, styles.overlay, { opacity }]}
    >
      <LinearGradient
        colors={tokens.bgGradient}
        start={{ x: 0, y: 0 }}
        end={{ x: 0.2, y: 1 }}
        style={StyleSheet.absoluteFill}
      />
      <Image
        source={require('../../assets/images/brand-cutout.png')}
        style={styles.logo}
        resizeMode="contain"
      />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 999,
  },
  logo: {
    width: 132,
    height: 132,
  },
});
