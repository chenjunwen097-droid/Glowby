import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';
import { describe, expect, test } from '@jest/globals';

function decodePngAlpha(filePath: string): { width: number; height: number; alpha: Uint8Array } {
  const buf = readFileSync(filePath);
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  let pos = 8;
  const chunks: Buffer[] = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.toString('ascii', pos + 4, pos + 8);
    if (type === 'IDAT') chunks.push(buf.subarray(pos + 8, pos + 8 + len));
    pos += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(chunks));
  const stride = 1 + width * 4;
  const alpha = new Uint8Array(width * height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      alpha[y * width + x] = raw[y * stride + 1 + x * 4 + 3];
    }
  }
  return { width, height, alpha };
}

describe('Doll light heart SDF mask & draggable brightness slider', () => {
  test('heart-feathered.png is horizontally symmetric with a distinct top cleft', () => {
    const { width, height, alpha } = decodePngAlpha(
      join(__dirname, '..', 'assets/doll/heart-feathered.png'),
    );
    expect(width).toBe(256);
    expect(height).toBe(256);

    // Check left/right mirror symmetry across the vertical center axis.
    for (const y of [64, 96, 128, 168, 200]) {
      for (const offset of [16, 48, 80]) {
        const left = alpha[y * width + (width / 2 - 1 - offset)];
        const right = alpha[y * width + (width / 2 + offset)];
        expect(Math.abs(left - right)).toBeLessThanOrEqual(2);
      }
    }

    // Distinct top cleft: upper-center (y=52, x=128) must be much more transparent than the lobes (y=52, x=80/176).
    const centerTop = alpha[52 * width + 128];
    const leftLobe = alpha[52 * width + 80];
    const rightLobe = alpha[52 * width + 176];
    expect(leftLobe).toBeGreaterThan(200);
    expect(rightLobe).toBeGreaterThan(200);
    expect(centerTop).toBeLessThan(leftLobe - 80);
  });

  test('doll/light.tsx uses a continuous draggable slider with no +/- stepper buttons', () => {
    const src = readFileSync(join(__dirname, '..', 'app/doll/light.tsx'), 'utf8');
    expect(src).not.toContain('stepBtn');
    expect(src).not.toContain('brightnessPercent - 10');
    expect(src).not.toContain('brightnessPercent + 10');
    expect(src).toContain('Gesture.Pan()');
    expect(src).toContain('accessibilityRole="adjustable"');
  });
});
