import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { GlassSurface, Screen } from '../../src/components';
import { useAuth } from '../../src/providers';
import { useThemeTokens } from '../../src/theme';

export default function AccountSecurityScreen() {
  const tokens = useThemeTokens();
  const router = useRouter();
  const { user, signOut } = useAuth();

  return (
    <Screen safeAreaBottom>
      <View style={styles.container}>
        <Pressable onPress={() => router.back()} style={styles.backRow}>
          <Text style={[styles.backText, { color: tokens.textAccent }]}>‹ 返回</Text>
        </Pressable>

        <Text style={[styles.heading, { color: tokens.textPrimary }]}>账号与安全</Text>

        <GlassSurface level="L1" contentStyle={styles.card}>
          <View style={[styles.row, { borderBottomColor: tokens.l1Border }]}>
            <Text style={[styles.label, { color: tokens.textSecondary }]}>绑定邮箱</Text>
            <Text style={[styles.value, { color: tokens.textPrimary }]}>
              {user?.email ?? '未登录'}
            </Text>
          </View>
          <Pressable
            onPress={() => router.push('/(auth)/forgot-password' as never)}
            style={styles.rowLast}
          >
            <Text style={[styles.label, { color: tokens.textPrimary }]}>修改 / 重置密码</Text>
            <Text style={[styles.value, { color: tokens.textAccent }]}>前往 ›</Text>
          </Pressable>
        </GlassSurface>

        <Pressable
          onPress={async () => {
            await signOut();
            router.replace('/(tabs)/profile' as never);
          }}
          style={[styles.signOutBtn, { borderColor: tokens.l1Border }]}
        >
          <Text style={[styles.signOutText, { color: tokens.textPrimary }]}>退出登录</Text>
        </Pressable>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, paddingHorizontal: 20, paddingTop: 16, gap: 16 },
  backRow: { alignSelf: 'flex-start', paddingVertical: 6 },
  backText: { fontSize: 15, fontWeight: '600' },
  heading: { fontSize: 24, fontWeight: '700' },
  card: { paddingHorizontal: 18 },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  rowLast: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 16,
  },
  label: { fontSize: 14, fontWeight: '500' },
  value: { fontSize: 14 },
  signOutBtn: {
    height: 46,
    borderRadius: 23,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 8,
  },
  signOutText: { fontSize: 14, fontWeight: '600' },
});
