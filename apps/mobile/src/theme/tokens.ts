export type ThemeMode = 'dark' | 'light';

export type DollLightState =
  | 'home'
  | 'out'
  | 'presleep'
  | 'sleep'
  | 'miss'
  | 'lost'
  | 'idle'
  | 'dnd';

/**
 * 状态光定义色单一事实源（AUDIT-17 #77，旧版 coreColors 口径）：
 * 爱心资产中下部边缘采样色，深浅模式同值。光点核心（core）与
 * 芯层（glow）以此为基准：深色直接用定义色；浅色清晰度增强——
 * 核心 = 定义色向芯层深色混 35%，芯层 = 同色相加深增饱和。
 * 守夜黑芯、失联灰语义保留。
 */
export const DOLL_LIGHT_COLORS: Record<DollLightState, string> = {
  home: '#FFC28A',
  out: '#86E4BE',
  presleep: '#9AC0F1',
  sleep: '#FFC28A',
  miss: '#FFADC1',
  lost: '#BFBFBF',
  idle: '#FFC28A',
  dnd: '#000000',
};

export const DOLL_CORE_COLORS: Record<ThemeMode, Record<DollLightState, string>> = {
  dark: { ...DOLL_LIGHT_COLORS },
  light: {
    home: '#FAAC65',
    out: '#5FCEA0',
    presleep: '#7AA8E8',
    sleep: '#FAAC65',
    miss: '#FD8CA9',
    lost: '#9D9D9D',
    idle: '#FAAC65',
    dnd: '#000000',
  },
};

export const DOLL_GLOW_COLORS: Record<ThemeMode, Record<DollLightState, string>> = {
  dark: { ...DOLL_LIGHT_COLORS },
  light: {
    home: '#F0831F',
    out: '#17A668',
    presleep: '#3E7CD6',
    sleep: '#F0831F',
    miss: '#F94F7C',
    lost: '#5F5F5F',
    idle: '#F0831F',
    dnd: '#000000',
  },
};

/** 按主题取光点双色：核心与芯层均以状态光定义色（边缘色）为基准。 */
export function dollDotColors(
  isDark: boolean,
  state: DollLightState,
): { coreColor: string; glowColor: string } {
  const mode: ThemeMode = isDark ? 'dark' : 'light';
  return {
    coreColor: DOLL_CORE_COLORS[mode][state],
    glowColor: DOLL_GLOW_COLORS[mode][state],
  };
}

/** Global synchronized breathing clock parameters for all glow dots & hero heart. */
export const BREATHING_CLOCK = {
  periodMs: 4000,
  minOpacity: 0.15,
  gamma: 2.2,
} as const;

