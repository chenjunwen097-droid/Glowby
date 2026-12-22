import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from '@jest/globals';
import { EMOTION_KEYS } from '../src/assets/placeholderSpec';

const ROOT = join(__dirname, '..');
const read = (p: string) => readFileSync(join(ROOT, p), 'utf8');

describe('status card polish (device feedback)', () => {
  test('emotion assets are smoothed 320px renders', () => {
    for (const key of EMOTION_KEYS) {
      const buf = readFileSync(join(ROOT, 'assets', `emotions/${key}.png`));
      expect(buf.readUInt32BE(16)).toBe(320);
      expect(buf.readUInt32BE(20)).toBe(320);
    }
  });
  test('home status section drops connected line, thumbs bigger, fixed card height', () => {
    const src = read('app/(tabs)/index.tsx');
    expect(src).not.toContain('已连接 · 48 小时后下线');
    expect(src).toContain('pairThumb: { width: 56, height: 56');
    expect(src).toContain('singleThumb: { width: 64, height: 64');
    expect(src).toMatch(/pairStatusCard: \{[^}]*height: 132/);
    expect(src).toMatch(/singleStatusCard: \{[^}]*height: 132/);
  });
  test('danger button background is opaque in both modes', () => {
    const src = read('src/theme/tokens.ts');
    const bgs = [...src.matchAll(/dangerBg: '([^']+)'/g)].map((m) => m[1]);
    expect(bgs).toHaveLength(2);
    for (const bg of bgs) expect(bg).toMatch(/^#[0-9A-Fa-f]{6}$/);
  });
  test('editor asks to keep unsent draft on exit', () => {
    const src = read('app/emotion/card.tsx');
    expect(src).toContain('保留当前内容');
    expect(src).toContain('不保留');
    expect(src).toContain('handleExit');
  });
});
