import { useEffect, useId, useRef, useState } from 'react';
import { Animated, Easing, Image, Pressable, StyleSheet, View } from 'react-native';
import Svg, {
  Defs,
  Ellipse,
  LinearGradient,
  Path,
  RadialGradient,
  Stop,
} from 'react-native-svg';
import {
  DOLL_HEART_OUTER_SCATTER_SCALE,
  DOLL_HEART_SIZE,
  DOLL_HEART_SLEEP_SCALE,
  DOLL_HEART_STAGE_SIZE,
  PAT_SCATTER_LAYERS,
  dollHeartBodyScaleAt,
  dollHeartGainAt,
  dollHeartGlowScaleAt,
  dollHeartOuterScatterOpacity,
  dollHeartRangeFor,
  dollHeartScatterSizeFactorFor,
  dollHeartTransitionMs,
  patBrightnessBoostAt,
  patScatterLayerGainAt,
} from '../state/dollHeart';
import { dollDotColors, type DollLightState } from '../theme/tokens';

const HEART_FEATHERED = require('../../assets/doll/heart-feathered.png');

/**
 * 小熊式心体资产（旧版口径）：核心近白带状态色、状态色集中在
 * 边缘带、外层光晕溢出轮廓扩散，按状态色预烘焙五色
 * （tintColor 丢光影，心体不用 tint）。
 */
const HEART_3D: Record<DollLightState, number> = {
  home: require('../../assets/doll/heart-3d-amber.png'),
  idle: require('../../assets/doll/heart-3d-amber.png'),
  sleep: require('../../assets/doll/heart-3d-amber.png'),
  out: require('../../assets/doll/heart-3d-mint.png'),
  presleep: require('../../assets/doll/heart-3d-blue.png'),
  miss: require('../../assets/doll/heart-3d-pink.png'),
  lost: require('../../assets/doll/heart-3d-grey.png'),
  dnd: require('../../assets/doll/heart-3d-grey.png'),
};

/** 浅色模式心体（旧版深浅两套文件，散光系数另分模式）。 */
const HEART_3D_LIGHT: Record<DollLightState, number> = {
  home: require('../../assets/doll/heart-3d-amber-light.png'),
  idle: require('../../assets/doll/heart-3d-amber-light.png'),
  sleep: require('../../assets/doll/heart-3d-amber-light.png'),
  out: require('../../assets/doll/heart-3d-mint-light.png'),
  presleep: require('../../assets/doll/heart-3d-blue-light.png'),
  miss: require('../../assets/doll/heart-3d-pink-light.png'),
  lost: require('../../assets/doll/heart-3d-grey-light.png'),
  dnd: require('../../assets/doll/heart-3d-grey-light.png'),
};

/** 饱满爱心路径（viewBox 200×200）：双瓣圆润、底部收尖不扎人。 */
const HEART_PATH =
  'M100 174 C58 141 27 113 27 74 C27 47 46 29 70 29 ' +
  'C86 29 97 38 100 50 C103 38 114 29 130 29 ' +
  'C154 29 173 47 173 74 C173 113 142 141 100 174 Z';

/** 失联散点位置（心体坐标系内的弱光点，静态排布、呼吸调制）。 */
const SCATTERED_DOTS: readonly { left: number; top: number; size: number }[] = [
  { left: 60, top: 66, size: 5 },
  { left: 92, top: 52, size: 4 },
  { left: 126, top: 64, size: 6 },
  { left: 148, top: 94, size: 4 },
  { left: 74, top: 104, size: 6 },
  { left: 108, top: 96, size: 5 },
  { left: 100, top: 134, size: 4 },
];

export interface DollBigHeartProps {
  /** 当前显示态（含想念事件态/守夜覆盖态，语义见 dollLight.ts）。 */
  state: DollLightState;
  isDark: boolean;
  /** 全局呼吸时钟当前增益（与 8 灯点同值同相位，含 0.15 下限）。 */
  breathingGain: number;
  /** 想念事件已进行毫秒，null 表示未进行。 */
  missElapsedMs: number | null;
  /** 亮度 0.1–1，只由滑条控制（联动爱心与 8 灯点）。 */
  brightness: number;
  /** 轻拍散光已进行毫秒，null 表示未进行。 */
  patElapsedMs: number | null;
  onPress?: () => void;
  accessibilityLabel?: string;
}

interface HeartFaceProps extends DollBigHeartProps {
  /** 交叉淡入进度：当前层取它、上一层取 1-它。 */
  transition: Animated.Value;
  isCurrent: boolean;
}

/**
 * 单层心面：预烘焙 3D 心体（不用 tint）+ feathered 外层散光
 * （tint 状态色、放大 1.16、低透明、浅色系数减半）+ 范围装饰
 * （余烬缩小/散点/守夜渐变轮廓）。状态切换时新旧两层交叉淡入。
 */
