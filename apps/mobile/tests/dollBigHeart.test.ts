import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from '@jest/globals';
import {
  DOLL_HEART_SIZE,
  DOLL_HEART_STAGE_SIZE,
  PAT_SCATTER_DURATION_MS,
  PAT_SCATTER_LAYERS,
  dollHeartBodyScaleAt,
  dollHeartColorwayFor,
  dollHeartGainAt,
  dollHeartGlowScaleAt,
  dollHeartOuterScatterOpacity,
  dollHeartRangeFor,
  dollHeartTransitionMs,
  missPulseGainAt,
  patScatterLayerGainAt,
} from '../src/state/dollHeart';
import {
  DOLL_CORE_COLORS,
  DOLL_GLOW_COLORS,
  DOLL_LIGHT_COLORS,
  dollDotColors,
} from '../src/theme/tokens';

const mobileRoot = join(__dirname, '..');

describe('AUDIT-17 (#77) 大爱心整套移植旧版', () => {
  test('状态色为旧版边缘采样色（深浅同值），浅色 core/glow 双色增强照旧版', () => {
    expect(DOLL_LIGHT_COLORS).toEqual({
      home: '#FFC28A',
      out: '#86E4BE',
      presleep: '#9AC0F1',
      sleep: '#FFC28A',
      miss: '#FFADC1',
      lost: '#BFBFBF',
      idle: '#FFC28A',
      dnd: '#000000',
    });
    // 深色 core/glow = 定义色；浅色加深增饱和（旧 coreColors.ts）。
    expect(DOLL_CORE_COLORS.dark).toEqual(DOLL_LIGHT_COLORS);
    expect(DOLL_GLOW_COLORS.dark).toEqual(DOLL_LIGHT_COLORS);
    expect(DOLL_CORE_COLORS.light.home).toBe('#FAAC65');
    expect(DOLL_GLOW_COLORS.light.home).toBe('#F0831F');
    expect(DOLL_GLOW_COLORS.light.lost).toBe('#5F5F5F');
    expect(dollDotColors(true, 'out')).toEqual({ coreColor: '#86E4BE', glowColor: '#86E4BE' });
    expect(dollDotColors(false, 'out')).toEqual({ coreColor: '#5FCEA0', glowColor: '#17A668' });
  });

  test('10 张预烘焙 3D 心体资产（深浅两套）+ 旧版 feathered 散光资产在仓', () => {
    for (const name of ['amber', 'mint', 'blue', 'pink', 'grey']) {
      for (const suffix of ['', '-light']) {
        const file = join(mobileRoot, 'assets/doll', `heart-3d-${name}${suffix}.png`);
        expect(existsSync(file)).toBe(true);
        const buf = readFileSync(file);
        expect(buf.readUInt32BE(16)).toBe(1024);
        expect(buf.readUInt32BE(20)).toBe(1024);
      }
    }
    const feathered = readFileSync(join(mobileRoot, 'assets/doll/heart-feathered.png'));
    expect(feathered.readUInt32BE(16)).toBe(768);
    expect(feathered.readUInt32BE(20)).toBe(768);
    // 通用染色三件套退役：halo/shading 不再在仓。
    expect(existsSync(join(mobileRoot, 'assets/doll/heart-halo.png'))).toBe(false);
    expect(existsSync(join(mobileRoot, 'assets/doll/heart-shading.png'))).toBe(false);
  });

  test('八态→心体色系与范围映射照旧版', () => {
    expect(dollHeartColorwayFor('home')).toBe('amber');
    expect(dollHeartColorwayFor('idle')).toBe('amber');
    expect(dollHeartColorwayFor('sleep')).toBe('amber');
    expect(dollHeartColorwayFor('out')).toBe('mint');
    expect(dollHeartColorwayFor('presleep')).toBe('blue');
    expect(dollHeartColorwayFor('miss')).toBe('pink');
    expect(dollHeartColorwayFor('lost')).toBe('grey');
    expect(dollHeartColorwayFor('dnd')).toBe('grey');
    expect(dollHeartRangeFor('sleep')).toBe('ember');
    expect(dollHeartRangeFor('lost')).toBe('scattered');
    expect(dollHeartRangeFor('dnd')).toBe('blackout');
    expect(dollHeartRangeFor('home')).toBe('full');
    expect(DOLL_HEART_SIZE).toBe(224);
    expect(DOLL_HEART_STAGE_SIZE).toBe(248);
  });

  test('交叉淡入时长：常规 700 / 想念进 300 / 余烬 2000 / 守夜 400 / 想念出 0', () => {
    expect(dollHeartTransitionMs('home', 'out')).toBe(700);
    expect(dollHeartTransitionMs('home', 'miss')).toBe(300);
    expect(dollHeartTransitionMs('miss', 'home')).toBe(0);
    expect(dollHeartTransitionMs('home', 'sleep')).toBe(2000);
    expect(dollHeartTransitionMs('home', 'dnd')).toBe(400);
    expect(dollHeartTransitionMs('dnd', 'home')).toBe(700);
  });

  test('呼吸：心体摆幅约 1.2%、光晕胀缩 0.92→1.12，增益下限 0.15 同相位', () => {
    expect(dollHeartBodyScaleAt(0)).toBeCloseTo(0.995, 6);
    expect(dollHeartBodyScaleAt(1)).toBeCloseTo(1.007, 6);
    expect(dollHeartGlowScaleAt(0)).toBeCloseTo(0.92, 6);
    expect(dollHeartGlowScaleAt(1)).toBeCloseTo(1.12, 6);
    // 非想念/非守夜增益 = 全局呼吸增益本身（与 8 灯点同值同相位）。
    expect(dollHeartGainAt('home', 0.15, null)).toBeCloseTo(0.15, 6);
    expect(dollHeartGainAt('lost', 0.8, null)).toBeCloseTo(0.8, 6);
    expect(dollHeartGainAt('dnd', 0.8, null)).toBe(0);
    // 入睡余烬：同相位、幅度压缩一半。
    expect(dollHeartGainAt('sleep', 1, null)).toBeCloseTo(0.15 + 0.85 * 0.5, 6);
    expect(dollHeartGainAt('sleep', 0.15, null)).toBeCloseTo(0.15, 6);
  });

  test('想念双脉呼吸打底叠加：起止等于当时呼吸增益，双峰可辨、谷值不灭', () => {
    const base = 0.4;
    expect(missPulseGainAt(0, base)).toBeCloseTo(base, 6);
    expect(missPulseGainAt(8000, base)).toBeCloseTo(base, 6);
    const peak1 = missPulseGainAt(150, base);
    const trough = missPulseGainAt(425, base);
    const peak2 = missPulseGainAt(725, base);
    expect(peak1).toBeGreaterThan(0.9);
    expect(peak2).toBeGreaterThan(0.9);
    expect(trough).toBeLessThan(peak1);
    expect(trough).toBeGreaterThan(0.15);
    // 保持段仍带压缩呼吸起伏（打底），不是常量。
    expect(missPulseGainAt(3000, 1)).toBeGreaterThan(missPulseGainAt(3000, 0.15));
    // 6–8s 融回：振幅展开，终点精确回呼吸增益。
    expect(missPulseGainAt(7000, 1)).toBeGreaterThan(missPulseGainAt(3000, 1));
    expect(dollHeartGainAt('miss', base, 150)).toBeCloseTo(peak1, 6);
  });

  test('轻拍三层径向散光：错峰散出+外层拖尾，无光环；守夜不散', () => {
    expect(PAT_SCATTER_DURATION_MS).toBe(2200);
    expect(PAT_SCATTER_LAYERS.map((l) => l.size)).toEqual([176, 212, 248]);
    expect(patScatterLayerGainAt(0, 0, 0.8)).toBe(0);
    expect(patScatterLayerGainAt(0, 2200, 0.8)).toBe(0);
    // 内层先亮，外层延迟 600ms 后才起。
    expect(patScatterLayerGainAt(0, 300, 0.8)).toBeGreaterThan(0);
    expect(patScatterLayerGainAt(2, 300, 0.8)).toBe(0);
    expect(patScatterLayerGainAt(2, 1200, 0.8)).toBeGreaterThan(0);
    // 拖尾：同为衰减段，外层衰减慢于内层（相对峰值保留更多）。
    const innerLate = patScatterLayerGainAt(0, 1800, 0.8) / 0.5;
    const outerLate = patScatterLayerGainAt(2, 1800, 0.8) / 0.22;
    expect(outerLate).toBeGreaterThan(innerLate);
  });

  test('feathered 外层散光：放大 1.16、低透明、浅色系数减半', () => {
    expect(dollHeartOuterScatterOpacity(true)).toBeCloseTo(0.35, 6);
    expect(dollHeartOuterScatterOpacity(false)).toBeCloseTo(0.16, 6);
    const src = readFileSync(join(mobileRoot, 'src/components/DollBigHeart.tsx'), 'utf8');
    expect(src).toContain('1.16');
    expect(src).toContain('heart-3d-amber.png');
    expect(src).toContain('heart-3d-pink-light.png');
    expect(src).toContain('heart-feathered.png');
    // 心体不用 tint（预烘焙光影），只有 feathered 散光层 tint 状态色。
    expect(src).not.toMatch(/heart-body-image[\s\S]{0,200}tintColor/);
    expect(src).toContain('heart-outline');
    expect(src).toContain('heart-scattered-dots');
    expect(src).not.toContain('ripple');
  });

  test('灯语页接 DollBigHeart、亮度联动 8 灯点、无扩散光环', () => {
    const page = readFileSync(join(mobileRoot, 'app/doll/light.tsx'), 'utf8');
    expect(page).toContain('DollBigHeart');
    expect(page).not.toContain('heart-halo.png');
    expect(page).not.toContain('heart-shading.png');
    expect(page).not.toContain('rippleRing');
    expect(page).toContain('brightness={brightnessPercent / 100}');
    const dot = readFileSync(join(mobileRoot, 'src/components/DollGlowDot.tsx'), 'utf8');
    expect(dot).toContain('dollDotColors');
    expect(dot).toContain('brightness');
  });
});
