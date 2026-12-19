import { expect, test } from '@jest/globals';
import { getButtonStyleContract } from '../src/components/buttonStyles';
import { THEME_TOKENS, type ThemeMode } from '../src/theme/tokens';

const MODES: ThemeMode[] = ['dark', 'light'];

test('primary button carries three-stop gold gradient, top highlight and bloom shadow', () => {
  for (const mode of MODES) {
    const tokens = THEME_TOKENS[mode];
    const c = getButtonStyleContract('primary', mode);
    expect(c.gradient).toEqual(tokens.ctaGradient);
    expect(c.gradient).toHaveLength(3);
    // 受光高光: horizontal fade through the ctaHighlight token, not a hard bar.
    expect(c.highlightGradient).not.toBeNull();
    expect(c.highlightGradient?.[1]).toBe(tokens.ctaHighlight);
    // bloom 投影 lives on the outer carrier, which must not clip it.
    expect(c.outerStyle.shadowColor).toBe(tokens.ctaBloomColor);
    expect(c.outerStyle.shadowOpacity).toBeGreaterThan(0);
    expect(c.outerStyle.elevation).toBeGreaterThan(0);
    expect(c.outerStyle.overflow).toBeUndefined();
    expect(c.outerStyle.backgroundColor).toBe(tokens.ctaGradient[1]);
    // gradient/highlight are clipped by the inner face.
    expect(c.faceStyle.overflow).toBe('hidden');
    expect(c.labelColor).toBe(tokens.ctaText);
    expect(c.iconColor).toBe(tokens.ctaText);
    expect(c.faceStyle.minHeight).toBe(50);
    expect(getButtonStyleContract('primary', mode, { compact: true }).faceStyle.minHeight).toBe(40);
  }
});

test('secondary button is a glass face with warm border and glass top highlight edge', () => {
  for (const mode of MODES) {
    const tokens = THEME_TOKENS[mode];
    const c = getButtonStyleContract('secondary', mode);
    expect(c.gradient).toBeNull();
    expect(c.faceStyle.backgroundColor).toBe(
      mode === 'light' ? 'rgba(255,252,248,0.92)' : tokens.surfaceL1Bg,
    );
    expect(c.faceStyle.borderColor).toBe(tokens.l1Border);
    expect(c.faceStyle.borderTopColor).toBe(
      mode === 'light' ? tokens.l1Border : tokens.cardRimHighlight,
    );
    expect(c.faceStyle.borderWidth).toBe(1);
    expect(c.labelColor).toBe(tokens.textPrimary);
    expect(c.iconColor).toBe(tokens.textAccent);
  }
});

test('danger button and error text go through danger tokens, distinct per mode', () => {
  expect(THEME_TOKENS.dark.danger).toBe('#F28B82');
  expect(THEME_TOKENS.light.danger).not.toBe(THEME_TOKENS.dark.danger);
  for (const mode of MODES) {
    const tokens = THEME_TOKENS[mode];
    const c = getButtonStyleContract('danger', mode);
    expect(c.labelColor).toBe(tokens.danger);
    expect(c.iconColor).toBe(tokens.danger);
    expect(c.faceStyle.borderColor).toBe(tokens.dangerBorder);
    expect(c.faceStyle.backgroundColor).toBe(tokens.dangerBg);
    expect(c.faceStyle.borderTopColor).toBe(tokens.dangerBorder);
  }
});

test('pressed and disabled states are unified across variants', () => {
  for (const variant of ['primary', 'secondary', 'danger'] as const) {
    const pressed = getButtonStyleContract(variant, 'dark', { pressed: true });
    expect(pressed.outerStyle.opacity).toBeLessThan(1);
    expect(pressed.outerStyle.transform).toEqual([{ scale: 0.98 }]);
    const disabled = getButtonStyleContract(variant, 'dark', { disabled: true });
    expect(disabled.outerStyle.opacity).toBe(0.42);
    // disabled wins over pressed: no press feedback while disabled.
    const both = getButtonStyleContract(variant, 'dark', { pressed: true, disabled: true });
    expect(both.outerStyle.opacity).toBe(0.42);
    expect(both.outerStyle.transform).toBeUndefined();
    // primary loses its highlight when disabled (old CtaTopHighlight rule).
    if (variant === 'primary') expect(disabled.highlightGradient).toBeNull();
  }
});
