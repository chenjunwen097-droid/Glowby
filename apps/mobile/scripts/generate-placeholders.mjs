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

function cubicBezier(p0, p1, p2, p3, t) {
  const u = 1 - t;
  const tt = t * t;
  const uu = u * u;
  return [
    uu * u * p0[0] + 3 * uu * t * p1[0] + 3 * u * tt * p2[0] + tt * t * p3[0],
    uu * u * p0[1] + 3 * uu * t * p1[1] + 3 * u * tt * p2[1] + tt * t * p3[1],
  ];
}

function gaussianBlurField(src, w, h, sigma) {
  const radius = Math.max(1, Math.ceil(sigma * 2.8));
  const kernel = new Float32Array(radius * 2 + 1);
  let sum = 0;
  for (let i = -radius; i <= radius; i += 1) {
    const v = Math.exp(-((i * i) / (2 * sigma * sigma)));
    kernel[i + radius] = v;
    sum += v;
  }
  for (let i = 0; i < kernel.length; i += 1) kernel[i] /= sum;

  const tmp = new Float32Array(w * h);
  for (let y = 0; y < h; y += 1) {
    const row = y * w;
    for (let x = 0; x < w; x += 1) {
      let acc = 0;
      for (let k = -radius; k <= radius; k += 1) {
        const sx = Math.max(0, Math.min(w - 1, x + k));
        acc += src[row + sx] * kernel[k + radius];
      }
      tmp[row + x] = acc;
    }
  }
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      let acc = 0;
      for (let k = -radius; k <= radius; k += 1) {
        const sy = Math.max(0, Math.min(h - 1, y + k));
        acc += tmp[sy * w + x] * kernel[k + radius];
      }
      out[y * w + x] = acc;
    }
  }
  return out;
}

function alphaOver(dst, src) {
  const sa = src[3] / 255;
  const da = dst[3] / 255;
  const outA = sa + da * (1 - sa);
  if (outA <= 0) return [0, 0, 0, 0];
  return [
    (src[0] * sa + dst[0] * da * (1 - sa)) / outA,
    (src[1] * sa + dst[1] * da * (1 - sa)) / outA,
    (src[2] * sa + dst[2] * da * (1 - sa)) / outA,
    outA * 255,
  ];
}

// Plump symmetric curved heart contour (right half mirrored across x = 0 for exact symmetry).
const HEART_POLY = (() => {
  const rightHalf = [];
  const seg1 = [
    [0.0, 0.31], // top cleft
    [0.08, 0.61], // smooth rise out of cleft
    [0.57, 0.72], // full rounded lobe crest
    [0.64, 0.22], // broad plush outer cheek
  ];
  const seg2 = [
    [0.64, 0.22], // outer cheek
    [0.67, -0.09], // gently convex flank
    [0.33, -0.40], // sweeping curved taper
    [0.0, -0.62], // crisp-soft bottom tip
  ];
  const steps = 160;
  for (let i = 0; i <= steps; i += 1) {
    rightHalf.push(cubicBezier(seg1[0], seg1[1], seg1[2], seg1[3], i / steps));
  }
  for (let i = 1; i <= steps; i += 1) {
    rightHalf.push(cubicBezier(seg2[0], seg2[1], seg2[2], seg2[3], i / steps));
  }
  const poly = [...rightHalf];
  for (let i = rightHalf.length - 2; i >= 1; i -= 1) {
    poly.push([-rightHalf[i][0], rightHalf[i][1]]);
  }
  return poly;
})();

function sdCurvedHeart(px, py) {
  let d = Infinity;
  let s = 1.0;
  const n = HEART_POLY.length;
  for (let i = 0, j = n - 1; i < n; j = i, i += 1) {
    const ax = HEART_POLY[i][0];
    const ay = HEART_POLY[i][1];
    const bx = HEART_POLY[j][0];
    const by = HEART_POLY[j][1];
    const ex = bx - ax;
    const ey = by - ay;
    const wx = px - ax;
    const wy = py - ay;
    const denom = ex * ex + ey * ey;
    const t = denom > 0 ? clamp01((wx * ex + wy * ey) / denom) : 0;
    const cx = wx - ex * t;
    const cy = wy - ey * t;
    const distSq = cx * cx + cy * cy;
    if (distSq < d) d = distSq;

    const c1 = py >= ay;
    const c2 = py < by;
    const c3 = ex * wy > ey * wx;
    if ((c1 && c2 && c3) || (!c1 && !c2 && !c3)) {
      s = -s;
    }
  }
  return s * Math.sqrt(d);
}

