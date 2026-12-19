import { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, Easing, Image, StyleSheet, Text } from 'react-native';

import { THEME_TOKENS } from '../theme';

/**
 * AUDIT-06 (#65) 开机动画三段式（旧版 767a360 恢复）：
 * 1. 原生 splash（expo-splash-screen，底色 #160F09、splash-icon 120 宽）
 * 2. JS 遮罩同位置同图接管（AppProviders preventAutoHide + 首帧后 hide）
 * 3. 暖光光晕 850ms 膨胀 + 整组上移/字标 600ms 淡入，
 *    最短 1100ms 且等 appReady，退出 280ms 放大淡出。
 * 深浅模式统一深底（旧版口径，放弃浅色启动页）。
 */
export const SPLASH_BACKGROUND = '#160F09';
export const SPLASH_LOGO_SIZE = 120;
export const MIN_LAUNCH_SPLASH_MS = 1100;
export const EXIT_DURATION_MS = 280;
export const GLOW_DURATION_MS = 850;
export const HANDOFF_DURATION_MS = 600;
// 原生 splash 的 Logo 在屏幕正中心且无标题。JS 遮罩起始帧必须同位置：
// 标题绝对定位不占位，Logo 不被顶高；待原生淡出（约 300ms）后，
// 整组再平滑上移半个标题块高度并淡入标题，避免双影瞬移。
const WORDMARK_HEIGHT = 30;
const WORDMARK_GAP = 16;
const HANDOFF_RISE_DP = (WORDMARK_GAP + WORDMARK_HEIGHT) / 2;
const HANDOFF_DELAY_MS = 350;
// 与原生 expo-splash-screen 同一张透明底 Logo（四角 Alpha=0）；
// 不透明 icon.png 会在底色上闪现黑色方框。
const SPLASH_LOGO = require('../../assets/images/splash-icon.png');
const GLOW_ASSET = require('../../assets/images/splash-warm-glow.png');

export interface LaunchSplashOverlayProps {
  appReady: boolean;
  forceVisibleForTests?: boolean;
  onFirstPaint?: () => void;
}

export function LaunchSplashOverlay({
  appReady,
  forceVisibleForTests = false,
  onFirstPaint,
}: LaunchSplashOverlayProps) {
  const skipInTests = Boolean(process.env.JEST_WORKER_ID) && !forceVisibleForTests;
  const [minDurationElapsed, setMinDurationElapsed] = useState(skipInTests);
  const [dismissed, setDismissed] = useState(skipInTests);
  const paintedRef = useRef(false);

  const glowOpacity = useRef(new Animated.Value(0.58)).current;
  const glowScale = useRef(new Animated.Value(0.98)).current;
  const stageTranslateY = useRef(new Animated.Value(0)).current;
  const wordmarkOpacity = useRef(new Animated.Value(0)).current;
  const overlayOpacity = useRef(new Animated.Value(1)).current;
  const overlayScale = useRef(new Animated.Value(1)).current;

  const handleOverlayLayout = useCallback(() => {
    if (paintedRef.current) return;
    paintedRef.current = true;
    onFirstPaint?.();
  }, [onFirstPaint]);

  useEffect(() => {
    if (skipInTests) return undefined;
    const swell = Animated.parallel([
      Animated.timing(glowOpacity, {
        toValue: 0.84,
        duration: GLOW_DURATION_MS,
        easing: Easing.inOut(Easing.ease),
        useNativeDriver: true,
      }),
      Animated.timing(glowScale, {
        toValue: 1.06,
        duration: GLOW_DURATION_MS,
        easing: Easing.inOut(Easing.ease),
        useNativeDriver: true,
      }),
      Animated.timing(stageTranslateY, {
        toValue: -HANDOFF_RISE_DP,
        delay: HANDOFF_DELAY_MS,
        duration: HANDOFF_DURATION_MS,
        easing: Easing.inOut(Easing.ease),
        useNativeDriver: true,
      }),
      Animated.timing(wordmarkOpacity, {
        toValue: 1,
        delay: HANDOFF_DELAY_MS,
        duration: HANDOFF_DURATION_MS,
        easing: Easing.inOut(Easing.ease),
        useNativeDriver: true,
      }),
    ]);
    swell.start();
    const timer = setTimeout(() => {
      setMinDurationElapsed(true);
    }, MIN_LAUNCH_SPLASH_MS);
    return () => {
      swell.stop();
      clearTimeout(timer);
    };
  }, [glowOpacity, glowScale, skipInTests, stageTranslateY, wordmarkOpacity]);

  const canExit = appReady && minDurationElapsed;

  useEffect(() => {
    if (!canExit || dismissed || skipInTests) return undefined;
    if (process.env.JEST_WORKER_ID) {
      const doneTimer = setTimeout(() => setDismissed(true), EXIT_DURATION_MS);
      return () => clearTimeout(doneTimer);
    }
    const exit = Animated.parallel([
      Animated.timing(overlayScale, {
        toValue: 1.03,
        duration: EXIT_DURATION_MS,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.timing(overlayOpacity, {
        toValue: 0,
        duration: EXIT_DURATION_MS,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
    ]);
    exit.start(({ finished }) => {
      if (finished) {
        setDismissed(true);
      }
    });
    const fallback = setTimeout(() => setDismissed(true), EXIT_DURATION_MS + 60);
    return () => {
      exit.stop();
      clearTimeout(fallback);
    };
  }, [canExit, dismissed, overlayOpacity, overlayScale, skipInTests]);

  if (dismissed || skipInTests) {
    return null;
  }

  return (
    <Animated.View
      accessibilityLabel="TimeMate 启动加载"
      onLayout={handleOverlayLayout}
      pointerEvents={canExit ? 'none' : 'auto'}
      style={[
        styles.overlay,
        { opacity: overlayOpacity, transform: [{ scale: overlayScale }] },
      ]}
    >
      <Animated.View
        style={[styles.centerStage, { transform: [{ translateY: stageTranslateY }] }]}
      >
        <Animated.Image
          source={GLOW_ASSET}
          resizeMode="contain"
          style={[
            styles.diffusedGlow,
            { opacity: glowOpacity, transform: [{ scale: glowScale }] },
          ]}
        />
        <Image source={SPLASH_LOGO} style={styles.iconImage} resizeMode="contain" />
        <Animated.View style={[styles.wordmarkWrap, { opacity: wordmarkOpacity }]}>
          <Text style={styles.title}>TimeMate</Text>
        </Animated.View>
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFill,
    zIndex: 999,
    backgroundColor: SPLASH_BACKGROUND,
    alignItems: 'center',
    justifyContent: 'center',
  },
  centerStage: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  diffusedGlow: {
    position: 'absolute',
    width: 340,
    height: 340,
  },
  iconImage: {
    width: SPLASH_LOGO_SIZE,
    height: SPLASH_LOGO_SIZE,
  },
  wordmarkWrap: {
    position: 'absolute',
    top: SPLASH_LOGO_SIZE + WORDMARK_GAP,
    left: -80,
    right: -80,
    alignItems: 'center',
  },
  title: {
    color: THEME_TOKENS.dark.textPrimary,
    fontSize: 24,
    lineHeight: WORDMARK_HEIGHT,
    fontWeight: '700',
    letterSpacing: 0.6,
  },
});