export const THEME_TOKENS = {
  dark: {
    bgGradient: ['#1A130D', '#211710', '#38261A'] as const,
    orbs: ['#4A3220', '#3A2818', '#54381F'] as const,
    textPrimary: '#FFF9EE',
    textAccent: '#F3D39C',
    textSecondary: 'rgba(228,212,199,0.74)',
    ctaGradient: ['#F4C482', '#DFA45C', '#C5853E'] as const,
    surfaceL1Bg: 'rgba(48,35,24,0.72)',
    surfaceL2GlowAlpha: 0.16,
    surfaceL3GlowAlpha: 0.28,
    l1Border: 'rgba(243,211,156,0.24)',
    l2Bg: 'rgba(58,42,28,0.62)',
    l2BorderGradient: ['rgba(255,244,224,0.36)', 'rgba(243,211,156,0.16)', 'rgba(243,211,156,0.10)'] as const,
    l3Gradient: ['rgba(74,52,32,0.76)', 'rgba(52,36,22,0.70)', 'rgba(38,26,17,0.66)'] as const,
    l3BorderGradient: ['rgba(255,244,224,0.42)', 'rgba(243,211,156,0.20)', 'rgba(244,196,130,0.10)'] as const,
    overlayOpaqueBg: '#231910',
    tabBarActiveBg: 'rgba(243,211,156,0.20)',
    ctaBloomColor: 'rgba(223,164,92,0.42)',
    shadowColor: '#0A0603',
    glowWarmColor: '#F4C482',
    bgVignette: ['rgba(10,6,3,0)', 'rgba(10,6,3,0.18)'] as const,
    orbOpacity: [0.3, 0.2, 0.36] as const,
    cardRimHighlight: 'rgba(255,244,224,0.30)',
    cardInnerShade: ['rgba(10,6,3,0)', 'rgba(10,6,3,0.18)'] as const,
    cardAmbientGlowAlpha: 0,
    ctaHighlight: 'rgba(255,250,240,0.62)',
    tabBarActiveGradient: ['rgba(244,196,130,0.42)', 'rgba(223,164,92,0.22)'] as const,
    mamaiBtnBg: 'rgba(66,48,30,0.85)',
    ctaText: '#260F00',
    danger: '#F28B82',
    dangerBg: 'rgba(242,139,130,0.14)',
    dangerBorder: 'rgba(242,139,130,0.55)',
  },
  light: {
    bgGradient: ['#FFF7EE', '#FDEBD8', '#F9DFC4'] as const,
    orbs: ['#F8DCBB', '#FBE9D3', '#F6D7B4'] as const,
    textPrimary: '#260F00',
    textAccent: '#B8742A',
    textSecondary: '#6E5E4E',
    ctaGradient: ['#F9D4A7', '#F7C894', '#F1B46F'] as const,
    surfaceL1Bg: 'rgba(255,249,242,0.68)',
    // AUDIT-16 (#76): light surface layers must not re-form the rectangular
    // frame band — inner layer near-opaque so the border gradient cannot
    // show through, border stops bounded so the top-left is not a white
    // slab while the bottom-right frame still reads, corner glow faint.
    surfaceL2GlowAlpha: 0.14,
    surfaceL3GlowAlpha: 0.22,
    l1Border: 'rgba(184,116,42,0.22)',
    l2Bg: 'rgba(255,253,249,0.94)',
    l2BorderGradient: ['rgba(255,255,255,0.55)', 'rgba(241,180,111,0.32)', 'rgba(241,180,111,0.20)'] as const,
    l3Gradient: ['rgba(255,247,238,0.95)', 'rgba(253,233,210,0.93)', 'rgba(249,218,180,0.91)'] as const,
    l3BorderGradient: ['rgba(255,255,255,0.60)', 'rgba(241,180,111,0.36)', 'rgba(241,180,111,0.22)'] as const,
    overlayOpaqueBg: '#FFF7EE',
    tabBarActiveBg: 'rgba(241,180,111,0.26)',
    ctaBloomColor: 'rgba(241,180,111,0.45)',
    shadowColor: '#8A5E34',
    glowWarmColor: '#F7C894',
    bgVignette: ['rgba(255,255,255,0)', 'rgba(241,180,111,0.10)'] as const,
    orbOpacity: [0.26, 0.18, 0.28] as const,
    // AUDIT-16 (#76): no straight white rim strip / bottom shade band on
    // cream interiors (old GlassSurface had neither layer in light mode).
    cardRimHighlight: 'rgba(255,255,255,0.12)',
    cardInnerShade: ['rgba(241,180,111,0)', 'rgba(241,180,111,0.04)'] as const,
    cardAmbientGlowAlpha: 0,
    ctaHighlight: 'rgba(255,255,255,0.72)',
    tabBarActiveGradient: ['rgba(249,212,167,0.72)', 'rgba(241,180,111,0.34)'] as const,
    mamaiBtnBg: '#FCE8CF',
    ctaText: '#260F00',
    danger: '#B3261E',
    dangerBg: 'rgba(179,38,30,0.08)',
    dangerBorder: 'rgba(179,38,30,0.45)',
  },
} as const;

export type ThemeTokens = (typeof THEME_TOKENS)[ThemeMode];
