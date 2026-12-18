import { Stack } from 'expo-router';

export default function RootLayout() {
  // TODO(M1): Wrap with GestureHandlerRootView, SafeAreaProvider, KeyboardProvider,
  // AuthProvider, PushProvider, ThemeProvider, DollProvider, CoupleProvider,
  // GlobalRealtimeProvider, and ConflictFloatingOverlay per spec.md Section 2.1.
  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="(tabs)" />
    </Stack>
  );
}
