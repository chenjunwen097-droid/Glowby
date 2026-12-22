import { createHash } from 'crypto';
import { readFileSync } from 'fs';
import { join } from 'path';
import { expect, test } from '@jest/globals';
import { getSurfaceStyleContract } from '../src/components/surfaceStyles';
import { THEME_TOKENS } from '../src/theme/tokens';

const root = join(__dirname, '..');
const sha = (p: string) => createHash('sha256').update(readFileSync(join(root, p))).digest('hex');
const read = (p: string) => readFileSync(join(root, p), 'utf8');

test('dark border uses specular gradient, 1px width, light unchanged', () => {
  const specular = [
    'rgba(240, 216, 184, 0.65)',
    'rgba(210, 175, 130, 0.18)',
    'rgba(255, 210, 150, 0.08)',
  ];
  expect(THEME_TOKENS.dark.l2BorderGradient).toEqual(specular);
  expect(THEME_TOKENS.dark.l3BorderGradient).toEqual(specular);
  expect(getSurfaceStyleContract('L2', 'dark').borderWidth).toBe(1);
  expect(getSurfaceStyleContract('L2', 'light').borderWidth).toBe(0.75);
  expect(read('src/components/GlassSurface.tsx')).toContain('locations={[0, 0.38, 1]}');
});

test('light bear is byte-identical and silk arcs use original parameters', () => {
  expect(sha('assets/home/artifact-doll-light.png')).toBe(
    '9642ed74fc5659d18c1491f448ae6db1235bf55763935ffd740e1602bdc8dde5',
  );
  const home = read('app/(tabs)/index.tsx');
  expect(home).toContain('quickSilkArc');
  expect(home).toContain('quickSilkArcAlt');
  expect(home).toContain("rgba(255,245,240,0.58)");
  expect(home).toContain("rgba(244,212,186,0.30)");
});

test('home top pills use 30dp full-radius convex glass, lamp dot untouched', () => {
  const home = read('app/(tabs)/index.tsx');
  expect(home).toContain('height: 30');
  expect(home).toContain('borderRadius: 999');
  expect(home).toContain('doll-pill-convex-highlight');
  expect(home).toContain('doll-pill-convex-reflect');
  expect(home).toContain('<DollGlowDot state={partnerLamp.dotState} size={8} />');
});
