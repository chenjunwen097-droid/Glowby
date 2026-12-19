import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from '@jest/globals';

describe('Doll light big heart (AUDIT-17), framed card & draggable brightness slider', () => {
  test('heart-feathered.png is the old 768x768 white alpha mask for tinted scatter', () => {
    const buf = readFileSync(join(__dirname, '..', 'assets/doll/heart-feathered.png'));
    expect(buf.readUInt32BE(16)).toBe(768);
    expect(buf.readUInt32BE(20)).toBe(768);
    // 10 张预烘焙心体与波形规格见 tests/dollBigHeart.test.ts。
    expect(existsSync(join(__dirname, '..', 'assets/doll/heart-halo.png'))).toBe(false);
    expect(existsSync(join(__dirname, '..', 'assets/doll/heart-shading.png'))).toBe(false);
  });

  test('doll/light.tsx frames DollBigHeart and warm-tap pill inside GlassSurface', () => {
    const src = readFileSync(join(__dirname, '..', 'app/doll/light.tsx'), 'utf8');
    expect(src).toContain('DollBigHeart');
    expect(src).not.toContain('heart-halo.png');
    expect(src).not.toContain('rippleRing');
    expect(src).toContain('heroCard');
    expect(src).toContain('轻拍传暖');
    expect(src).not.toContain('stepBtn');
    expect(src).not.toContain('brightnessPercent - 10');
    expect(src).not.toContain('brightnessPercent + 10');
    expect(src).toContain('Gesture.Pan()');
    expect(src).toContain('accessibilityRole="adjustable"');
  });
});
