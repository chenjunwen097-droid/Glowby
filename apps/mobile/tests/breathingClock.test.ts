import { expect, test } from '@jest/globals';
import { computeBreathingOpacity, getDollLightVisual } from '../src/theme/breathingClock';
import type { DollLightState } from '../src/theme/tokens';

test('computeBreathingOpacity follows 4s u^2.2 curve with 0.15 floor', () => {
  expect(computeBreathingOpacity(0)).toBeCloseTo(0.15, 6);
  expect(computeBreathingOpacity(2000)).toBeCloseTo(1.0, 6);
  expect(computeBreathingOpacity(4000)).toBeCloseTo(0.15, 6);
  expect(computeBreathingOpacity(1000)).toBeCloseTo(0.15 + 0.85 * Math.pow(0.5, 2.2), 6);
  expect(computeBreathingOpacity(-2000)).toBeCloseTo(1.0, 6);
});

test('getDollLightVisual maps all 8 states to canonical hex colors and pulse rules', () => {
  const expectedColors: Record<DollLightState, string> = {
    home: '#FFC28A',
    out: '#86E4BE',
    presleep: '#9AC0F1',
    sleep: '#FFC28A',
    miss: '#FFADC1',
    lost: '#BFBFBF',
    idle: '#FFC28A',
    dnd: '#000000',
  };

  (Object.keys(expectedColors) as DollLightState[]).forEach((state) => {
    const visual = getDollLightVisual(state);
    expect(visual.color).toBe(expectedColors[state]);
  });

  const dnd = getDollLightVisual('dnd');
  expect(dnd.isOutlineOnly).toBe(true);
  expect(dnd.shouldPulse).toBe(false);

  const dndOverride = getDollLightVisual('home', { dndEnabled: true });
  expect(dndOverride.color).toBe('#000000');
  expect(dndOverride.isOutlineOnly).toBe(true);
  expect(dndOverride.shouldPulse).toBe(false);

  const lost = getDollLightVisual('lost');
  // 旧版口径：失联参与统一呼吸（散点弱光），只有守夜停呼吸。
  expect(lost.shouldPulse).toBe(true);
  expect(lost.isOutlineOnly).toBe(false);

  const miss = getDollLightVisual('miss');
  expect(miss.isMissBurst).toBe(true);
  expect(miss.shouldPulse).toBe(true);
});
