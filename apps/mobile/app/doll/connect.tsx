import { ScrollView, StyleSheet, Text } from 'react-native';
import { useRouter } from 'expo-router';
import { BackButton, DevicePanel, Screen } from '../../src/components';
import { useThemeTokens } from '../../src/theme';

export default function DollConnectScreen() {
  const tokens = useThemeTokens();
  const router = useRouter();

  return (
    <Screen safeAreaBottom>
      <ScrollView contentContainerStyle={styles.container}>
        <BackButton onPress={() => router.back()} />
        <Text style={[styles.heading, { color: tokens.textPrimary }]}>连接玩偶</Text>
        <DevicePanel />
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  container: { flexGrow: 1, paddingHorizontal: 20, paddingTop: 14, paddingBottom: 24, gap: 14 },
  heading: { fontSize: 26, fontWeight: '700' },
});
