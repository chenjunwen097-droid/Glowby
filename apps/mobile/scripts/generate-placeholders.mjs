import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ASSETS_DIR = path.resolve(__dirname, '../assets');

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i += 1) {
    crc = CRC_TABLE[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodeRgbaPng(width, height, pixelFn) {
  const stride = 1 + width * 4;
  const raw = Buffer.alloc(height * stride);

  for (let y = 0; y < height; y += 1) {
    const rowOffset = y * stride;
    raw[rowOffset] = 0; // Filter type 0 (None)
    for (let x = 0; x < width; x += 1) {
      const [r, g, b, a] = pixelFn(x, y, width, height);
      const px = rowOffset + 1 + x * 4;
      raw[px] = r;
      raw[px + 1] = g;
      raw[px + 2] = b;
      raw[px + 3] = a;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr.writeUInt8(8, 8); // bit depth
  ihdr.writeUInt8(6, 9); // RGBA
  ihdr.writeUInt8(0, 10);
  ihdr.writeUInt8(0, 11);
  ihdr.writeUInt8(0, 12);

  const compressed = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    PNG_SIGNATURE,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', compressed),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

function clamp01(value) {
  return Math.max(0, Math.min(1, value));
}

function smoothstep(edge0, edge1, x) {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

const EMOTION_COLORS = {
  joy: [255, 200, 112],
  excited: [255, 168, 96],
  missing: [255, 154, 176],
  calm: [124, 159, 214],
  expecting: [243, 211, 156],
  cozy: [223, 164, 92],
  tired: [158, 146, 138],
  sad: [118, 144, 178],
  heartbroken: [184, 104, 118],
  anxious: [214, 162, 118],
  angry: [216, 108, 92],
  confused: [176, 156, 198],
};

function writeAsset(relativePath, pngBuffer) {
  const outPath = path.join(ASSETS_DIR, relativePath);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, pngBuffer);
}

for (const [key, [cr, cg, cb]] of Object.entries(EMOTION_COLORS)) {
  const png = encodeRgbaPng(128, 128, (x, y, w, h) => {
    const nx = (x + 0.5) / w * 2 - 1;
    const ny = (y + 0.5) / h * 2 - 1;
    const dist = Math.hypot(nx, ny);
    const bodyAlpha = 1 - smoothstep(0.68, 0.88, dist);
    const highlight = Math.exp(-Math.hypot(nx + 0.22, ny + 0.24) * 3.2);
    const r = Math.min(255, Math.round(cr + (255 - cr) * highlight * 0.45));
    const g = Math.min(255, Math.round(cg + (255 - cg) * highlight * 0.45));
    const b = Math.min(255, Math.round(cb + (255 - cb) * highlight * 0.45));
    const a = Math.round(clamp01(bodyAlpha) * 255);
    return [r, g, b, a];
  });
  writeAsset(`emotions/${key}.png`, png);
}

// Exact 2D heart SDF (Inigo Quilez), symmetric across x = 0, centered inside [-0.5, 0.5].
function sdHeart(px, py) {
  const x = Math.abs(px);
  let y = py + 0.52;
  if (y + x > 1.0) {
    const dx = x - 0.25;
    const dy = y - 0.75;
    return Math.hypot(dx, dy) - Math.SQRT2 / 4.0;
  }
  const d1x = x;
  const d1y = y - 1.0;
  const m = 0.5 * Math.max(x + y, 0.0);
  const d2x = x - m;
  const d2y = y - m;
  const dist = Math.sqrt(Math.min(d1x * d1x + d1y * d1y, d2x * d2x + d2y * d2y));
  return dist * Math.sign(x - y);
}

// 1. Feathered heart alpha mask (RGB strictly 255,255,255)
writeAsset(
  'doll/heart-feathered.png',
  encodeRgbaPng(256, 256, (x, y, w, h) => {
    const px = ((x + 0.5) / w - 0.5) * 1.56;
    const py = (0.5 - (y + 0.5) / h) * 1.56 + 0.05;
    const d = sdHeart(px, py);
    // Crisp symmetric heart core + delicate feathered outer glow halo.
    const core = 1 - smoothstep(-0.02, 0.045, d);
    const halo = Math.exp(-Math.max(0, d) * 10.5) * 0.44;
    const alpha = clamp01(Math.max(core, halo));
    return [255, 255, 255, Math.round(alpha * 255)];
  }),
);

function writeRadialAlphaMask(relativePath, innerEdge, outerEdge, power) {
  writeAsset(
    relativePath,
    encodeRgbaPng(256, 256, (x, y, w, h) => {
      const nx = ((x + 0.5) / w) * 2 - 1;
      const ny = ((y + 0.5) / h) * 2 - 1;
      const dist = Math.hypot(nx, ny);
      const alpha = clamp01((1 - smoothstep(innerEdge, outerEdge, dist)) ** power);
      return [255, 255, 255, Math.round(alpha * 255)];
    }),
  );
}

// 2. Feathered glow dot alpha mask (RGB strictly 255,255,255)
writeRadialAlphaMask('doll/glow-dot.png', 0.05, 0.96, 1.8);

// 3. Soft amber glow alpha mask (RGB strictly 255,255,255)
writeRadialAlphaMask('home/amber-glow-soft.png', 0.0, 0.98, 2.2);

console.log('Generated 12 emotion icons and 3 alpha-mask PNGs.');