function HeartFace({
  state,
  isDark,
  breathingGain,
  missElapsedMs,
  brightness,
  patElapsedMs,
  transition,
  isCurrent,
}: HeartFaceProps) {
  const uid = useId().replace(/[^A-Za-z0-9]/g, '');
  const edgeId = `heartEdge-${uid}`;
  const range = dollHeartRangeFor(state);
  const blackout = range === 'blackout';
  const { coreColor, glowColor } = dollDotColors(isDark, state);

  const gain = dollHeartGainAt(state, breathingGain, missElapsedMs);
  const boost = state === 'dnd' ? 1 : patBrightnessBoostAt(patElapsedMs);
  const body =
    state === 'dnd' ? 1 : Math.min(1, (0.62 + 0.38 * gain * brightness) * boost);
  const cross = isCurrent
    ? transition
    : transition.interpolate({ inputRange: [0, 1], outputRange: [1, 0] });
  const patScale = state === 'dnd' ? 1 : 1 + 0.1 * (boost - 1) * 2;
  const sleepScale = state === 'sleep' ? DOLL_HEART_SLEEP_SCALE : 1;

  return (
    <>
      {/* 外层散光守夜时 opacity 恒 0，只留轮廓。 */}
      <Animated.View
        testID={isCurrent ? 'heart-feather-outer' : 'heart-feather-outer-prev'}
        pointerEvents="none"
        style={[
          styles.face,
          {
            opacity: Animated.multiply(
              dollHeartOuterScatterOpacity(isDark) * (state === 'dnd' ? 0 : body),
              cross,
            ),
            transform: [
              {
                scale:
                  dollHeartGlowScaleAt(gain) *
                  sleepScale *
                  DOLL_HEART_OUTER_SCATTER_SCALE *
                  patScale,
              },
            ],
          },
        ]}
      >
        <Image
          testID={isCurrent ? 'heart-feather-outer-image' : undefined}
          source={HEART_FEATHERED}
          style={{ width: DOLL_HEART_SIZE, height: DOLL_HEART_SIZE, tintColor: glowColor }}
          resizeMode="contain"
        />
      </Animated.View>
      <Animated.View
        testID={isCurrent ? 'heart-body' : 'heart-body-prev'}
        pointerEvents="none"
        style={[
          styles.face,
          {
            opacity: Animated.multiply(body, cross),
            transform: [{ scale: dollHeartBodyScaleAt(gain) * sleepScale * patScale }],
          },
        ]}
      >
        {blackout ? (
          <Svg width={DOLL_HEART_SIZE} height={DOLL_HEART_SIZE} viewBox="0 0 200 200">
            <Defs>
              {/* 守夜轮廓渐变：暖灰描边晕到透明，黑体之上只留一圈渐变轮廓。 */}
              <LinearGradient id={edgeId} x1="0%" y1="0%" x2="100%" y2="100%">
                <Stop offset="0%" stopColor="#8A6A4A" stopOpacity={0.8} />
                <Stop offset="55%" stopColor="#3A2A1E" stopOpacity={0.5} />
                <Stop offset="100%" stopColor="#3A2A1E" stopOpacity={0} />
              </LinearGradient>
            </Defs>
            <Path
              testID={isCurrent ? 'heart-outline' : 'heart-outline-prev'}
              d={HEART_PATH}
              fill="#000000"
              stroke={`url(#${edgeId})`}
              strokeWidth={2}
            />
          </Svg>
        ) : (
          <Image
            testID={isCurrent ? 'heart-body-image' : undefined}
            source={isDark ? HEART_3D[state] : HEART_3D_LIGHT[state]}
            style={{ width: DOLL_HEART_SIZE, height: DOLL_HEART_SIZE }}
            resizeMode="contain"
          />
        )}
        {range === 'scattered' ? (
          <View
            testID={isCurrent ? 'heart-scattered-dots' : 'heart-scattered-dots-prev'}
            pointerEvents="none"
            style={styles.scatteredDots}
          >
            {SCATTERED_DOTS.map((dot, index) => (
              <View
                key={index}
                style={[
                  styles.scatteredDot,
                  {
                    left: dot.left,
                    top: dot.top,
                    width: dot.size,
                    height: dot.size,
                    borderRadius: dot.size / 2,
                    backgroundColor: coreColor,
                    shadowColor: glowColor,
                  },
                ]}
              />
            ))}
          </View>
        ) : null}
      </Animated.View>
    </>
  );
}

interface ScatterLayerProps extends DollBigHeartProps {
  layerIndex: number;
}

/**
 * 单层径向散光：常态是呼吸氛围光晕，轻拍时叠加错峰散出+拖尾。
 * 只有不透明度与呼吸胀缩变化——散出感来自三层错峰而非光环膨胀。
 */
