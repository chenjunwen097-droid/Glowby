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
    orbs: ['#4A331E', '#382515', '#805B37'] as const,
    textPrimary: '#FFF9EE',
    textAccent: '#F3D39C',
    textSecondary: 'rgba(228,212,199,0.74)',
    ctaGradient: ['#F4C482', '#DFA45C', '#C5853E'] as const,
    surfaceL1Bg: 'rgba(38,28,19,0.74)',
    surfaceL2GlowAlpha: 0.18,
    surfaceL3GlowAlpha: 0.34,
  },
  light: {
    bgGradient: ['#FEEFDC', '#FBF0E6'] as const,
    orbs: ['#F9CFA0', '#FCE3C6', '#F0C79C'] as const,
    textPrimary: '#260F00',
    textAccent: '#B8742A',
    textSecondary: '#6E5E4E',
    ctaGradient: ['#F9D4A7', '#F7C894', '#F1B46F'] as const,
    surfaceL1Bg: 'rgba(255,249,242,0.76)',
    surfaceL2GlowAlpha: 0.42,
    surfaceL3GlowAlpha: 0.68,
  },
} as const;
