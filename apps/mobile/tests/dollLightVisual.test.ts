import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';
import { describe, expect, test } from '@jest/globals';

function decodePngRgba(filePath: string): {
  width: number;
  height: number;
  data: Uint8Array;
  alpha: Uint8Array;
} {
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
  const data = new Uint8Array(width * height * 4);
  const alpha = new Uint8Array(width * height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const srcIdx = y * stride + 1 + x * 4;
      const dstIdx = (y * width + x) * 4;
      data[dstIdx] = raw[srcIdx];
      data[dstIdx + 1] = raw[srcIdx + 1];
      data[dstIdx + 2] = raw[srcIdx + 2];
      data[dstIdx + 3] = raw[srcIdx + 3];
      alpha[y * width + x] = raw[srcIdx + 3];
    }
  }
  return { width, height, data, alpha };
}

describe('Doll light layered breathing heart, framed card & draggable brightness slider', () => {
  test.each(['heart-feathered.png', 'heart-halo.png', 'heart-shading.png'])(
    '%s is a 256x256 horizontally symmetric RGBA asset',
    (fileName) => {
      const { width, height, alpha } = decodePngRgba(
        join(__dirname, '..', 'assets/doll', fileName),
      );
      expect(width).toBe(256);
      expect(height).toBe(256);

      for (const y of [64, 96, 128, 168, 200]) {
        for (const offset of [16, 48, 80]) {
          const left = alpha[y * width + (width / 2 - 1 - offset)];
          const right = alpha[y * width + (width / 2 + offset)];
          expect(Math.abs(left - right)).toBeLessThanOrEqual(2);
        }
      }
    },
  );

  test('heart-feathered.png is a pure-white alpha mask with a distinct top cleft and plump lobes', () => {
    const { width, data, alpha } = decodePngRgba(
      join(__dirname, '..', 'assets/doll/heart-feathered.png'),
    );

    // Every pixel RGB stays pure white (255,255,255) for tintColor support.
    for (let i = 0; i < data.length; i += 4) {
      expect(data[i]).toBe(255);
      expect(data[i + 1]).toBe(255);
      expect(data[i + 2]).toBe(255);
    }

    // Check top cleft dip vs curved upper lobes.
    const centerTop = alpha[72 * width + 128];
    const leftLobe = alpha[72 * width + 92];
    const rightLobe = alpha[72 * width + 164];
    expect(leftLobe).toBeGreaterThan(220);
    expect(rightLobe).toBeGreaterThan(220);
    expect(centerTop).toBeLessThan(leftLobe - 60);
  });

  test('doll/light.tsx frames the layered breathing heart and warm-tap pill inside GlassSurface', () => {
    const src = readFileSync(join(__dirname, '..', 'app/doll/light.tsx'), 'utf8');
    expect(src).toContain('heart-halo.png');
    expect(src).toContain('heart-feathered.png');
    expect(src).toContain('heart-shading.png');
    expect(src).toContain('Animated.loop');
    expect(src).toContain('heroCard');
    expect(src).toContain('轻拍传暖');
    expect(src).not.toContain('stepBtn');
    expect(src).not.toContain('brightnessPercent - 10');
    expect(src).not.toContain('brightnessPercent + 10');
    expect(src).toContain('Gesture.Pan()');
    expect(src).toContain('accessibilityRole="adjustable"');
  });
});