function ScatterLayer({
  layerIndex,
  state,
  isDark,
  breathingGain,
  missElapsedMs,
  brightness,
  patElapsedMs,
}: ScatterLayerProps) {
  const uid = useId().replace(/[^A-Za-z0-9]/g, '');
  const glowId = `heartScatter-${uid}`;
  const layer = PAT_SCATTER_LAYERS[layerIndex];
  const { glowColor } = dollDotColors(isDark, state);

  const gain = dollHeartGainAt(state, breathingGain, missElapsedMs);
  const boost = state === 'dnd' ? 1 : patBrightnessBoostAt(patElapsedMs);
  const ambience = layer.peakOpacity * 0.55 * gain * brightness * boost;
  const pat =
    state === 'dnd'
      ? 0
      : patScatterLayerGainAt(layerIndex, patElapsedMs, breathingGain) * brightness;
  const size = layer.size * dollHeartScatterSizeFactorFor(state);

  return (
    <View
      testID={`heart-scatter-${layerIndex}`}
      pointerEvents="none"
      style={[
        styles.scatterLayer,
        {
          opacity: Math.min(1, ambience + pat * 1.5),
          transform: [{ scale: dollHeartGlowScaleAt(gain) * (1 + 0.35 * (boost - 1) * 2) }],
        },
      ]}
    >
      <Svg width={size} height={size} viewBox="0 0 248 248">
        <Defs>
          <RadialGradient id={glowId} cx="50%" cy="46%" r="50%">
            <Stop offset="0%" stopColor={glowColor} stopOpacity={0.55} />
            <Stop offset="35%" stopColor={glowColor} stopOpacity={0.3} />
            <Stop offset="65%" stopColor={glowColor} stopOpacity={0.13} />
            <Stop offset="85%" stopColor={glowColor} stopOpacity={0.04} />
            <Stop offset="100%" stopColor={glowColor} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Ellipse cx={124} cy={118} rx={120} ry={112} fill={`url(#${glowId})`} />
      </Svg>
    </View>
  );
}

/**
 * 玩偶灯语大爱心（AUDIT-17 #77 整套移植旧版）：224dp 预烘焙心体
 * + feathered 散光 + 三层径向氛围/轻拍散光 + 状态交叉淡入
 * （常规 700 / 想念进 300 / 余烬 2000 / 守夜 400ms）。
 * 不自建时钟：呼吸/想念/亮度/轻拍进度都由页面传入，与 8 灯点同源。
 */
export function DollBigHeart(props: DollBigHeartProps) {
  const { state, onPress, accessibilityLabel } = props;
  const transition = useRef(new Animated.Value(1)).current;
  const [prevState, setPrevState] = useState<DollLightState | null>(null);
  const shownRef = useRef(state);

  // 状态变化：旧层保留交叉淡出，新层按过渡时长淡入。
  useEffect(() => {
    const shown = shownRef.current;
    if (shown === state) return undefined;
    shownRef.current = state;
    const durationMs = dollHeartTransitionMs(shown, state);
    if (durationMs <= 0) {
      setPrevState(null);
      transition.setValue(1);
      return undefined;
    }
    setPrevState(shown);
    transition.setValue(0);
    const animation = Animated.timing(transition, {
      toValue: 1,
      duration: durationMs,
      easing: Easing.inOut(Easing.cubic),
      useNativeDriver: true,
    });
    animation.start();
    const timer = setTimeout(() => setPrevState(null), durationMs + 60);
    return () => {
      animation.stop();
      clearTimeout(timer);
    };
  }, [state, transition]);

  return (
    <Pressable
      testID="doll-big-heart"
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? '发光大爱心，轻拍传暖'}
      onPress={onPress}
      style={({ pressed }) => [styles.stage, pressed && styles.pressed]}
    >
      {PAT_SCATTER_LAYERS.map((layer, index) => (
        <ScatterLayer key={layer.delayMs} layerIndex={index} {...props} />
      ))}
      {prevState ? (
        <HeartFace {...props} state={prevState} transition={transition} isCurrent={false} />
      ) : null}
      <HeartFace {...props} transition={transition} isCurrent />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  stage: {
    width: DOLL_HEART_STAGE_SIZE,
    height: DOLL_HEART_STAGE_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scatterLayer: {
    position: 'absolute',
    width: DOLL_HEART_STAGE_SIZE,
    height: DOLL_HEART_STAGE_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
  },
  face: {
    position: 'absolute',
    width: DOLL_HEART_SIZE,
    height: DOLL_HEART_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
    // 无 shadow：阴影会在心外形成暗晕描出轮廓，羽化只靠资产 alpha。
  },
  scatteredDots: {
    position: 'absolute',
    width: DOLL_HEART_SIZE,
    height: DOLL_HEART_SIZE,
  },
  scatteredDot: {
    position: 'absolute',
    opacity: 0.85,
    shadowOpacity: 0.8,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 0 },
  },
  pressed: {
    opacity: 0.94,
  },
});
