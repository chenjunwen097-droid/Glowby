import { BREATHING_CLOCK, type DollLightState } from '../theme/tokens';
import { DOLL_MISS_PULSE_WINDOW_MS } from './dollLight';

/**
 * 玩偶灯语大爱心纯逻辑（AUDIT-17 #77，整套移植旧版 DollBigHeart /
 * coreColors 口径，旧版 767a360）：
 * - 心体是按状态色预烘焙的 3D 资产（深浅两套），tintColor 丢光影，
 *   心体不用 tint；外层 feathered 资产 tint 状态色散光（放大 1.16、
 *   低透明、浅色系数减半）。
 * - 统一呼吸 4s 周期、下限 0.15，与 8 灯点共用同一呼吸时钟同相位；
 *   亮度只由滑条控制。心体基本不动（摆幅约 1.2%），呼吸主要由
 *   光晕胀缩向外扩散表达。
 * - 想念双脉呼吸打底叠加（不保持选中，事件语义见 dollLight.ts）；
 *   轻拍是内部三层径向散光错峰散出带拖尾，无光环、不发想念；
 *   守夜全黑只留渐变轮廓（寄存语义在 dollLight.ts）；失联散点；
 *   入睡心体缩 0.84 余烬（同相位、幅度压缩一半）。
 *
 * 本模块只算数值：breathingGain 即全局呼吸时钟的当前增益
 * （breathingClock 的 opacity，含 0.15 下限），与灯点同值同相位。
 */

/** 舞台边长（dp）：散光三层最大 248，心体 224。 */
export const DOLL_HEART_STAGE_SIZE = 248;
export const DOLL_HEART_SIZE = 224;
/** 入睡余烬心体缩放。 */
export const DOLL_HEART_SLEEP_SCALE = 0.84;
/** feathered 外层散光放大倍数。 */
export const DOLL_HEART_OUTER_SCATTER_SCALE = 1.16;

/** 轻拍散光总时长（ms）：错峰散出 + 拖尾衰减走完。 */
export const PAT_SCATTER_DURATION_MS = 2200;

/** 散光三层（内→外）：尺寸递增、峰值递减、延迟递增、拖尾递长。 */
export const PAT_SCATTER_LAYERS: readonly {
  delayMs: number;
  size: number;
  peakOpacity: number;
  trailTauMs: number;
}[] = [
  { delayMs: 0, size: 176, peakOpacity: 0.5, trailTauMs: 420 },
  { delayMs: 300, size: 212, peakOpacity: 0.34, trailTauMs: 620 },
  { delayMs: 600, size: 248, peakOpacity: 0.22, trailTauMs: 900 },
];

/** 预烘焙心体色系（assets/doll/heart-3d-{colorway}[-light].png）。 */
export type DollHeartColorway = 'amber' | 'mint' | 'blue' | 'pink' | 'grey';

export function dollHeartColorwayFor(state: DollLightState): DollHeartColorway {
  switch (state) {
    case 'out':
      return 'mint';
    case 'presleep':
      return 'blue';
    case 'miss':
      return 'pink';
    case 'lost':
    case 'dnd':
      return 'grey';
    default:
      // home / idle / sleep 共用琥珀心体（旧版口径）。
      return 'amber';
  }
}

/** 光晕范围：全板 / 心口余烬 / 散点弱光 / 全黑轮廓。 */
export type DollHeartRange = 'full' | 'ember' | 'scattered' | 'blackout';

export function dollHeartRangeFor(state: DollLightState): DollHeartRange {
  if (state === 'sleep') return 'ember';
  if (state === 'lost') return 'scattered';
  if (state === 'dnd') return 'blackout';
  return 'full';
}

/**
 * 状态切换交叉淡入时长（ms）：进守夜 400、进想念 300、想念出 0
 * （6–8s 融回已在事件波形内）、进余烬（入睡）2000、其余常规 700。
 */
export function dollHeartTransitionMs(from: DollLightState, to: DollLightState): number {
  if (to === 'dnd') return 400;
  if (to === 'miss') return 300;
  if (from === 'miss') return 0;
  if (to === 'sleep') return 2000;
  return 700;
}

/** 小熊式呼吸：心体缩放幅度 1.2%，扩散在光晕层。 */
export function dollHeartBodyScaleAt(gain: number): number {
  return 0.995 + 0.012 * gain;
}

/** 光晕扩散缩放：随同一呼吸增益 0.92→1.12 胀缩。 */
export function dollHeartGlowScaleAt(gain: number): number {
  return 0.92 + 0.2 * gain;
}

/**
 * feathered 外层散光不透明系数：浅色下散光 tint 状态色贴白底会成
 * 灰边，系数减半保通透；深色不变（旧版 0.35 / 0.16）。
 */
