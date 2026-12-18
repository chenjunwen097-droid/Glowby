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
  }
});
