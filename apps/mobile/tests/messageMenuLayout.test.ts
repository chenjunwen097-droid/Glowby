import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from '@jest/globals';
import {
  computeMessageMenuPosition,
  MENU_GAP,
  MENU_MARGIN,
} from '../src/components/conversation/messageMenuLayout';

describe('computeMessageMenuPosition (WeChat-style anchored popover)', () => {
  const screen = { width: 390, height: 844 };
  const insets = { top: 44, bottom: 34 };
  const menuSize = { width: 248, height: 210 };

  test('places menu ABOVE the message by default when there is enough top space', () => {
    const pos = computeMessageMenuPosition({
      anchor: { x: 16, y: 420, width: 220, height: 64 },
      menuSize,
      screen,
      insets,
      isOwn: false,
      headerHeight: 56,
    });
    expect(pos.placement).toBe('above');
    expect(pos.top).toBe(420 - menuSize.height - MENU_GAP);
    expect(pos.left).toBe(16);
  });

  test('flips menu BELOW the message when near the top header / status bar', () => {
    const pos = computeMessageMenuPosition({
      anchor: { x: 16, y: 120, width: 220, height: 64 },
      menuSize,
      screen,
      insets,
      isOwn: false,
      headerHeight: 56,
    });
    expect(pos.placement).toBe('below');
    expect(pos.top).toBe(120 + 64 + MENU_GAP);
  });

  test('right-aligns own messages and clamps within horizontal screen margins', () => {
    const pos = computeMessageMenuPosition({
      anchor: { x: 180, y: 420, width: 196, height: 52 },
      menuSize,
      screen,
      insets,
      isOwn: true,
      headerHeight: 56,
    });
    expect(pos.left).toBe(180 + 196 - menuSize.width);
    expect(pos.left).toBeGreaterThanOrEqual(MENU_MARGIN);
    expect(pos.left + menuSize.width).toBeLessThanOrEqual(screen.width - MENU_MARGIN);

    const overflowLeft = computeMessageMenuPosition({
      anchor: { x: 4, y: 420, width: 80, height: 44 },
      menuSize,
      screen,
      insets,
      isOwn: true,
      headerHeight: 56,
    });
    expect(overflowLeft.left).toBe(MENU_MARGIN);
  });

  test('clamps vertically inside safe bounds for very tall bubbles on compact phones', () => {
    const compactScreen = { width: 360, height: 640 };
    const pos = computeMessageMenuPosition({
      anchor: { x: 16, y: 110, width: 280, height: 480 },
      menuSize: { width: 248, height: 220 },
      screen: compactScreen,
      insets: { top: 24, bottom: 16 },
      isOwn: false,
      headerHeight: 56,
    });
    expect(pos.top).toBeGreaterThanOrEqual(24 + 56 + 8);
    expect(pos.top + 220).toBeLessThanOrEqual(640 - 16 - MENU_MARGIN);
  });

  test('composer emoji picker provides >= 80 emojis inside a scrollable container', () => {
    const src = readFileSync(
      join(__dirname, '..', 'src/components/composer/ComposerBase.tsx'),
      'utf8',
    );
    const match = src.match(/const EMOJI_CHOICES = \[([\s\S]*?)\];/);
    expect(match).not.toBeNull();
    const emojis = (match?.[1] ?? '').match(/'[^']+'/g) ?? [];
    expect(emojis.length).toBeGreaterThanOrEqual(80);
    expect(src).toContain('<ScrollView');
  });
});
