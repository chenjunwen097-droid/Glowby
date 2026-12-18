import { useEffect, useState } from 'react';
import { Stack } from 'expo-router';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { LaunchSplashOverlay } from '../src/components';

export default function RootLayout() {
  const [splashVisible, setSplashVisible] = useState(true);

  useEffect(() => {
    const timer = setTimeout(() => {
      setSplashVisible(false);
    }, 250);
    return () => {
      clearTimeout(timer);
    };
  }, []);

  // TODO(FE-02): Wrap with GestureHandlerRootView, AppKeyboardProvider,
  // AuthProvider, PushProvider, ThemeProvider, DollProvider, CoupleProvider,
  // GlobalRealtimeProvider, and ConflictFloatingOverlay per spec.md Section 2.1.
  return (
    <SafeAreaProvider>
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="(tabs)" />
      </Stack>
      <LaunchSplashOverlay visible={splashVisible} />
    </SafeAreaProvider>
  );
}
