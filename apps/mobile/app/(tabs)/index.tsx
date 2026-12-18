import { StyleSheet, Text, View } from 'react-native';
import { DollGlowDot, GlassSurface, Screen } from '../../src/components';
import { useThemeTokens } from '../../src/theme';

export default function HomeScreen() {
  const tokens = useThemeTokens();

  // TODO(FE-04): Implement Home layout (Brand header + Hero L3 + Status cards + Doll/Capsule row)
  return (
    <Screen>
      <View style={styles.container}>
        <GlassSurface level="L3" contentStyle={styles.card}>
          <View style={styles.row}>
            <DollGlowDot state="home" />
            <Text style={[styles.title, { color: tokens.textPrimary }]}>TimeMate Home</Text>
          </View>
          <Text style={[styles.subtitle, { color: tokens.textSecondary }]}>
            FE-01 Foundation Ready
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
    gap: 8,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  title: {
    fontSize: 18,
    fontWeight: '600',
  },
  subtitle: {
    fontSize: 13,
  },
});
