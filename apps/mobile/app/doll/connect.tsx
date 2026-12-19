import { Pressable, ScrollView, StyleSheet, Text } from 'react-native';
import { useRouter } from 'expo-router';
import { DevicePanel, Screen } from '../../src/components';
import { useThemeTokens } from '../../src/theme';

export default function DollConnectScreen() {
  const tokens = useThemeTokens();
  const router = useRouter();

  return (
    <Screen safeAreaBottom>
      <ScrollView contentContainerStyle={styles.container}>
        <Pressable onPress={() => router.back()}>
          <Text style={[styles.back, { color: tokens.textAccent }]}>‹ 返回</Text>
        </Pressable>
        <Text style={[styles.heading, { color: tokens.textPrimary }]}>连接玩偶</Text>
        <DevicePanel />
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  container: { flexGrow: 1, padding: 20, gap: 14 },
  back: { fontSize: 15, fontWeight: '600' },
  heading: { fontSize: 26, fontWeight: '700' },
});
