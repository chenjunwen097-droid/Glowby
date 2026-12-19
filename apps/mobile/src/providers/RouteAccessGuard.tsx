import { Pressable, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { usePathname, useRouter } from 'expo-router';
import { evaluateRouteAccess } from '../auth/permissions';
import { GlassSurface } from '../components';
import { useThemeTokens } from '../theme';
import { useAuth } from './AuthProvider';

/**
 * Root-shell route guard (#64 F2): deep links / restored routes to
 * restricted pages get the same three-tier interception as in-app taps,
 * instead of relying on each page remembering to gate itself.
 *
 * Rendered as an opaque overlay above the navigator (unmounting the
 * Stack would lose navigation state and break the login/pairing jump).
 * 'allow' / 'sandbox' / unmapped routes render nothing, so guest sandbox
 * pages stay reachable. While cold-start session restore is still
 * settling (`restoring`) the tier is not final, so nothing is blocked —
 * a signed-in user must never flash the guest gate.
 */
export function RouteAccessGuard() {
  const tokens = useThemeTokens();
  const router = useRouter();
  const pathname = usePathname();
  const { tier, restoring } = useAuth();

  if (restoring || !pathname) {
    return null;
  }
  const decision = evaluateRouteAccess(tier, pathname);
  if (
    !decision ||
    decision.outcome === 'allow' ||
    decision.outcome === 'sandbox' ||
    !decision.route
  ) {
    return null;
  }

  const primaryLabel = decision.outcome === 'redirect_login' ? '去登录' : '去配对';
  const targetRoute = decision.route;

  return (
    <View style={styles.backdrop} accessibilityViewIsModal>
      <LinearGradient colors={tokens.bgGradient} style={StyleSheet.absoluteFill} />
      <GlassSurface
        level="L2"
        opaque
        borderRadius={24}
        style={styles.cardOuter}
        contentStyle={styles.cardContent}
      >
        <Text style={[styles.title, { color: tokens.textPrimary }]}>{decision.title}</Text>
        <Text style={[styles.message, { color: tokens.textSecondary }]}>
          {decision.message}
        </Text>
        <View style={styles.actions}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="返回首页"
            onPress={() => router.replace('/(tabs)' as never)}
            style={[styles.secondaryBtn, { borderColor: tokens.l1Border }]}
          >
            <Text style={[styles.secondaryText, { color: tokens.textSecondary }]}>
              返回首页
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={primaryLabel}
            onPress={() => router.push(targetRoute as never)}
            style={styles.primaryWrap}
          >
            <LinearGradient
              colors={tokens.ctaGradient}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={styles.primaryBtn}
            >
              <Text style={styles.primaryText}>{primaryLabel}</Text>
            </LinearGradient>
          </Pressable>
        </View>
      </GlassSurface>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    ...StyleSheet.absoluteFill,
    zIndex: 900,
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
  secondaryBtn: {
    flex: 1,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryText: {
    fontSize: 14,
    fontWeight: '500',
  },
  primaryWrap: {
    flex: 1,
    height: 44,
    borderRadius: 22,
    overflow: 'hidden',
  },
  primaryBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryText: {
    color: '#260F00',
    fontSize: 14,
    fontWeight: '700',
  },
});
