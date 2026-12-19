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
  {
    relativePath: 'doll/heart-feathered.png',
    width: 256,
    height: 256,
    kind: 'alpha-mask',
  },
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
