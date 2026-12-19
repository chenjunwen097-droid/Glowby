import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Platform, useColorScheme } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { resolveSystemThemeMode, ThemeContext, type ThemeMode } from '../theme';

const THEME_PREF_KEY = 'timemate.theme.mode';

function readWebThemeMode(): ThemeMode | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const saved = localStorage.getItem(THEME_PREF_KEY);
    return saved === 'dark' || saved === 'light' ? saved : null;
  } catch {
    return null;
  }
}

function persistThemeMode(mode: ThemeMode) {
  if (Platform.OS === 'web') {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(THEME_PREF_KEY, mode);
      }
    } catch {
      // Ignore storage quota/privacy errors on web.
    }
    return;
  }
  SecureStore.setItemAsync(THEME_PREF_KEY, mode).catch(() => {});
}

export interface ThemeProviderProps {
  children: ReactNode;
}

export function ThemeProvider({ children }: ThemeProviderProps) {
  const systemScheme = useColorScheme();
  const [mode, setModeState] = useState<ThemeMode>(() => {
    if (Platform.OS === 'web') {
      return readWebThemeMode() ?? resolveSystemThemeMode(systemScheme);
    }
    return resolveSystemThemeMode(systemScheme);
  });

  useEffect(() => {
    if (Platform.OS === 'web') {
      const saved = readWebThemeMode();
      if (saved) setModeState(saved);
      return;
    }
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
