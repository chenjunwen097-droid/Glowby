/// <reference types="node" />
/**
 * AUDIT-06 (#65)：App 图标换回原版全套 + 开机动画三段式恢复。
 * 规格：旧版 767a360 为准（评审报告 ⑧节）。
 * - 图标全套资产在 assets/images/ 下，app.json 逐项引用，底色暖深棕系
 * - 原生 splash：expo-splash-screen 插件，底色 #160F09、splash-icon 120 宽、透明底
 * - JS 遮罩同图同位置接管：光晕 850ms、整组上移+字标 600ms、
 *   最短 1100ms 且等 appReady、退出 280ms；深浅统一深底
 * - AppProviders 不再固定 250ms 关遮罩；preventAutoHide + 首帧后 hide
 */
import { describe, expect, test } from '@jest/globals';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';

import appConfig from '../app.json';

const SPLASH_BACKGROUND = '#160F09';
const ADAPTIVE_BACKGROUND = '#161412';
const IMAGES = './assets/images';

type ExpoConfig = {
  icon?: string;
  android?: {
    adaptiveIcon?: {
      backgroundColor?: string;
      foregroundImage?: string;
      backgroundImage?: string;
      monochromeImage?: string;
    };
  };
  web?: { favicon?: string };
  plugins?: unknown[];
};

const expo = (appConfig as { expo: ExpoConfig }).expo;

function readMobileFile(relativePath: string): string {
  const fullPath = join(process.cwd(), relativePath);
  if (!existsSync(fullPath)) {
    throw new Error(`文件不存在（请在 apps/mobile 下跑 jest）：${fullPath}`);
  }
  return readFileSync(fullPath, 'utf8');
}

/** 解码 8-bit 非交织 RGB/RGBA PNG，返回四角 Alpha（RGB 视为 255）。 */
function readCornerAlphas(relativePath: string): number[] {
  const fullPath = join(process.cwd(), relativePath);
  if (!existsSync(fullPath)) {
    throw new Error(`资产不存在：${fullPath}`);
  }
  const buffer = readFileSync(fullPath);
  if (buffer.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') {
    throw new Error(`不是 PNG 文件：${relativePath}`);
  }
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = -1;
  let interlace = 0;
  const idatChunks: Buffer[] = [];
  let offset = 8;
  while (offset < buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.subarray(offset + 4, offset + 8).toString('ascii');
    const data = buffer.subarray(offset + 8, offset + 8 + length);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
      interlace = data[12];
    } else if (type === 'IDAT') {
      idatChunks.push(Buffer.from(data));
    } else if (type === 'IEND') {
      break;
    }
    offset += 12 + length;
  }
  if (bitDepth !== 8 || interlace !== 0 || (colorType !== 2 && colorType !== 6)) {
    throw new Error(
      `不支持的 PNG 格式（bitDepth=${bitDepth}, colorType=${colorType}, interlace=${interlace}）：${relativePath}`,
    );
  }
  const channels = colorType === 6 ? 4 : 3;
  const stride = width * channels;
  const raw = inflateSync(Buffer.concat(idatChunks));
  const pixels = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y += 1) {
    const filter = raw[y * (stride + 1)];
    const rowStart = y * (stride + 1) + 1;
    for (let x = 0; x < stride; x += 1) {
      const left = x >= channels ? pixels[y * stride + x - channels] : 0;
      const up = y > 0 ? pixels[(y - 1) * stride + x] : 0;
      const upLeft = y > 0 && x >= channels ? pixels[(y - 1) * stride + x - channels] : 0;
      let predictor = 0;
      if (filter === 1) predictor = left;
      else if (filter === 2) predictor = up;
      else if (filter === 3) predictor = Math.floor((left + up) / 2);
      else if (filter === 4) {
        const p = left + up - upLeft;
        const pa = Math.abs(p - left);
        const pb = Math.abs(p - up);
        const pc = Math.abs(p - upLeft);
        predictor = pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft;
      } else if (filter !== 0) {
        throw new Error(`不支持的 PNG 行过滤器 ${filter}：${relativePath}`);
      }
      pixels[y * stride + x] = (raw[rowStart + x] + predictor) & 0xff;
    }
  }
  const alphaAt = (x: number, y: number): number =>
    channels === 4 ? pixels[y * stride + x * channels + 3] : 255;
  return [
    alphaAt(0, 0),
    alphaAt(width - 1, 0),
    alphaAt(0, height - 1),
    alphaAt(width - 1, height - 1),
  ];
}

function getSplashPluginProps(): {
  backgroundColor?: string;
  image?: string;
  imageWidth?: number;
} {
  const entry = (expo.plugins ?? []).find(
    (plugin): plugin is [string, Record<string, unknown>] =>
      Array.isArray(plugin) && plugin[0] === 'expo-splash-screen',
  );
  if (!entry) {
    throw new Error('app.json 缺少 expo-splash-screen 插件配置');
  }
  return entry[1] as { backgroundColor?: string; image?: string; imageWidth?: number };
}

