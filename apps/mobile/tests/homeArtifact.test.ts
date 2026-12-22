import { expect, test } from '@jest/globals';
import {
  HOME_ARTIFACT,
  computeArtifactBreathRatio,
  getHomeArtifactVisual,
  getHomeQuickCardContentWidth,
} from '../src/theme/homeArtifact';

test('#71 双卡资产放大到 88-96dp 且 390 宽不溢出半宽卡内容区', () => {
  expect(HOME_ARTIFACT.iconSize).toBe(72);
  // 浅色小熊主体只占画布约六成，同框显小，单独放大到 84dp 补视觉分量
  expect(HOME_ARTIFACT.lightBearIconSize).toBe(84);
  expect(HOME_ARTIFACT.lightBearIconSize).toBeLessThanOrEqual(getHomeQuickCardContentWidth(390));
  expect(HOME_ARTIFACT.backdropSize).toBe(80);
  // 390 屏: 左右 padding 18 + 双卡 gap 14 => 单卡 170, 卡内 padding 14 => 内容 142
  expect(getHomeQuickCardContentWidth(390)).toBe(142);
  expect(HOME_ARTIFACT.iconSize).toBeLessThanOrEqual(getHomeQuickCardContentWidth(390));
  expect(HOME_ARTIFACT.backdropSize).toBeLessThanOrEqual(getHomeQuickCardContentWidth(390));
  // halo 为绝对定位光晕, 不得宽于单卡本身 (170), 避免洗到邻卡/标题
  expect(getHomeArtifactVisual('dark').haloSize).toBeLessThanOrEqual(170);
  expect(getHomeArtifactVisual('light').haloSize).toBeLessThanOrEqual(170);
});

test('#71 呼吸口径: 4s 周期、下限 0.15、双卡错峰', () => {
  expect(HOME_ARTIFACT.breathPeriodMs).toBe(4000);
  expect(HOME_ARTIFACT.breathMinRatio).toBe(0.15);
  expect(HOME_ARTIFACT.staggerMs).toBeGreaterThan(0);
  expect(HOME_ARTIFACT.staggerMs).toBeLessThan(HOME_ARTIFACT.breathPeriodMs / 2);
  expect(computeArtifactBreathRatio(0)).toBeCloseTo(0.15, 6);
  expect(computeArtifactBreathRatio(1)).toBeCloseTo(1, 6);
  // 与全局呼吸时钟同曲线 u^2.2
  expect(computeArtifactBreathRatio(0.5)).toBeCloseTo(0.15 + 0.85 * Math.pow(0.5, 2.2), 6);
});

test('#71 浅色对比: halo 峰值显著低于深色且有柔和底衬; 深色无底衬不回归', () => {
  const light = getHomeArtifactVisual('light');
  const dark = getHomeArtifactVisual('dark');
  // 旧浅色 halo 静态 0.46 洗边; 新峰值须明显更低, 且 halo 不大于深色
  expect(light.haloPeakOpacity).toBeLessThan(0.46);
  expect(light.haloPeakOpacity).toBeLessThan(dark.haloPeakOpacity);
  expect(light.haloSize).toBeLessThanOrEqual(dark.haloSize);
  // 奶油熊靠底衬拉开边缘: 浅色有底衬色+描边, 深色不加 (保持原观感)
  expect(light.backdropColor).not.toBeNull();
  expect(light.backdropBorderColor).not.toBeNull();
  expect(dark.backdropColor).toBeNull();
  expect(dark.backdropBorderColor).toBeNull();
  // 深色峰值保持旧值 0.58, 只从静态改为呼吸
  expect(dark.haloPeakOpacity).toBe(0.58);
});
