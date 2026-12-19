import { Modal, StyleSheet, Text, View } from 'react-native';

import { useRouter } from 'expo-router';
import { GlassSurface, PrimaryButton, SecondaryButton } from '../components';
import { useThemeTokens } from '../theme';
import { useAuth } from './AuthProvider';

/**
 * Unified graceful-interception modal for guest & unpaired actions (`spec.md` §2.2 & §6).
 * Uses `opaque` GlassSurface to prevent underlying list/header text ghosting.
 */
export function AccessGateModal() {
  const { gatePrompt, dismissGate } = useAuth();
  const tokens = useThemeTokens();
  const router = useRouter();

  if (!gatePrompt) {
    return null;
  }

  const primaryLabel = gatePrompt.outcome === 'redirect_login' ? '去登录' : '去配对';

  const handleConfirm = () => {
    const targetRoute = gatePrompt.route;
    dismissGate();
    // TODO(FE-03): Remove cast once /(auth)/login and /pairing routes exist for typedRoutes.
    router.push(targetRoute as never);
  };

  return (
    <Modal transparent animationType="fade" visible onRequestClose={dismissGate}>
      <View style={styles.backdrop}>
        <GlassSurface level="L2" opaque borderRadius={24} style={styles.cardOuter} contentStyle={styles.cardContent}>
          <Text style={[styles.title, { color: tokens.textPrimary }]}>{gatePrompt.title}</Text>
          <Text style={[styles.message, { color: tokens.textSecondary }]}>{gatePrompt.message}</Text>
          <View style={styles.actions}>
            <SecondaryButton flex label="先看看" onPress={dismissGate} />
            <PrimaryButton flex label={primaryLabel} onPress={handleConfirm} />
          </View>
        </GlassSurface>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(10,6,3,0.62)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  cardOuter: {
    width: '100%',
    maxWidth: 340,
  },
  cardContent: {
    padding: 22,
    gap: 12,
  },
  title: {
    fontSize: 18,
    fontWeight: '700',
  },
  message: {
    fontSize: 14,
    lineHeight: 20,
  },
  actions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 6,
  },
});
