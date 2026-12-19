import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useDevice } from '../providers/DeviceProvider';
import { useThemeTokens } from '../theme';

/**
 * Owner-only, non-modal banner for an acoustic device alert.
 *
 * - Fed only by `device.tentative_alert` on the owner's private channel, so the
 *   partner never sees it.
 * - Deliberately separate from `ConflictFloatingOverlay`: a tentative device
 *   alert never opens the conflict prompt or mediation (ADR-0005 evidence gate).
 * - Copy is neutral ("较大声的对话") because the acoustic detector does not
 *   understand semantics, and no confidence score is displayed (non-scoring).
 */
export function DeviceAlertBanner() {
  const tokens = useThemeTokens();
  const insets = useSafeAreaInsets();
  const { alerts, dismissAlert } = useDevice();
  const alert = alerts[0];
  if (!alert) {
    return null;
  }

  return (
    <View pointerEvents="box-none" style={[styles.host, { top: insets.top + 8 }]}>
      <View
        style={[
          styles.banner,
          { backgroundColor: tokens.overlayOpaqueBg, borderColor: tokens.textAccent },
        ]}
      >
        <Text style={[styles.headline, { color: tokens.textPrimary }]}>
          检测到较大声的对话
        </Text>
        <Text style={[styles.body, { color: tokens.textSecondary }]}>
          如果愿意，可以先暂停一下，和 TA 换个柔和的方式聊聊。这条提醒只有你能看到。
        </Text>
        <View style={styles.actionsRow}>
          <Pressable
            accessibilityLabel="知道了"
            onPress={() => {
              void dismissAlert(alert.id);
            }}
            style={[styles.secondaryBtn, { borderColor: tokens.l1Border }]}
          >
            <Text style={[styles.secondaryText, { color: tokens.textSecondary }]}>知道了</Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  host: {
    position: 'absolute',
    left: 14,
    right: 14,
    zIndex: 890,
  },
  banner: {
    borderWidth: 1,
    borderRadius: 20,
    paddingHorizontal: 16,
    paddingVertical: 14,
    gap: 6,
    shadowColor: '#000',
    shadowOpacity: 0.24,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 5 },
    elevation: 8,
  },
  headline: { fontSize: 15, fontWeight: '700' },
  body: { fontSize: 13, lineHeight: 19 },
  actionsRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    marginTop: 4,
  },
  secondaryBtn: {
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryText: { fontSize: 13, fontWeight: '600' },
});
