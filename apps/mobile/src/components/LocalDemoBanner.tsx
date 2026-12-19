import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { useAuth } from '../providers/AuthProvider';
import { localDemoBannerText } from '../state/localDemo';
import { useThemeTokens } from '../theme';

export interface LocalDemoBannerProps {
  /** Feature name shown in the banner, e.g. 情感胶囊 / 灯语 / 共同回忆. */
  subject: string;
  style?: StyleProp<ViewStyle>;
}

/**
 * AUDIT-01 (#60): 「本机演示·不会同步」banner for surfaces not yet wired to
 * the backend, mirroring the conversation page's demo banner. Wording is
 * tier-aware so guest sandbox is distinguished from logged-in state.
 */
export function LocalDemoBanner({ subject, style }: LocalDemoBannerProps) {
  const tokens = useThemeTokens();
  const { tier } = useAuth();
  // Paired accounts connected to a live backend must not see "本机演示" banners.
  if (tier === 'paired' && process.env.EXPO_PUBLIC_API_BASE_URL?.trim()) {
    return null;
  }
  return (
    <View
      style={[
        styles.banner,
        { backgroundColor: tokens.surfaceL1Bg, borderColor: tokens.l1Border },
        style,
      ]}
    >
      <Text style={[styles.text, { color: tokens.textSecondary }]}>
        {localDemoBannerText(tier, subject)}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  text: { fontSize: 11, lineHeight: 16, textAlign: 'center' },
});
