import { StyleSheet, Text, View } from 'react-native';
import { GlassSurface, Screen } from '../../src/components';
import { useThemeTokens } from '../../src/theme';

export default function MessagesScreen() {
  const tokens = useThemeTokens();

  // TODO(FE-10/M2): Implement MaMai + Partner list & Conflict Review / Relationship Profile dual entries
  return (
    <Screen>
      <View style={styles.container}>
        <GlassSurface level="L1" contentStyle={styles.card}>
          <Text style={[styles.title, { color: tokens.textPrimary }]}>消息</Text>
          <Text style={[styles.subtitle, { color: tokens.textSecondary }]}>
            Messages Skeleton (FE-01)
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
