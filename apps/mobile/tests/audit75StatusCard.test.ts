import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from '@jest/globals';
import { EMOTION_KEYS, PLACEHOLDER_MANIFEST } from '../src/assets/placeholderSpec';
import { clampPhotoAspectRatio } from '../src/components/AdaptiveStatusPhoto';

const MOBILE_ROOT = join(__dirname, '..');

function readSrc(relativePath: string): string {
  return readFileSync(join(MOBILE_ROOT, relativePath), 'utf8');
}

describe('AUDIT-15 (#75) status card alignment with the old version', () => {
  test('12 emotion assets are the 320px smoothed faced set, not 128px placeholder orbs', () => {
    const emotionSpecs = PLACEHOLDER_MANIFEST.filter((spec) => spec.kind === 'emotion');
    expect(emotionSpecs).toHaveLength(12);
    for (const key of EMOTION_KEYS) {
      const spec = emotionSpecs.find((s) => s.relativePath === `emotions/${key}.png`);
      expect(spec).toBeDefined();
      expect(spec?.width).toBe(320);
      expect(spec?.height).toBe(320);
      // IHDR width/height of the actual file on disk.
      const buf = readFileSync(join(MOBILE_ROOT, 'assets', `emotions/${key}.png`));
      expect(buf.readUInt32BE(16)).toBe(320);
      expect(buf.readUInt32BE(20)).toBe(320);
    }
    // The placeholder generator must no longer overwrite the faced assets.
    const generator = readSrc('scripts/generate-placeholders.mjs');
    expect(generator).not.toContain('emotions/${key}.png');
  });

  test('publish ceremony restores flash -> tape spring -> lift/fade (old runPublishCeremony)', () => {
    const src = readSrc('app/emotion/card-preview.tsx');
    // Stage 1: flash to 0.48 in 160ms + tape spring to 1.15 (friction 5).
    expect(src).toContain('flashOpacity');
    expect(src).toContain('toValue: 0.48');
    expect(src).toContain('tapeScale');
    expect(src).toContain('toValue: 1.15');
    expect(src).toContain('friction: 5');
    // Stage 3: card lifts -28, scales 0.94, fades to 0.14 over 360ms.
    expect(src).toContain('toValue: -28');
    expect(src).toContain('toValue: 0.94');
    expect(src).toContain('toValue: 0.14');
    // Old stamp + tuck-into-home archive animation is gone.
    expect(src).not.toContain('stampScale');
    expect(src).not.toContain('toValue: 260');
    expect(src).not.toContain('toValue: 0.16');
  });

  test('publish / back-to-edit buttons use lucide icons, not text glyphs', () => {
    const src = readSrc('app/emotion/card-preview.tsx');
    expect(src).toContain("from 'lucide-react-native'");
    expect(src).toContain('CloudUpload');
    expect(src).toContain('PenLine');
    expect(src).not.toContain('>↑<');
    expect(src).not.toContain('>✎<');
  });

  test('AdaptiveStatusPhoto clamps frame ratio 0.75-1.65 from the loaded image', () => {
    const componentPath = join(MOBILE_ROOT, 'src/components/AdaptiveStatusPhoto.tsx');
    expect(existsSync(componentPath)).toBe(true);
    expect(clampPhotoAspectRatio(300, 400)).toBe(0.75);
    expect(clampPhotoAspectRatio(400, 400)).toBe(1);
    expect(clampPhotoAspectRatio(1600, 1000)).toBe(1.6);
    expect(clampPhotoAspectRatio(200, 800)).toBe(0.75);
    expect(clampPhotoAspectRatio(1600, 400)).toBe(1.65);
    expect(clampPhotoAspectRatio(0, 100)).toBeCloseTo(4 / 3, 4);

    const src = readSrc('src/components/AdaptiveStatusPhoto.tsx');
    expect(src).toContain('onLoad');
    expect(src).toContain('resizeMode="cover"');
    expect(src).toContain('maxHeight');
  });

  test('home detail modal uses AdaptiveStatusPhoto (maxH 340), no fixed-height crop', () => {
    const src = readSrc('app/(tabs)/index.tsx');
    expect(src).toContain('AdaptiveStatusPhoto');
    expect(src).toContain('maxHeight={340}');
    expect(src).not.toContain('modalPhoto');
    expect(src).not.toContain('height: 180');
  });

  test('detail actions are card-external 48dp solid buttons with icons; remove needs confirm', () => {
    const src = readSrc('app/(tabs)/index.tsx');
    // Old labels + icons.
    expect(src).toContain('取消状态');
    expect(src).toContain('更换状态');
    expect(src).toContain('CircleX');
    expect(src).toContain('PenLine');
    // 48dp solid action buttons.
    expect(src).toContain('height: 48');
    // Top-right X close + backdrop close.
    expect(src).toContain('收起状态卡片');
    expect(src).toContain('关闭状态卡片背景');
    // Two-step removal: confirm dialog before removeMyCard runs.
    expect(src).toContain('confirmingRemove');
    expect(src).toContain('确认取消当前状态？');
    expect(src).toContain('确认取消');
    // The cancel button itself must not remove directly.
    const cancelIdx = src.indexOf('accessibilityLabel="取消状态"');
    expect(cancelIdx).toBeGreaterThan(-1);
    const cancelBlock = src.slice(cancelIdx, cancelIdx + 400);
    expect(cancelBlock).toContain('setConfirmingRemove(true)');
    expect(cancelBlock).not.toContain('removeMyCard()');
  });
});