export function dollHeartOuterScatterOpacity(isDark: boolean): number {
  return isDark ? 0.35 : 0.16;
}

/** 范围→散光尺寸系数：余烬/散点只收窄光晕范围，峰值亮度不乘系数。 */
export function dollHeartScatterSizeFactorFor(state: DollLightState): number {
  if (state === 'sleep') return 0.55;
  if (state === 'lost') return 0.7;
  return 1;
}

/**
 * 想念事件波形「呼吸打底加双脉叠加」（总时长 8s 整，旧版口径）：
 * 0–300ms 第一次脉亮、300–550ms 回落、550–900ms 第二次脉亮，
 * 之后压缩呼吸打底保持，6–8s 振幅展开融回。同步呼吸时钟不重置、
 * 相位继续推进；事件起止增益都精确等于当时呼吸增益，切回原状态
 * 相位连续、无跳亮跳暗。breathingGain 为当前呼吸增益（含下限）。
 */
export function missPulseGainAt(elapsedMs: number, breathingGain: number): number {
  const floor = BREATHING_CLOCK.minOpacity;
  if (elapsedMs <= 0 || elapsedMs >= DOLL_MISS_PULSE_WINDOW_MS) {
    return breathingGain;
  }
  let pulse = 0;
  if (elapsedMs < 300) {
    pulse = Math.sin((elapsedMs / 300) * Math.PI);
  } else if (elapsedMs >= 550 && elapsedMs < 900) {
    pulse = Math.sin(((elapsedMs - 550) / 350) * Math.PI);
  }
  // 呼吸振幅压缩系数：进事件 300ms 内 1→0.55（与首脉同窗），
  // 保持段恒 0.55，6–8s 融回 0.55→1。
  let compression = 0.55;
  if (elapsedMs < 300) {
    compression = 1 + (0.55 - 1) * (elapsedMs / 300);
  } else if (elapsedMs > 6000) {
    compression = 0.55 + (1 - 0.55) * ((elapsedMs - 6000) / 2000);
  }
  const breathingBase = floor + (breathingGain - floor) * compression;
  // 双脉 screen 叠加：峰值推向近满亮，谷值只剩压缩呼吸打底。
  return 1 - (1 - breathingBase) * (1 - 0.9 * pulse);
}

/**
 * 大爱心增益：守夜恒 0（全黑）；想念走呼吸打底加双脉叠加
 * （missElapsedMs 为 null 表示事件未进行，静态预览取保持段中位）；
 * 入睡余烬同相位幅度压缩一半；其余（含待配对/失联）走统一呼吸，
 * 范围差异另由光晕范围表达。
 */
export function dollHeartGainAt(
  state: DollLightState,
  breathingGain: number,
  missElapsedMs: number | null,
): number {
  if (state === 'dnd') return 0;
  if (state === 'miss') {
    if (missElapsedMs === null) return 0.55;
    return missPulseGainAt(missElapsedMs, breathingGain);
  }
  if (state === 'sleep') {
    const floor = BREATHING_CLOCK.minOpacity;
    return floor + (breathingGain - floor) * 0.5;
  }
  return breathingGain;
}

/** 轻拍亮度倍率：冲到 150% 再回落（旧版口径），未进行为 1。 */
export function patBrightnessBoostAt(patElapsedMs: number | null): number {
  if (patElapsedMs === null || patElapsedMs < 0 || patElapsedMs >= PAT_SCATTER_DURATION_MS) {
    return 1;
  }
  return 1 + 0.5 * Math.sin((patElapsedMs / PAT_SCATTER_DURATION_MS) * Math.PI);
}

/**
 * 轻拍散光单层增益（0–peakOpacity）：内层先散出、外层错峰跟上，
 * 峰后指数衰减且外层时间常数更大——拖尾留在外层。整体乘呼吸
 * 氛围调制（呼吸高位散光更亮），与统一呼吸时钟同相位。
 * elapsedMs 为 null / ≤0 / ≥ 总时长恒 0。无光环：只有径向散光。
 */
export function patScatterLayerGainAt(
  layerIndex: number,
  elapsedMs: number | null,
  breathingGain: number,
): number {
  if (elapsedMs === null || elapsedMs <= 0 || elapsedMs >= PAT_SCATTER_DURATION_MS) return 0;
  const layer = PAT_SCATTER_LAYERS[layerIndex];
  if (!layer) return 0;
  const t = elapsedMs - layer.delayMs;
  if (t <= 0) return 0;
  const riseT = Math.max(0, Math.min(1, t / 520));
  const rise = 1 - Math.pow(1 - riseT, 3);
  const decay = t <= 520 ? 1 : Math.exp(-(t - 520) / layer.trailTauMs);
  const breathingAmbience = 0.72 + 0.28 * breathingGain;
  return layer.peakOpacity * rise * decay * breathingAmbience;
}