describe('AUDIT-06 图标全套（旧版资产原样搬回）', () => {
  test('app.json 逐项引用 icon / adaptive 三层 / favicon，文件齐全', () => {
    expect(expo.icon).toBe(`${IMAGES}/icon.png`);
    expect(expo.android?.adaptiveIcon).toEqual({
      backgroundColor: ADAPTIVE_BACKGROUND,
      foregroundImage: `${IMAGES}/android-icon-foreground.png`,
      backgroundImage: `${IMAGES}/android-icon-background.png`,
      monochromeImage: `${IMAGES}/android-icon-monochrome.png`,
    });
    expect(expo.web?.favicon).toBe(`${IMAGES}/favicon.png`);
    for (const asset of [
      'icon.png',
      'android-icon-foreground.png',
      'android-icon-background.png',
      'android-icon-monochrome.png',
      'favicon.png',
      'splash-icon.png',
      'splash-warm-glow.png',
    ]) {
      expect(existsSync(join(process.cwd(), 'assets/images', asset))).toBe(true);
    }
  });
});

describe('AUDIT-06 原生 splash 配置', () => {
  test('expo-splash-screen 底色 #160F09、图宽 120、透明底 splash-icon', () => {
    const props = getSplashPluginProps();
    expect(props.backgroundColor).toBe(SPLASH_BACKGROUND);
    expect(props.image).toBe(`${IMAGES}/splash-icon.png`);
    expect(props.imageWidth).toBe(120);
    expect(readCornerAlphas(props.image as string)).toEqual([0, 0, 0, 0]);
  });

  test('withDarkSplash 插件恢复（统一深底，含深色模式）', () => {
    expect(expo.plugins).toContain('./plugins/withDarkSplash');
    expect(existsSync(join(process.cwd(), 'plugins/withDarkSplash.js'))).toBe(true);
  });

  test('expo-splash-screen 已声明为依赖（SDK 58 线）', () => {
    const pkg = JSON.parse(readMobileFile('package.json')) as {
      dependencies?: Record<string, string>;
    };
    expect(pkg.dependencies?.['expo-splash-screen']).toMatch(/^~58\./);
  });
});

describe('AUDIT-06 JS 遮罩三段式', () => {
  const source = () => readMobileFile('src/components/LaunchSplashOverlay.tsx');

  test('同图接管：引用 splash-icon（与原生同一张）+ 暖光光晕资产', () => {
    expect(source()).toContain("assets/images/splash-icon.png");
    expect(source()).toContain("assets/images/splash-warm-glow.png");
    expect(source()).not.toContain('brand-cutout');
  });

  test('时序常量：光晕 850 / 上移+字标 600 / 最短 1100 / 退出 280 / Logo 120', () => {
    const src = source();
    expect(src).toContain('MIN_LAUNCH_SPLASH_MS = 1100');
    expect(src).toContain('EXIT_DURATION_MS = 280');
    expect(src).toContain('GLOW_DURATION_MS = 850');
    expect(src).toContain('HANDOFF_DURATION_MS = 600');
    expect(src).toContain('SPLASH_LOGO_SIZE = 120');
  });

  test('字标 TimeMate 绝对定位不占位（Logo 起始与原生同为正中心）', () => {
    const src = source();
    expect(src).toContain('TimeMate');
    const wordmarkBlock = src.match(/wordmarkWrap:\s*\{[^}]*\}/)?.[0] ?? '';
    expect(wordmarkBlock).toContain("position: 'absolute'");
  });

  test('统一深底 #160F09，不随主题渐变（深浅同口径）', () => {
    const src = source();
    expect(src).toContain("SPLASH_BACKGROUND = '#160F09'");
    expect(src).not.toContain('bgGradient');
    expect(src).not.toContain('useThemeTokens');
  });

  test('生产组件无测试钩子（S3）：无 forceVisibleForTests / JEST_WORKER_ID 判断', () => {
    const src = source();
    expect(src).not.toContain('forceVisibleForTests');
    expect(src).not.toContain('JEST_WORKER_ID');
  });

  test('退出门控：appReady 且最短时长已过才退出', () => {
    const src = source();
    expect(src).toContain('appReady');
    expect(src).toContain('minDurationElapsed');
  });
});

describe('AUDIT-06 AppProviders 衔接', () => {
  test('不再固定 250ms 关遮罩；preventAutoHide + 首帧后 hide', () => {
    const src = readMobileFile('src/providers/AppProviders.tsx');
    expect(src).not.toContain('250');
    expect(src).toContain('preventAutoHideAsync');
    expect(src).toContain('hideAsync');
    expect(src).toContain('onFirstPaint');
  });
});
