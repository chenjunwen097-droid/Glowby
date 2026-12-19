import { expect, test } from '@jest/globals';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

/**
 * AUDIT-18 (#78) migration guards: the shared button system only stays
 * unified if hardcoded danger colours and glyph-Text icons cannot creep
 * back in. Residual Pressables (cards, rows, chips, switches, HUD pills,
 * composer) are intentionally not counted here.
 */
function tsxFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return tsxFiles(path);
    return path.endsWith('.tsx') ? [path] : [];
  });
}

const ROOT = join(__dirname, '..');
const FILES = [...tsxFiles(join(ROOT, 'app')), ...tsxFiles(join(ROOT, 'src'))];

test('no hardcoded danger hex outside theme tokens', () => {
  const offenders = FILES.filter((path) =>
    readFileSync(path, 'utf8').includes('#F28B82'),
  ).map((path) => path.slice(ROOT.length + 1));
  expect(offenders).toEqual([]);
});

test('no glyph characters impersonating button icons', () => {
  // doll/light.tsx heart/sparkle glyphs belong to the AUDIT-17 heart lane.
  const excluded = ['app/doll/light.tsx'];
  const glyphs = ['↑', '✎', '✕', '‹', '›', '☑', '☐'];
  const offenders: string[] = [];
  for (const path of FILES) {
    const rel = path.slice(ROOT.length + 1);
    if (excluded.includes(rel)) continue;
    readFileSync(path, 'utf8')
      .split('\n')
      .forEach((line, i) => {
        const trimmed = line.trimStart();
        if (trimmed.startsWith('*') || trimmed.startsWith('//')) return;
        if (glyphs.some((g) => line.includes(g))) offenders.push(`${rel}:${i + 1}`);
      });
  }
  expect(offenders).toEqual([]);
});

test('primary CTA gradient is only hand-written inside the shared button', () => {
  const offenders = FILES.filter((path) =>
    readFileSync(path, 'utf8').includes('colors={tokens.ctaGradient}'),
  ).map((path) => path.slice(ROOT.length + 1));
  expect(offenders).toEqual([]);
});
