export const EMOTION_KEYS = [
  'joy',
  'excited',
  'missing',
  'calm',
  'expecting',
  'cozy',
  'tired',
  'sad',
  'heartbroken',
  'anxious',
  'angry',
  'confused',
] as const;

export type EmotionKey = (typeof EMOTION_KEYS)[number];

export interface PlaceholderAssetSpec {
  relativePath: string;
  width: number;
  height: number;
  kind: 'emotion' | 'alpha-mask';
  maxBytes?: number;
}

export const PLACEHOLDER_MANIFEST: readonly PlaceholderAssetSpec[] = [
  // AUDIT-15 (#75): 160px faced emotion assets ported from the old version
  // (767a360), replacing the 128px placeholder orbs.
  ...EMOTION_KEYS.map((key) => ({
    relativePath: `emotions/${key}.png`,
    width: 160,
    height: 160,
    kind: 'emotion' as const,
    maxBytes: 30 * 1024,
  })),
  // doll/heart-feathered.png 已是旧版真实资产（AUDIT-17 #77 移植，
  // 768×768 带 PNG 行过滤），不再是占位图，不进本清单。
  {
    relativePath: 'doll/glow-dot.png',
    width: 256,
    height: 256,
    kind: 'alpha-mask',
  },
  {
    relativePath: 'home/amber-glow-soft.png',
    width: 256,
    height: 256,
    kind: 'alpha-mask',
  },
];
