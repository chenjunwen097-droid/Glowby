import { useColorScheme } from 'react-native';
import { THEME_TOKENS, type ThemeMode, type ThemeTokens } from './tokens';

export * from './tokens';

/**
 * Resolves the active theme mode (`'dark' | 'light'`), defaulting to `'dark'`
 * when the system color scheme is unavailable.
 */
export function useThemeMode(override?: ThemeMode): ThemeMode {
  const systemScheme = useColorScheme();
  if (override) {
    return override;
  }
  return systemScheme === 'light' ? 'light' : 'dark';
}

/**
 * Returns the design tokens for the active (or overridden) theme mode.
 */
export function useThemeTokens(override?: ThemeMode): ThemeTokens {
  const mode = useThemeMode(override);
  return THEME_TOKENS[mode];
}
