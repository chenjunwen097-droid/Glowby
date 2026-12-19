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

/** Single source of truth for the 8 doll light states across dark & light modes. */
export const DOLL_LIGHT_COLORS: Record<DollLightState, string> = {
  home: '#FFB067',
  out: '#6FCB9A',
  presleep: '#7C9FD6',
  sleep: '#FFB067',
  miss: '#FF9AB0',
  lost: '#585858',
  idle: '#FFB067',
  dnd: '#000000',
};

/** Global synchronized breathing clock parameters for all glow dots & hero heart. */
export const BREATHING_CLOCK = {
  periodMs: 4000,
  minOpacity: 0.15,
  gamma: 2.2,
} as const;

export const THEME_TOKENS = {
  dark: {
    bgGradient: ['#160F09', '#1D140C'] as const,
    orbs: ['#3E2C1C', '#33241A', '#5C4028'] as const,
    textPrimary: '#FFF9EE',
    textAccent: '#F3D39C',
    textSecondary: 'rgba(228,212,199,0.74)',
    ctaGradient: ['#F4C482', '#DFA45C', '#C5853E'] as const,
    surfaceL1Bg: 'rgba(38,28,19,0.74)',
    surfaceL2GlowAlpha: 0.3,
    surfaceL3GlowAlpha: 0.5,
    l1Border: 'rgba(243,211,156,0.14)',
    l2Bg: 'rgba(58,42,28,0.68)',
    l2BorderGradient: ['rgba(255,244,224,0.28)', 'rgba(243,211,156,0.08)', 'rgba(255,244,224,0.16)'] as const,
    l3Gradient: ['#46321F', '#2E2014', '#211710'] as const,
    l3BorderGradient: ['rgba(255,244,224,0.38)', 'rgba(243,211,156,0.12)', 'rgba(244,196,130,0.22)'] as const,
    overlayOpaqueBg: '#231910',
    tabBarActiveBg: 'rgba(243,211,156,0.20)',
    ctaBloomColor: 'rgba(223,164,92,0.42)',
    shadowColor: '#0A0603',
    glowWarmColor: '#F4C482',
    bgVignette: ['rgba(10,6,3,0)', 'rgba(10,6,3,0.52)'] as const,
    orbOpacity: [0.52, 0.42, 0.48] as const,
    cardRimHighlight: 'rgba(255,244,224,0.42)',
    cardInnerShade: ['rgba(10,6,3,0)', 'rgba(10,6,3,0.36)'] as const,
    cardAmbientGlowAlpha: 0.38,
    ctaHighlight: 'rgba(255,250,240,0.62)',
    tabBarActiveGradient: ['rgba(244,196,130,0.42)', 'rgba(223,164,92,0.22)'] as const,
    mamaiBtnBg: 'rgba(66,48,30,0.85)',
  },
  light: {
    bgGradient: ['#FEEFDC', '#FBF0E6'] as const,
    orbs: ['#F6D9B8', '#F9E7D2', '#F3D3AC'] as const,
    textPrimary: '#260F00',
    textAccent: '#B8742A',
    textSecondary: '#6E5E4E',
    ctaGradient: ['#F9D4A7', '#F7C894', '#F1B46F'] as const,
    surfaceL1Bg: 'rgba(255,249,242,0.76)',
    surfaceL2GlowAlpha: 0.5,
    surfaceL3GlowAlpha: 0.75,
    l1Border: 'rgba(184,116,42,0.16)',
    l2Bg: 'rgba(255,251,245,0.74)',
    l2BorderGradient: ['rgba(255,255,255,0.88)', 'rgba(241,180,111,0.24)', 'rgba(255,255,255,0.62)'] as const,
    l3Gradient: ['#FFF7EE', '#FDE9D2', '#F9DAB4'] as const,
    l3BorderGradient: ['rgba(255,255,255,0.95)', 'rgba(241,180,111,0.36)', 'rgba(255,249,242,0.72)'] as const,
    overlayOpaqueBg: '#FFF7EE',
    tabBarActiveBg: 'rgba(241,180,111,0.26)',
    ctaBloomColor: 'rgba(241,180,111,0.45)',
    shadowColor: '#8A5E34',
    glowWarmColor: '#F7C894',
    bgVignette: ['rgba(255,255,255,0)', 'rgba(241,180,111,0.20)'] as const,
    orbOpacity: [0.48, 0.4, 0.45] as const,
    cardRimHighlight: 'rgba(255,255,255,0.98)',
    cardInnerShade: ['rgba(241,180,111,0)', 'rgba(241,180,111,0.16)'] as const,
    cardAmbientGlowAlpha: 0.5,
    ctaHighlight: 'rgba(255,255,255,0.72)',
    tabBarActiveGradient: ['rgba(249,212,167,0.72)', 'rgba(241,180,111,0.34)'] as const,
    mamaiBtnBg: '#FCE8CF',
  },
} as const;

export type ThemeTokens = (typeof THEME_TOKENS)[ThemeMode];
