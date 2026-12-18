import { createContext, useContext } from 'react';
import { useColorScheme } from 'react-native';
import { THEME_TOKENS, type ThemeMode, type ThemeTokens } from './tokens';

export * from './tokens';

export interface ThemeContextValue {
  mode: ThemeMode;
  setMode: (mode: ThemeMode) => void;
  toggleMode: () => void;
}

export const ThemeContext = createContext<ThemeContextValue | null>(null);

export function resolveSystemThemeMode(
  systemScheme: ReturnType<typeof useColorScheme>,
): ThemeMode {
  return systemScheme === 'light' ? 'light' : 'dark';
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  const systemScheme = useColorScheme();
  if (ctx) {
    return ctx;
  }
  return {
    mode: resolveSystemThemeMode(systemScheme),
    setMode: () => {},
    toggleMode: () => {},
  };
}

/**
 * Resolves the active theme mode (`'dark' | 'light'`), preferring an explicit
 * override, then `ThemeProvider` context, then the system color scheme (`'dark'` default).
 */
export function useThemeMode(override?: ThemeMode): ThemeMode {
  const ctx = useContext(ThemeContext);
  const systemScheme = useColorScheme();
  if (override) {
    return override;
  }
  if (ctx) {
    return ctx.mode;
  }
  return resolveSystemThemeMode(systemScheme);
}

/**
 * Returns the design tokens for the active (or overridden) theme mode.
 */
export function useThemeTokens(override?: ThemeMode): ThemeTokens {
  const mode = useThemeMode(override);
  return THEME_TOKENS[mode];
}
