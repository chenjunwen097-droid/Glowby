import { BREATHING_CLOCK, type ThemeMode } from './tokens';

/**
 * 首页「现在就做」双卡（玩偶灯语小熊 / 情感胶囊）资产视觉参数 (#71 补充)。
 *
 * 旧版四格横排小卡用 72dp；新版双半宽大卡里 72dp 占比过小，放大到 92dp
 * (88–96 区间中值)。390 宽下单卡 170dp、内容区 142dp，92dp 图标 +
 * 100dp 底衬均不溢出，标题/文案在资产下方正常排布不重叠。
 *
 * 呼吸恢复旧版 BreathingFeatheredAsset 口径：只呼吸底层 halo、资产本体
 * 保持锐利静止；周期与全局呼吸时钟一致 (4s、下限 0.15、u^2.2 曲线)，
 * 双卡以 staggerMs 错峰。守夜/失联等灯语状态口径不在此处理（首页双卡
 * 是入口资产，不是状态灯）。
 *
 * 浅色对比：奶油色小熊/胶囊在浅色奶油卡面上低对比，旧 128dp halo
 * 静态 0.46 进一步洗边。浅色改小 halo + 降峰值，并在资产下加一层
 * 柔和暖色底衬盘（含描边）拉开边缘；资产本身不重绘/不换图。
 * 深色保持旧 halo 尺寸量级与 0.58 峰值、无底衬，只由静态改呼吸。
 */
export const HOME_ARTIFACT = {
  iconSize: 72,
  // 浅色小熊完整素材主体只占画布约六成（胶囊约四分之三），同为 72dp 时
  // 视觉分量明显偏小；仅浅色小熊放大到 84dp，不重裁素材、其余资产不变。
  lightBearIconSize: 84,
  backdropSize: 80,
  breathPeriodMs: BREATHING_CLOCK.periodMs,
  breathMinRatio: BREATHING_CLOCK.minOpacity,
  staggerMs: 650,
} as const;

export interface HomeArtifactVisual {
  haloSize: number;
  haloPeakOpacity: number;
  backdropColor: string | null;
  backdropBorderColor: string | null;
}

export function getHomeArtifactVisual(mode: ThemeMode): HomeArtifactVisual {
  if (mode === 'light') {
    return {
      haloSize: 120,
      haloPeakOpacity: 0.24,
      backdropColor: 'rgba(184,116,42,0.13)',
      backdropBorderColor: 'rgba(184,116,42,0.22)',
    };
  }
  return {
    haloSize: 132,
    haloPeakOpacity: 0.58,
    backdropColor: null,
    backdropBorderColor: null,
  };
}

/**
 * 呼吸进度 0..1 -> halo 透明度比例，与全局呼吸时钟同曲线：
 * minRatio + (1 - minRatio) * progress^gamma (4s 周期由调用方动画保证)。
 */
export function computeArtifactBreathRatio(progress: number): number {
  const clamped = Math.min(1, Math.max(0, progress));
  const { breathMinRatio } = HOME_ARTIFACT;
  return breathMinRatio + (1 - breathMinRatio) * Math.pow(clamped, BREATHING_CLOCK.gamma);
}

/**
 * 首页双卡单卡内容区宽度：屏宽 - 左右 padding 18*2 - 双卡 gap 14，
 * 再除以 2 得单卡宽，减卡内 paddingHorizontal 14*2。
 */
export function getHomeQuickCardContentWidth(viewportWidth: number): number {
  return (viewportWidth - 18 * 2 - 14) / 2 - 14 * 2;
}
