import { useEffect, useState, type ReactNode } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { LaunchSplashOverlay } from '../components';
import { DeviceAlertBanner } from '../components/DeviceAlertBanner';
import { AccessGateModal } from './AccessGateModal';
import { AppKeyboardProvider } from './AppKeyboardProvider';
import { AuthProvider } from './AuthProvider';
import { CapsuleProvider } from './CapsuleProvider';
import { CommonMemoriesProvider } from './CommonMemoriesProvider';
import { ConflictOverlaySlot } from './ConflictOverlaySlot';
import { CoupleProvider } from './CoupleProvider';
import { DeviceProvider } from './DeviceProvider';
import { DollProvider } from './DollProvider';
import { GlobalRealtimeProvider } from './GlobalRealtimeProvider';
import { GuardReviewProvider } from './GuardReviewProvider';
import { PartnerChatProvider } from './PartnerChatProvider';
import { PushProvider } from './PushProvider';
import { RoomProvider } from './RoomProvider';
import { StatusCardProvider } from './StatusCardProvider';
import { ThemeProvider } from './ThemeProvider';

/**
 * Canonical root provider mount order (`spec.md` §2.1).
 */
export const ROOT_PROVIDER_ORDER = [
  'GestureHandlerRootView',
  'SafeAreaProvider',
  'AppKeyboardProvider',
  'AuthProvider',
  'PushProvider',
  'ThemeProvider',
  'DollProvider',
  'CoupleProvider',
  'GlobalRealtimeProvider',
  'DeviceProvider',
] as const;

export interface AppProvidersProps {
  children: ReactNode;
}

export function AppProviders({ children }: AppProvidersProps) {
  const [splashVisible, setSplashVisible] = useState(true);

  useEffect(() => {
    const timer = setTimeout(() => {
      setSplashVisible(false);
    }, 250);
    return () => {
      clearTimeout(timer);
    };
  }, []);

  const app = (
    <GestureHandlerRootView style={styles.root}>
      <SafeAreaProvider>
        <AppKeyboardProvider>
          <AuthProvider>
            <PushProvider>
              <ThemeProvider>
                <DollProvider>
                  <CoupleProvider>
                    <GlobalRealtimeProvider>
                      <DeviceProvider>
                        <StatusCardProvider>
                          <CapsuleProvider>
                            <CommonMemoriesProvider>
                              <PartnerChatProvider>
                                <GuardReviewProvider>
                                  <RoomProvider>
                                    {children}
                                    <ConflictOverlaySlot />
                                    <DeviceAlertBanner />
                                    <AccessGateModal />
                                    <LaunchSplashOverlay visible={splashVisible} />
                                  </RoomProvider>
                                </GuardReviewProvider>
                              </PartnerChatProvider>
                            </CommonMemoriesProvider>
                          </CapsuleProvider>
                        </StatusCardProvider>
                      </DeviceProvider>
                    </GlobalRealtimeProvider>
                  </CoupleProvider>
                </DollProvider>
              </ThemeProvider>
            </PushProvider>
          </AuthProvider>
        </AppKeyboardProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );

  // Desktop browser preview only: constrain to a centered portrait phone viewport.
  // Native Android/iOS renders the tree directly without any wrapper view.
  if (Platform.OS !== 'web') {
    return app;
  }

  return (
    <View style={styles.webBackdrop}>
      <View style={styles.webPhoneShadow}>
        <View style={styles.webPhoneClip}>{app}</View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  webBackdrop: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#1A1410',
  },
  webPhoneShadow: {
    flex: 1,
    width: '100%',
    maxWidth: 430,
    maxHeight: 932,
    shadowColor: '#000',
    shadowOpacity: 0.35,
    shadowRadius: 28,
    shadowOffset: { width: 0, height: 12 },
  },
  webPhoneClip: {
    flex: 1,
    width: '100%',
    overflow: 'hidden',
  },
});
