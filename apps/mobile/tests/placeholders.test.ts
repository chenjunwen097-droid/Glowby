import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { expect, test } from '@jest/globals';
import { EMOTION_KEYS, PLACEHOLDER_MANIFEST } from '../src/assets/placeholderSpec';

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const ASSETS_DIR = path.resolve(__dirname, '../assets');

function parsePng(buffer: Buffer) {
  expect(buffer.subarray(0, 8)).toEqual(PNG_SIGNATURE);

  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  const idatChunks: Buffer[] = [];

  while (offset < buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.toString('ascii', offset + 4, offset + 8);
    const data = buffer.subarray(offset + 8, offset + 8 + length);

    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data.readUInt8(8);
      colorType = data.readUInt8(9);
    } else if (type === 'IDAT') {
      idatChunks.push(data);
    } else if (type === 'IEND') {
      break;
    }

    offset += 12 + length;
  }

  const raw = zlib.inflateSync(Buffer.concat(idatChunks));
  return { width, height, bitDepth, colorType, raw };
}

test('PLACEHOLDER_MANIFEST covers all 12 emotion icons and 2 alpha masks (heart-feathered 已为真实资产，AUDIT-17 #77)', () => {
  expect(EMOTION_KEYS).toHaveLength(12);
  expect(PLACEHOLDER_MANIFEST).toHaveLength(14);
});

test('all placeholder PNGs exist, match RGBA dimensions, and obey alpha-mask white-RGB rule', () => {
  for (const spec of PLACEHOLDER_MANIFEST) {
    const fullPath = path.join(ASSETS_DIR, spec.relativePath);
    expect(fs.existsSync(fullPath)).toBe(true);

    const buf = fs.readFileSync(fullPath);
    if (spec.maxBytes !== undefined) {
      expect(buf.byteLength).toBeLessThanOrEqual(spec.maxBytes);
    }

    const parsed = parsePng(buf);
    expect(parsed.width).toBe(spec.width);
    expect(parsed.height).toBe(spec.height);
    expect(parsed.bitDepth).toBe(8);
    expect(parsed.colorType).toBe(6);

    if (spec.kind === 'alpha-mask') {
      const stride = 1 + spec.width * 4;
      expect(parsed.raw.length).toBe(spec.height * stride);
      let hasTransparent = false;
      let hasVisible = false;
      let badFilterRows = 0;
      let nonWhitePixels = 0;

      for (let y = 0; y < spec.height; y += 1) {
        const rowOffset = y * stride;
        if (parsed.raw[rowOffset] !== 0) {
          badFilterRows += 1;
        }
        for (let x = 0; x < spec.width; x += 1) {
          const px = rowOffset + 1 + x * 4;
          if (parsed.raw[px] !== 255 || parsed.raw[px + 1] !== 255 || parsed.raw[px + 2] !== 255) {
            nonWhitePixels += 1;
          }
          const a = parsed.raw[px + 3];
          if (a === 0) hasTransparent = true;
          if (a > 0) hasVisible = true;
        }
      }

      expect(badFilterRows).toBe(0);
      expect(nonWhitePixels).toBe(0);
      expect(hasTransparent).toBe(true);
      expect(hasVisible).toBe(true);
    }
  }
});
