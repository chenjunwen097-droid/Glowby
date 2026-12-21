import { expect, test } from '@jest/globals';
import { getSurfaceStyleContract, type SurfaceLevel } from '../src/components/surfaceStyles';
import { THEME_TOKENS, type ThemeMode } from '../src/theme/tokens';

const LEVELS: SurfaceLevel[] = ['L1', 'L2', 'L3'];
const MODES: ThemeMode[] = ['dark', 'light'];

test('outer shadow wrapper never sets overflow hidden and content never sets flex 1 without explicit height', () => {
  for (const level of LEVELS) {
    for (const mode of MODES) {
      const implicit = getSurfaceStyleContract(level, mode);
      expect(implicit.outerStyle.overflow).toBeUndefined();
      expect(implicit.contentStyle.flex).toBeUndefined();

      const explicit = getSurfaceStyleContract(level, mode, { hasExplicitHeight: true });
      expect(explicit.outerStyle.overflow).toBeUndefined();
      expect(explicit.contentStyle.flex).toBe(1);
    }
  }
});

test('L1, L2, and L3 contracts enforce spec.md §1.3 visual hierarchy', () => {
  for (const mode of MODES) {
    const tokens = THEME_TOKENS[mode];

    const l1 = getSurfaceStyleContract('L1', mode);
    expect(l1.hasShadow).toBe(false);
    expect(l1.borderWidth).toBe(1);
    expect(l1.borderGradient).toBeNull();
    expect(l1.glowAlpha).toBe(0);

    const l2 = getSurfaceStyleContract('L2', mode);
    expect(l2.hasShadow).toBe(true);
    expect(l2.borderGradient).not.toBeNull();
    expect(l2.glowAlpha).toBe(tokens.surfaceL2GlowAlpha);
    expect(l2.contentStyle.overflow).toBe('hidden');

    const l3 = getSurfaceStyleContract('L3', mode);
    expect(l3.hasShadow).toBe(true);
    expect(l3.backgroundGradient).toEqual(tokens.l3Gradient);
    expect(l3.glowAlpha).toBe(tokens.surfaceL3GlowAlpha);
    expect(l3.contentStyle.overflow).toBe('hidden');
  }
});

test('opaque option uses solid overlayOpaqueBg to prevent ghosting', () => {
  for (const mode of MODES) {
    const tokens = THEME_TOKENS[mode];
    const opaqueL2 = getSurfaceStyleContract('L2', mode, { opaque: true });
    expect(opaqueL2.contentStyle.backgroundColor).toBe(tokens.overlayOpaqueBg);
    expect(opaqueL2.backgroundGradient).toBeNull();
    expect(opaqueL2.glowAlpha).toBe(0);

    const opaqueL3 = getSurfaceStyleContract('L3', mode, { opaque: true });
    expect(opaqueL3.contentStyle.backgroundColor).toBe(tokens.overlayOpaqueBg);
    expect(opaqueL3.backgroundGradient).toBeNull();
    expect(opaqueL3.glowAlpha).toBe(0);
  }
});

function rgbaAlpha(color: string): number {
  const match = color.match(/^rgba\(\s*\d+\s*,\s*\d+\s*,\s*\d+\s*,\s*([\d.]+)\s*\)$/);
  if (!match) throw new Error(`expected rgba() color, got ${color}`);
  return Number(match[1]);
}

/**
 * AUDIT-16 (#76): in light mode the L2/L3 border gradient sits behind a
 * translucent inner layer, so a near-opaque white top-left stop showed
 * through the whole interior as a rectangular frame band, the straight
 * rimHighlight hairline read as a white strip, and the saturated corner
 * glow patch sharpened the top-left contrast. Lock the light layer
 * parameters so none of the three layers can re-form a visible band,
 * while dark values stay byte-identical (no dark regression).
 */
test('light L2/L3 layers cannot form a rectangular frame band or white strip (#76)', () => {
  const l2 = getSurfaceStyleContract('L2', 'light');
  const l3 = getSurfaceStyleContract('L3', 'light');

  // Inner layer nearly opaque: border gradient cannot show through it.
  expect(rgbaAlpha(l2.contentStyle.backgroundColor as string)).toBeGreaterThanOrEqual(0.88);
  for (const stop of l3.backgroundGradient ?? []) {
    expect(rgbaAlpha(stop)).toBeGreaterThanOrEqual(0.9);
  }

  // Border gradient: no near-opaque white slab at top-left, and the
  // bottom-right frame must not vanish (bounded diagonal alpha ratio).
  for (const contract of [l2, l3]) {
    const alphas = (contract.borderGradient ?? []).map(rgbaAlpha);
    expect(Math.max(...alphas)).toBeLessThanOrEqual(0.65);
    expect(Math.max(...alphas) / Math.min(...alphas)).toBeLessThanOrEqual(3);
  }

  // Straight rim hairline and bottom inner shade stay below visibility
  // on cream/peach interiors (rim is additionally rendered at 0.35 opacity).
  expect(rgbaAlpha(l2.rimHighlight)).toBeLessThanOrEqual(0.15);
  expect(rgbaAlpha(l2.innerShade[1])).toBeLessThanOrEqual(0.04);

  // Corner glow patch stays a faint wash, not a contrasting warm block.
  expect(l2.glowAlpha).toBeLessThanOrEqual(0.15);
  expect(l3.glowAlpha).toBeLessThanOrEqual(0.25);
});

test('dark surface layer parameters match dark glassmorphism spec', () => {
  const tokens = THEME_TOKENS.dark;
  expect(tokens.l2Bg).toBe('rgba(42,32,24,0.66)');
  expect(tokens.l2BorderGradient).toEqual([
    'rgba(240, 216, 184, 0.65)',
    'rgba(210, 175, 130, 0.18)',
    'rgba(255, 210, 150, 0.08)',
  ]);
  expect(tokens.l3Gradient).toEqual([
    'rgba(62,48,36,0.62)',
    'rgba(42,32,24,0.72)',
    'rgba(28,22,17,0.82)',
  ]);
  expect(tokens.l3BorderGradient).toEqual([
    'rgba(240, 216, 184, 0.65)',
    'rgba(210, 175, 130, 0.18)',
    'rgba(255, 210, 150, 0.08)',
  ]);
  expect(tokens.cardRimHighlight).toBe('rgba(255,236,209,0.14)');
  expect(tokens.cardInnerShade).toEqual(['rgba(10,6,3,0)', 'rgba(10,6,3,0.22)']);
  expect(tokens.surfaceL2GlowAlpha).toBe(0.16);
  expect(tokens.surfaceL3GlowAlpha).toBe(0.28);
});
