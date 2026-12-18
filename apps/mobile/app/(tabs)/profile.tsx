import { StyleSheet, Text, View } from 'react-native';
import { GlassSurface, Screen } from '../../src/components';
import { useThemeTokens } from '../../src/theme';

export default function ProfileScreen() {
  const tokens = useThemeTokens();

  // TODO(FE-03): Implement Profile card, visitor-only disclaimer, bind/unbind, and settings list
  return (
    <Screen>
      <View style={styles.container}>
        <GlassSurface level="L1" contentStyle={styles.card}>
          <Text style={[styles.title, { color: tokens.textPrimary }]}>我的</Text>
          <Text style={[styles.subtitle, { color: tokens.textSecondary }]}>
            Profile Skeleton (FE-01)
          </Text>
        </GlassSurface>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: 20,
  },
  card: {
    padding: 20,
    gap: 6,
  },
  title: {
    fontSize: 18,
    fontWeight: '600',
  },
  subtitle: {
    fontSize: 13,
  },
});
