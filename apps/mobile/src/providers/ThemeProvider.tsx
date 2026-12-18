import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useColorScheme } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { resolveSystemThemeMode, ThemeContext, type ThemeMode } from '../theme';

const THEME_PREF_KEY = 'timemate.theme.mode';

function persistThemeMode(mode: ThemeMode) {
  SecureStore.setItemAsync(THEME_PREF_KEY, mode).catch(() => {});
}

export interface ThemeProviderProps {
  children: ReactNode;
}

export function ThemeProvider({ children }: ThemeProviderProps) {
  const systemScheme = useColorScheme();
  const [mode, setModeState] = useState<ThemeMode>(() => resolveSystemThemeMode(systemScheme));

  useEffect(() => {
    let active = true;
    SecureStore.getItemAsync(THEME_PREF_KEY)
      .then((saved) => {
        if (!active) return;
        if (saved === 'dark' || saved === 'light') {
          setModeState(saved);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const setMode = useCallback((next: ThemeMode) => {
    setModeState(next);
    persistThemeMode(next);
  }, []);

  const toggleMode = useCallback(() => {
    setModeState((prev) => {
      const next: ThemeMode = prev === 'dark' ? 'light' : 'dark';
      persistThemeMode(next);
      return next;
    });
  }, []);

  const value = useMemo(
    () => ({
      mode,
      setMode,
      toggleMode,
    }),
    [mode, setMode, toggleMode],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}
