import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { DollGlowDot, GlassSurface, LocalDemoBanner, Screen } from '../../src/components';
import { useAuth, useDoll } from '../../src/providers';
import {
  DOLL_LIGHT_MATRIX_ORDER,
  DOLL_LIGHT_META,
  DOLL_MAX_BRIGHTNESS,
  DOLL_MIN_BRIGHTNESS,
  DOLL_MISS_PULSE_WINDOW_MS,
  clampBrightnessPercent,
  computeMissDoublePulseOpacity,
  isDollLightCardSelected,
  isDollLightPressable,
  reduceDollLightSelection,
  shouldSuppressNonUrgentAlert,
  type DollLightSelectionState,
} from '../../src/state/dollLight';
import { getDollLightVisual, useBreathingOpacity } from '../../src/theme/breathingClock';
import {
  BREATHING_CLOCK,
  DOLL_LIGHT_COLORS,
  useThemeMode,
  useThemeTokens,
  type DollLightState,
} from '../../src/theme';

const HEART_FEATHERED = require('../../assets/doll/heart-feathered.png');
const HEART_HALO = require('../../assets/doll/heart-halo.png');
const HEART_SHADING = require('../../assets/doll/heart-shading.png');

export default function DollLightScreen() {
  const mode = useThemeMode();
  const tokens = useThemeTokens();
  const router = useRouter();
  const { tier } = useAuth();
  const {
    myState,
    dndEnabled,
    missPending,
    brightnessPercent,
    setMyState,
    setDndEnabled,
    setMissPending,
    setBrightnessPercent,
  } = useDoll();

  const breathingOpacity = useBreathingOpacity();
  const [missStartMs, setMissStartMs] = useState<number | null>(null);
  const [missElapsedMs, setMissElapsedMs] = useState(0);
  const [trackWidth, setTrackWidth] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);

  const rippleScale = useRef(new Animated.Value(0.85)).current;
  const rippleOpacity = useRef(new Animated.Value(0)).current;
  const breathScale = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (missStartMs === null) {
      return;
    }
    const timer = setInterval(() => {
      const elapsed = Date.now() - missStartMs;
      if (elapsed >= DOLL_MISS_PULSE_WINDOW_MS) {
        setMissStartMs(null);
        setMissElapsedMs(0);
        return;
      }
      setMissElapsedMs(elapsed);
    }, 50);
    return () => clearInterval(timer);
  }, [missStartMs]);

  const effectiveDnd = shouldSuppressNonUrgentAlert(dndEnabled, myState);
  const selection: DollLightSelectionState = {
    myState,
    dndEnabled: effectiveDnd,
    missPulseActive: missStartMs !== null,
    missPending,
  };
  // 想念双脉期间爱心呈藕粉事件色，结束后融回底层真状态色；真状态本身不变。
  const visual = getDollLightVisual(selection.missPulseActive ? 'miss' : myState, {
    dndEnabled: effectiveDnd,
  });
  const activeColor = visual.color;
  const missOverrideOpacity =
    missStartMs !== null ? computeMissDoublePulseOpacity(missElapsedMs) : null;
  const rawPulse = visual.shouldPulse ? (missOverrideOpacity ?? breathingOpacity) : 0.72;
  // Keep a warm bedside-lamp glow floor while breathing smoothly with the global clock.
  const bodyPulse = visual.shouldPulse ? 0.62 + 0.38 * rawPulse : rawPulse;
  const brightnessFactor = brightnessPercent / 100;
  const heartOpacity = visual.isOutlineOnly ? 1 : bodyPulse * brightnessFactor;
  const haloOpacity = visual.isOutlineOnly
    ? 0
    : (visual.shouldPulse ? 0.38 + 0.48 * rawPulse : 0.34) * brightnessFactor;

  useEffect(() => {
    if (!visual.shouldPulse) {
      breathScale.stopAnimation();
      breathScale.setValue(0);
      return;
    }
    const halfPeriod = BREATHING_CLOCK.periodMs / 2;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(breathScale, {
          toValue: 1,
          duration: halfPeriod,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
        Animated.timing(breathScale, {
          toValue: 0,
          duration: halfPeriod,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
      ]),
    );
    loop.start();
    return () => {
      loop.stop();
    };
  }, [breathScale, visual.shouldPulse]);

  const heartCoreScale = breathScale.interpolate({
    inputRange: [0, 1],
    outputRange: [0.985, 1.038],
  });
  const heartHaloScale = breathScale.interpolate({
    inputRange: [0, 1],
    outputRange: [1.08, 1.2],
  });
  const isDark = mode === 'dark';

  const triggerWarmRipple = () => {
    rippleScale.setValue(0.85);
    rippleOpacity.setValue(0.55);
    Animated.parallel([
      Animated.timing(rippleScale, {
        toValue: 1.55,
        duration: 620,
        useNativeDriver: true,
      }),
      Animated.timing(rippleOpacity, {
        toValue: 0,
        duration: 620,
        useNativeDriver: true,
      }),
    ]).start();
  };

  const handleTapHeart = () => {
    if (effectiveDnd) {
      setNotice('当前处于守夜模式，已屏蔽灯效扰动与非紧急提醒');
      return;
    }
    triggerWarmRipple();
    setNotice('已轻拍传暖（本地暖光散出）');
  };

  const applySelection = (next: DollLightSelectionState) => {
    if (next.myState !== myState) {
      setMyState(next.myState);
    }
    if (next.dndEnabled !== effectiveDnd) {
      setDndEnabled(next.dndEnabled);
    }
    if (next.missPending !== missPending) {
      setMissPending(next.missPending);
    }
    if (next.missPulseActive && missStartMs === null) {
      setMissStartMs(Date.now());
      setMissElapsedMs(0);
    } else if (!next.missPulseActive && missStartMs !== null) {
      setMissStartMs(null);
      setMissElapsedMs(0);
    }
  };

  const handleSelectState = (state: DollLightState) => {
    const next = reduceDollLightSelection(selection, { type: 'press', state });
    applySelection(next);
    if (state === 'dnd') {
      if (!next.dndEnabled && next.missPulseActive) {
        // 关守夜补呈现寄存想念（多次寄存合并为一次双脉）。
        triggerWarmRipple();
        setNotice('已关闭守夜模式，补呈现寄存的想念双脉');
      } else {
        setNotice(
          next.dndEnabled
            ? '已开启守夜模式，屏蔽灯效扰动与非紧急提醒'
            : '已关闭守夜模式，灯语恢复',
        );
      }
      return;
    }
    if (state === 'miss') {
      if (next.missPulseActive) {
        triggerWarmRipple();
        setNotice('已触发 8 秒双脉想念灯语');
      } else {
        // 守夜中想念寄存，关守夜后补呈现，不当场丢弃。
        setNotice('守夜中：想念已寄存，关闭守夜后补呈现双脉');
      }
      return;
    }
    setNotice(`已切换至「${DOLL_LIGHT_META[state].label}」`);
  };

  const brightnessSpan = DOLL_MAX_BRIGHTNESS - DOLL_MIN_BRIGHTNESS;
  const brightnessRatio = Math.max(
    0,
    Math.min(1, (brightnessPercent - DOLL_MIN_BRIGHTNESS) / brightnessSpan),
  );
  const trackWidthRef = useRef(0);
  trackWidthRef.current = trackWidth;

  const updateBrightnessFromX = (x: number) => {
    const width = trackWidthRef.current;
    if (width <= 0) return;
    const ratio = Math.max(0, Math.min(1, x / width));
    setBrightnessPercent(clampBrightnessPercent(DOLL_MIN_BRIGHTNESS + ratio * brightnessSpan));
  };

  const sliderGesture = useMemo(
    () =>
      Gesture.Pan()
        .minDistance(0)
        .hitSlop({ top: 14, bottom: 14, left: 10, right: 10 })
        .runOnJS(true)
        .onBegin((event) => {
          updateBrightnessFromX(event.x);
        })
        .onUpdate((event) => {
          updateBrightnessFromX(event.x);
        }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [brightnessSpan],
  );

  const handleSync = () => {
    // AUDIT-01 (#60): no doll-light transport yet; never claim sync success.
    setNotice(
      tier === 'paired'
        ? '本机演示：灯语只保存在这台设备，不会同步给 TA'
        : tier === 'unpaired'
          ? '本机演示：未配对，灯语不会同步给对方'
          : '访客本机演示：灯语不会同步给对方，登录后也不会迁移',
    );
  };

  return (
    <Screen safeAreaBottom>
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <View style={styles.topBar}>
          <Pressable accessibilityRole="button" accessibilityLabel="返回" onPress={() => router.back()} style={styles.backRow}>
            <Text style={[styles.backText, { color: tokens.textAccent }]}>‹ 返回</Text>
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="连接玩偶" onPress={() => router.push('/doll/connect' as never)}>
            <Text style={[styles.connectLink, { color: tokens.textSecondary }]}>连接玩偶 ›</Text>
          </Pressable>
        </View>

        <Text style={[styles.heading, { color: tokens.textPrimary }]}>玩偶灯语</Text>
        <Text style={[styles.subheading, { color: tokens.textSecondary }]}>
          {effectiveDnd
            ? '守夜模式已开启 · 屏蔽非紧急打扰'
            : `当前：${DOLL_LIGHT_META[myState].label} · ${DOLL_LIGHT_META[myState].hint}`}
        </Text>

        <LocalDemoBanner subject="灯语" />

        {/* Framed Hero Card: Layered Breathing Heart + Warm Tap Pill */}
        <GlassSurface level="L2" borderRadius={28} contentStyle={styles.heroCard}>
          <View style={styles.heartStage}>
            {!effectiveDnd ? (
              <Animated.View
                pointerEvents="none"
                style={[
                  styles.rippleRing,
                  {
                    borderColor: activeColor,
                    opacity: rippleOpacity,
                    transform: [{ scale: rippleScale }],
                  },
                ]}
              />
            ) : null}

            <Pressable
              onPress={handleTapHeart}
              accessibilityRole="button"
              accessibilityLabel={effectiveDnd ? '守夜静默中' : '轻拍大爱心传暖'}
              style={styles.heartBtn}
            >
              {effectiveDnd ? (
                <View style={styles.dndHeartBox}>
                  <Text style={styles.dndHeartGlyph}>♡</Text>
                </View>
              ) : (
                <View style={styles.heartLayerStack}>
                  <Animated.Image
                    source={HEART_HALO}
                    tintColor={activeColor}
                    resizeMode="contain"
                    style={[
                      styles.heartLayerImg,
                      {
                        opacity: haloOpacity,
                        transform: [{ scale: heartHaloScale }],
                      },
                    ]}
                  />
                  <Animated.View
                    style={[
                      styles.heartCoreGroup,
                      {
                        opacity: heartOpacity,
                        transform: [{ scale: heartCoreScale }],
                      },
                    ]}
                  >
                    <Image
                      source={HEART_FEATHERED}
                      tintColor={activeColor}
                      resizeMode="contain"
                      style={styles.heartLayerImg}
                    />
                    <Image
                      source={HEART_SHADING}
                      resizeMode="contain"
                      style={styles.heartLayerImg}
                    />
                  </Animated.View>
                </View>
              )}
            </Pressable>
          </View>

          <Pressable
            onPress={handleTapHeart}
            accessibilityRole="button"
            accessibilityLabel={effectiveDnd ? '守夜静默中' : '轻拍传暖'}
            style={({ pressed }) => [
              styles.warmPill,
              isDark ? styles.warmPillDark : styles.warmPillLight,
              !effectiveDnd && {
                borderColor: isDark ? 'rgba(244,196,130,0.52)' : 'rgba(184,116,42,0.42)',
                shadowColor: activeColor,
              },
              effectiveDnd && styles.warmPillDnd,
              pressed && styles.warmPillPressed,
            ]}
          >
            {!effectiveDnd ? (
              <Text style={[styles.warmPillIcon, { color: tokens.textAccent }]}>✦</Text>
            ) : null}
            <Text
              style={[
                styles.warmPillText,
                { color: effectiveDnd ? tokens.textSecondary : tokens.textAccent },
              ]}
            >
              {effectiveDnd ? '守夜静默中（全黑轮廓）' : '轻拍传暖'}
            </Text>
          </Pressable>
        </GlassSurface>

        {/* 2x4 Eight-State Matrix */}
        <GlassSurface level="L2" contentStyle={styles.matrixCard}>
          <Text style={[styles.sectionTitle, { color: tokens.textSecondary }]}>八态灯语</Text>
          <View style={styles.matrixGrid}>
            {DOLL_LIGHT_MATRIX_ORDER.map((state) => {
              const selected = isDollLightCardSelected(state, selection);
              const pressable = isDollLightPressable(state);
              const meta = DOLL_LIGHT_META[state];
              return (
                <Pressable
                  key={state}
                  disabled={!pressable}
                  accessibilityRole={state === 'dnd' ? 'switch' : 'button'}
                  accessibilityLabel={meta.label}
                  accessibilityState={
                    state === 'dnd'
                      ? { checked: effectiveDnd }
                      : { selected, disabled: !pressable }
                  }
                  onPress={() => handleSelectState(state)}
                  style={[
                    styles.stateCell,
                    { borderColor: tokens.l1Border },
                    !pressable && !selected && { opacity: 0.55 },
                    selected && {
                      borderColor: tokens.textAccent,
                      backgroundColor: tokens.tabBarActiveBg,
                    },
                  ]}
                >
                  <DollGlowDot state={state} size={9} />
                  <Text
                    style={[
                      styles.stateLabel,
                      { color: selected ? tokens.textAccent : tokens.textPrimary },
                    ]}
                  >
                    {meta.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </GlassSurface>

        {/* DND (守夜模式) & Brightness Slider (10% - 100%) */}
        <GlassSurface level="L1" contentStyle={styles.controlCard}>
          <View style={[styles.controlRow, { borderBottomColor: tokens.l1Border }]}>
            <View style={styles.controlText}>
              <Text style={[styles.controlLabel, { color: tokens.textPrimary }]}>守夜模式</Text>
              <Text style={[styles.controlSub, { color: tokens.textSecondary }]}>
                开启后屏蔽灯效扰动与非紧急离线提醒
              </Text>
            </View>
            <Switch
              accessibilityLabel="守夜模式开关"
              value={effectiveDnd}
              onValueChange={(next) => {
                // 守夜纯覆盖：只切开关，不改底层真状态；关闭时补呈现寄存想念。
                const reduced = reduceDollLightSelection(selection, {
                  type: 'setDnd',
                  enabled: next,
                });
                applySelection(reduced);
                if (!next && reduced.missPulseActive && missStartMs === null) {
                  triggerWarmRipple();
                  setNotice('已关闭守夜模式，补呈现寄存的想念双脉');
                }
              }}
              trackColor={{ false: tokens.l1Border, true: tokens.textAccent }}
              thumbColor="#FFF9EE"
            />
          </View>

          <View style={styles.brightnessBlock}>
            <View style={styles.brightnessHeader}>
              <Text style={[styles.controlLabel, { color: tokens.textPrimary }]}>灯语亮度</Text>
              <Text style={[styles.brightnessValue, { color: tokens.textAccent }]}>
                {brightnessPercent}%
              </Text>
            </View>
            <View
              accessibilityRole="adjustable"
              accessibilityLabel="灯语亮度滑条"
              accessibilityValue={{
                min: DOLL_MIN_BRIGHTNESS,
                max: DOLL_MAX_BRIGHTNESS,
                now: brightnessPercent,
              }}
              style={styles.sliderWrap}
            >
              <GestureDetector gesture={sliderGesture}>
                <View
                  onLayout={(e: LayoutChangeEvent) => setTrackWidth(e.nativeEvent.layout.width)}
                  style={styles.sliderTouchArea}
                >
                  <View style={[styles.track, { backgroundColor: tokens.l1Border }]}>
                    <View
                      style={[
                        styles.trackFill,
                        {
                          width: `${brightnessRatio * 100}%`,
                          backgroundColor: effectiveDnd ? DOLL_LIGHT_COLORS.lost : tokens.textAccent,
                        },
                      ]}
                    />
                  </View>
                  <View
                    pointerEvents="none"
                    style={[
                      styles.thumb,
                      {
                        left: Math.max(0, Math.min(trackWidth, brightnessRatio * trackWidth)) - 11,
                        backgroundColor: '#FFF9EE',
                        borderColor: effectiveDnd ? DOLL_LIGHT_COLORS.lost : tokens.textAccent,
                      },
                    ]}
                  />
                </View>
              </GestureDetector>
              <View style={styles.sliderScaleRow}>
                <Text style={[styles.sliderScaleText, { color: tokens.textSecondary }]}>
                  {DOLL_MIN_BRIGHTNESS}%
                </Text>
                <Text style={[styles.sliderScaleText, { color: tokens.textSecondary }]}>
                  {DOLL_MAX_BRIGHTNESS}%
                </Text>
              </View>
            </View>
          </View>
        </GlassSurface>

        {notice ? (
          <Text style={[styles.notice, { color: tokens.textAccent }]}>{notice}</Text>
        ) : null}

        <Pressable accessibilityRole="button" accessibilityLabel="本机演示状态，不会同步给 TA" onPress={handleSync} style={styles.ctaWrap}>
          <LinearGradient
            colors={tokens.ctaGradient}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.ctaBtn}
          >
            <Text style={styles.ctaText}>本机演示状态</Text>
          </LinearGradient>
        </Pressable>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  scroll: {
    paddingHorizontal: 18,
    paddingTop: 14,
    paddingBottom: 40,
    gap: 14,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  backRow: { paddingVertical: 6 },
  backText: { fontSize: 15, fontWeight: '600' },
  connectLink: { fontSize: 13, fontWeight: '500' },
  heading: { fontSize: 26, fontWeight: '700' },
  subheading: { fontSize: 13, marginTop: -6 },
  heroCard: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 22,
    paddingHorizontal: 18,
    gap: 10,
  },
  heartStage: {
    alignItems: 'center',
    justifyContent: 'center',
    width: 228,
    height: 212,
  },
  rippleRing: {
    position: 'absolute',
    width: 176,
    height: 176,
    borderRadius: 88,
    borderWidth: 2,
  },
  heartBtn: {
    width: 212,
    height: 212,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heartLayerStack: {
    width: 212,
    height: 212,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heartCoreGroup: {
    width: 212,
    height: 212,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heartLayerImg: {
    position: 'absolute',
    width: 212,
    height: 212,
  },
  dndHeartBox: {
    width: 124,
    height: 124,
    borderRadius: 62,
    backgroundColor: '#000000',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.28)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  dndHeartGlyph: { color: 'rgba(255,255,255,0.5)', fontSize: 48 },
  warmPill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 22,
    paddingVertical: 10,
    borderRadius: 999,
    borderWidth: 1,
    shadowOpacity: 0.28,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 2 },
  },
  warmPillDark: {
    backgroundColor: 'rgba(92,68,46,0.58)',
  },
  warmPillLight: {
    backgroundColor: 'rgba(255,244,228,0.88)',
  },
  warmPillDnd: {
    borderColor: 'rgba(255,255,255,0.18)',
    shadowOpacity: 0,
  },
  warmPillPressed: {
    opacity: 0.82,
    transform: [{ scale: 0.97 }],
  },
  warmPillIcon: {
    fontSize: 14,
    lineHeight: 16,
  },
  warmPillText: {
    fontSize: 14,
    fontWeight: '600',
    letterSpacing: 0.4,
  },
  matrixCard: { padding: 16, gap: 10 },
  sectionTitle: { fontSize: 12, fontWeight: '600' },
  matrixGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  stateCell: {
    width: '23%',
    alignItems: 'center',
    paddingVertical: 10,
    borderRadius: 14,
    borderWidth: 1,
    gap: 4,
  },
  stateLabel: { fontSize: 12, fontWeight: '600' },
  controlCard: { paddingHorizontal: 16, paddingVertical: 8 },
  controlRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
    gap: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  controlText: { flex: 1, gap: 3 },
  controlLabel: { fontSize: 14, fontWeight: '600' },
  controlSub: { fontSize: 12 },
  brightnessBlock: { paddingVertical: 14, gap: 10 },
  brightnessHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  brightnessValue: { fontSize: 13, fontWeight: '700' },
  sliderWrap: { gap: 4 },
  sliderTouchArea: {
    height: 36,
    justifyContent: 'center',
  },
  track: {
    height: 8,
    borderRadius: 4,
    overflow: 'hidden',
    justifyContent: 'center',
  },
  trackFill: {
    height: '100%',
    borderRadius: 4,
  },
  thumb: {
    position: 'absolute',
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    shadowColor: '#000',
    shadowOpacity: 0.22,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 },
    elevation: 4,
  },
  sliderScaleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  sliderScaleText: {
    fontSize: 11,
  },
  notice: { fontSize: 12, textAlign: 'center' },
  ctaWrap: { height: 48, borderRadius: 24, overflow: 'hidden', marginTop: 4 },
  ctaBtn: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  ctaText: { color: '#260F00', fontSize: 15, fontWeight: '700' },
});
