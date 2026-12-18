import { StyleSheet, Text, View } from 'react-native';
import { GlassSurface, Screen } from '../../src/components';
import { useThemeTokens } from '../../src/theme';

export default function ExploreScreen() {
  const tokens = useThemeTokens();

  // TODO(FE-10/M2): Implement Immersive Room (L3) + Common Memories (L2) cards
  return (
    <Screen>
      <View style={styles.container}>
        <GlassSurface level="L2" contentStyle={styles.card}>
          <Text style={[styles.title, { color: tokens.textPrimary }]}>探索</Text>
          <Text style={[styles.subtitle, { color: tokens.textSecondary }]}>
            Explore Skeleton (FE-01)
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
