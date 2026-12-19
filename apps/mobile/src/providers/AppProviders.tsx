import { useEffect, useState, type ReactNode } from 'react';
import { StyleSheet } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { LaunchSplashOverlay } from '../components';
import { AccessGateModal } from './AccessGateModal';
import { AppKeyboardProvider } from './AppKeyboardProvider';
import { AuthProvider } from './AuthProvider';
import { CapsuleProvider } from './CapsuleProvider';
import { CommonMemoriesProvider } from './CommonMemoriesProvider';
import { ConflictOverlaySlot } from './ConflictOverlaySlot';
import { CoupleProvider } from './CoupleProvider';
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

  return (
    <GestureHandlerRootView style={styles.root}>
      <SafeAreaProvider>
        <AppKeyboardProvider>
          <AuthProvider>
            <PushProvider>
              <ThemeProvider>
                <DollProvider>
                  <CoupleProvider>
                    <GlobalRealtimeProvider>
                      <StatusCardProvider>
                        <CapsuleProvider>
                          <CommonMemoriesProvider>
                            <PartnerChatProvider>
                              <GuardReviewProvider>
                                <RoomProvider>
                                  {children}
                                  <ConflictOverlaySlot />
                                  <AccessGateModal />
                                  <LaunchSplashOverlay visible={splashVisible} />
                                </RoomProvider>
                              </GuardReviewProvider>
                            </PartnerChatProvider>
                          </CommonMemoriesProvider>
                        </CapsuleProvider>
                      </StatusCardProvider>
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
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
});
