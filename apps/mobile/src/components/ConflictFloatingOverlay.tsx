import { useEffect, type ComponentType, type ReactNode } from 'react';
import { StyleSheet, Text, View, type ViewStyle } from 'react-native';

import { useRouter } from 'expo-router';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useGuardReview } from '../providers/GuardReviewProvider';
import { X } from 'lucide-react-native';
import { useThemeTokens } from '../theme';
import { IconButton, PrimaryButton, SecondaryButton } from './Buttons';

// Reanimated 3.17's Animated.View JSX types recurse infinitely against
// RN 0.88 in this repo (same workaround as ComposerBase.tsx).
const AnimatedBannerView = (Animated as unknown as {
  createAnimatedComponent: (component: unknown) => unknown;
}).createAnimatedComponent(View) as ComponentType<{
  style?: unknown;
  children?: ReactNode;
}>;

/**
 * Global non-modal top conflict floating overlay (`spec.md` §2.4, ADR-0003).
 *
 * - Mounted above `<Stack>` via `ConflictOverlaySlot`.
 * - Outer wrapper uses `pointerEvents="box-none"` so bottom UI stays fully interactive.
 * - Opaque `tokens.overlayOpaqueBg` prevents underlying-text ghosting (`spec.md` §6.2).
 * - Swipe up, tap close, or tap `先不用` records evaluationId cooldown.
 * - Safety Events / `high_risk` are strictly filtered out inside `reduceConflictOverlay`.
 */
export function ConflictFloatingOverlay() {
  const tokens = useThemeTokens();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const {
    guardStatus,
    overlayState,
    dismissConflictOverlay,
    enterMediationFromOverlay,
  } = useGuardReview();

  const prompt = guardStatus === 'active' ? overlayState.activePrompt : null;
  const translateY = useSharedValue(-160);

  useEffect(() => {
    translateY.value = withSpring(prompt ? 0 : -160, {
      damping: 20,
      stiffness: 220,
    });
  }, [prompt, translateY]);

  const panGesture = Gesture.Pan()
    .onUpdate((event) => {
      if (event.translationY < 0) {
        translateY.value = event.translationY;
      }
    })
    .onEnd((event) => {
      if (event.translationY < -36 || event.velocityY < -450) {
        translateY.value = withSpring(-160, { damping: 20, stiffness: 240 });
        runOnJS(dismissConflictOverlay)();
      } else {
        translateY.value = withSpring(0, { damping: 20, stiffness: 220 });
      }
    });

  const animatedStyle = useAnimatedStyle<ViewStyle>(() => ({
    transform: [{ translateY: translateY.value }],
  }));

  if (!prompt) {
    return null;
  }

  const handleEnterMediation = () => {
    const evalId = prompt.evaluationId;
    enterMediationFromOverlay();
    router.push(`/mediation?mode=bilateral&evalId=${encodeURIComponent(evalId)}` as never);
  };

  return (
    <View
      pointerEvents="box-none"
      style={[styles.host, { top: insets.top + 8 }]}
    >
      <GestureDetector gesture={panGesture}>
        <AnimatedBannerView style={animatedStyle}>
          <View style={styles.shadowWrap}>
            <View
              style={[
                styles.banner,
                {
                  backgroundColor: tokens.overlayOpaqueBg,
                  borderColor: tokens.textAccent,
                },
              ]}
            >
              <View style={styles.headerRow}>
                <Text style={[styles.headline, { color: tokens.textPrimary }]}>
                  {prompt.headline}
                </Text>
                <IconButton
                  icon={X}
                  label="收起冲突提醒"
                  size={30}
                  onPress={dismissConflictOverlay}
                />
              </View>
              <Text style={[styles.summary, { color: tokens.textSecondary }]}>
                {prompt.summary}
              </Text>
              <View style={styles.actionsRow}>
                <SecondaryButton
                  compact
                  label="先不用"
                  onPress={dismissConflictOverlay}
                />
                <PrimaryButton
                  compact
                  label={prompt.primaryCta}
                  onPress={handleEnterMediation}
                />
              </View>
            </View>
          </View>
        </AnimatedBannerView>
      </GestureDetector>
    </View>
  );
}

const styles = StyleSheet.create({
  host: {
    position: 'absolute',
    left: 14,
    right: 14,
    zIndex: 900,
  },
  shadowWrap: {
    shadowColor: '#000',
    shadowOpacity: 0.28,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 10,
  },
  banner: {
    borderWidth: 1,
    borderRadius: 20,
    paddingHorizontal: 16,
    paddingVertical: 14,
    gap: 8,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  headline: { fontSize: 15, fontWeight: '700', flex: 1 },
  summary: { fontSize: 13, lineHeight: 19 },
  actionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 10,
    marginTop: 2,
  },
});