// 1. Layered 3D curved heart assets (body mask + wide halo mask + color-neutral cushion shading)
{
  const size = 256;
  const scale = 1.98;
  const yOffset = -0.04;
  const coreField = new Float32Array(size * size);
  const edgeField = new Float32Array(size * size);
  const pxArr = new Float32Array(size * size);
  const pyArr = new Float32Array(size * size);
  const offsets = [-0.25, 0.25];

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const idx = y * size + x;
      let coreSum = 0;
      for (const oy of offsets) {
        for (const ox of offsets) {
          const px = ((x + 0.5 + ox) / size - 0.5) * scale;
          const py = (0.5 - (y + 0.5 + oy) / size) * scale + yOffset;
          const d = sdCurvedHeart(px, py);
          coreSum += 1 - smoothstep(-0.012, 0.014, d);
        }
      }
      const cpx = ((x + 0.5) / size - 0.5) * scale;
      const cpy = (0.5 - (y + 0.5) / size) * scale + yOffset;
      const dCenter = sdCurvedHeart(cpx, cpy);
      pxArr[idx] = cpx;
      pyArr[idx] = cpy;
      coreField[idx] = coreSum * 0.25;
      edgeField[idx] = Math.exp(-(((dCenter + 0.006) / 0.018) ** 2));
    }
  }

  const haloTight = gaussianBlurField(coreField, size, size, 12);
  const haloWide = gaussianBlurField(coreField, size, size, 28);
  const pillowField = gaussianBlurField(coreField, size, size, 20);
  const softRimBlur = gaussianBlurField(edgeField, size, size, 2.8);

  const canvasFadeAt = (x, y) => {
    const rNorm = Math.hypot(((x + 0.5) / size) * 2 - 1, ((y + 0.5) / size) * 2 - 1);
    return 1 - smoothstep(0.76, 0.99, rNorm);
  };

  // 1a. Curved heart body alpha mask (RGB strictly 255,255,255)
  writeAsset(
    'doll/heart-feathered.png',
    encodeRgbaPng(size, size, (x, y) => {
      const idx = y * size + x;
      const alpha = clamp01(Math.max(coreField[idx], haloTight[idx] * 0.28 * canvasFadeAt(x, y)));
      return [255, 255, 255, Math.round(alpha * 255)];
    }),
  );

  // 1b. Wide soft outer bloom mask hugging the curved heart silhouette (RGB strictly 255,255,255)
  writeAsset(
    'doll/heart-halo.png',
    encodeRgbaPng(size, size, (x, y) => {
      const idx = y * size + x;
      const bloom = (haloTight[idx] * 0.58 + haloWide[idx] * 0.78) * canvasFadeAt(x, y) * 0.88;
      return [255, 255, 255, Math.round(clamp01(bloom) * 255)];
    }),
  );

  // 1c. Color-neutral 3D cushion shading overlay (works cleanly over all 8 doll-light colors)
  writeAsset(
    'doll/heart-shading.png',
    encodeRgbaPng(size, size, (x, y) => {
      const idx = y * size + x;
      const core = coreField[idx];
      const px = pxArr[idx];
      const py = pyArr[idx];
      const pillow = smoothstep(0.36, 0.99, pillowField[idx]);
      const domeRadial = Math.exp(-(((px * 1.15) ** 2 + ((py - 0.1) * 1.12) ** 2) / 0.26));
      const domeHighlight = clamp01(pillow ** 1.45 * (0.28 + 0.72 * domeRadial) * 0.62);

      const innerEdge = clamp01((1 - smoothstep(0.38, 0.86, pillowField[idx])) * core);
      const bevelAlpha = clamp01(innerEdge * (0.2 + 0.12 * clamp01(0.35 - py * 0.75)));
      const rimGlow = clamp01(softRimBlur[idx] * 0.18 * core);

      let col = [48, 22, 10, bevelAlpha * 255];
      col = alphaOver(col, [255, 252, 248, (domeHighlight + rimGlow) * core * 255]);
      const lobeL = Math.exp(-((px + 0.25) ** 2 / 0.08 + (py - 0.24) ** 2 / 0.07));
      const lobeR = Math.exp(-((px - 0.25) ** 2 / 0.08 + (py - 0.24) ** 2 / 0.07));
      const lobeSheen = clamp01((lobeL + lobeR) * 0.16 * pillow * core);
      col = alphaOver(col, [255, 253, 250, lobeSheen * 255]);
      return col.map((v) => Math.max(0, Math.min(255, Math.round(v))));
    }),
  );
}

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
