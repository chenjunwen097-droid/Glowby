import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from '@jest/globals';
import { EMOTION_KEYS } from '../src/assets/placeholderSpec';
import { EMOTION_TINTS } from '../src/state/statusCard';

describe('Status card Polaroid editor, preview & archive animation', () => {
  test('EMOTION_TINTS defines light/dark halo tints and accent for all 12 emotions', () => {
    expect(Object.keys(EMOTION_TINTS)).toHaveLength(12);
    for (const key of EMOTION_KEYS) {
      const tint = EMOTION_TINTS[key];
      expect(tint.lightBg).toMatch(/^#/);
      expect(tint.darkBg).toMatch(/^rgba\(/);
      expect(tint.accent).toMatch(/^#/);
    }
  });

  test('emotion/card.tsx implements the taped Polaroid editor matching the visual spec', () => {
    const src = readFileSync(join(__dirname, '..', 'app/emotion/card.tsx'), 'utf8');
    expect(src).toContain('状态卡片');
    expect(src).toContain('轻点添一张此刻照片（可选）');
    expect(src).toContain('不传照片也会保留这枚心情光影');
    expect(src).toContain('点击这里，在相纸下方写给 TA 的话...');
    expect(src).toContain('预览我的状态');
    expect(src).toContain('来自 {authorLabel}');
    expect(src).toContain("rotate: '-1.4deg'");
    expect(src).toContain('EMOTION_TINTS');
  });

  test('emotion/card-preview.tsx isolates guest copy and animates archive tuck before navigating home', () => {
    const src = readFileSync(join(__dirname, '..', 'app/emotion/card-preview.tsx'), 'utf8');
    expect(src).toContain('预览状态');
    expect(src).toContain('shouldShowGuestDisclaimer(tier)');
    // AUDIT-01 (#60): local-only until wiring; banner + honest save copy.
    expect(src).toContain('LocalDemoBanner');
    expect(src).not.toContain('发布状态卡片');
    expect(src).toContain('返回修改');
    expect(src).toContain('保存到本机演示');
    expect(src).toContain('访客本机演示只存在这台设备上，重启后消失');
    // Freeze draft during archive tuck animation so redirect guard does not abort mid-flight.
    expect(src).toContain('archivedDraft');
    expect(src).toContain('Animated.sequence');
    expect(src).toContain("router.replace('/(tabs)' as never)");
  });
});
