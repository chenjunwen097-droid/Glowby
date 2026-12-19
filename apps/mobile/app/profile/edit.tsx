import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import {
  authErrorMessage,
  BACKEND_NOT_CONFIGURED_MESSAGE,
  getConfiguredAuthClient,
} from '../../src/auth/authClient';
import { isValidNickname } from '../../src/auth/authValidation';
import { evaluateRouteAccess } from '../../src/auth/permissions';
import { GlassSurface, Screen } from '../../src/components';
import { useAuth } from '../../src/providers';
import { useThemeTokens } from '../../src/theme';

export default function ProfileEditScreen() {
  const tokens = useThemeTokens();
  const router = useRouter();
  const { user, tier, requestAccess, updateProfile } = useAuth();
  const [nickname, setNickname] = useState(user?.nickname ?? '');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Route guard (#64): guest deep-link must not reach profile editing.
  const guard = evaluateRouteAccess(tier, '/profile/edit');
  if (guard && guard.outcome !== 'allow' && guard.outcome !== 'sandbox') {
    return (
      <Screen safeAreaBottom>
        <View style={styles.container}>
          <Pressable accessibilityRole="button" accessibilityLabel="返回" onPress={() => router.back()} style={styles.backRow}>
            <Text style={[styles.backText, { color: tokens.textAccent }]}>‹ 返回</Text>
          </Pressable>
          <Text style={[styles.heading, { color: tokens.textPrimary }]}>编辑个人资料</Text>
          <Text style={[styles.gateSub, { color: tokens.textSecondary }]}>{guard.message}</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="去登录"
            onPress={() => requestAccess('profile_edit', '/profile/edit')}
            style={[styles.gateBtn, { backgroundColor: tokens.tabBarActiveBg }]}
          >
            <Text style={[styles.gateBtnText, { color: tokens.textAccent }]}>去登录</Text>
          </Pressable>
        </View>
      </Screen>
    );
  }

  const handleSave = async () => {
    const trimmed = nickname.trim();
    if (!isValidNickname(trimmed)) {
      setError('昵称需为 1–24 个字符');
      return;
    }
    const client = getConfiguredAuthClient();
    if (!client) {
      setError(BACKEND_NOT_CONFIGURED_MESSAGE);
      return;
    }
    setError(null);
    setSaving(true);
    try {
      const updated = await client.updateProfile({ nickname: trimmed });
      updateProfile({ nickname: updated.user.nickname });
      router.back();
    } catch (err) {
      setError(authErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Screen safeAreaBottom>
      <View style={styles.container}>
        <Pressable accessibilityRole="button" accessibilityLabel="返回" onPress={() => router.back()} style={styles.backRow}>
          <Text style={[styles.backText, { color: tokens.textAccent }]}>‹ 返回</Text>
        </Pressable>

        <Text style={[styles.heading, { color: tokens.textPrimary }]}>编辑个人资料</Text>

        <GlassSurface level="L2" contentStyle={styles.card}>
          <Text style={[styles.label, { color: tokens.textSecondary }]}>昵称</Text>
          <TextInput
            accessibilityLabel="昵称输入框"
            value={nickname}
            onChangeText={setNickname}
            placeholder="输入 1–24 字昵称"
            placeholderTextColor={tokens.textSecondary}
            style={[styles.input, { color: tokens.textPrimary, borderColor: tokens.l1Border }]}
          />
          {error ? <Text style={styles.error}>{error}</Text> : null}

          <Pressable accessibilityRole="button" accessibilityLabel="保存修改" accessibilityState={{ disabled: saving }} onPress={() => void handleSave()} disabled={saving} style={styles.ctaWrap}>
            <LinearGradient
              colors={tokens.ctaGradient}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={styles.ctaBtn}
            >
              <Text style={styles.ctaText}>{saving ? '保存中...' : '保存修改'}</Text>
            </LinearGradient>
          </Pressable>
        </GlassSurface>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, paddingHorizontal: 20, paddingTop: 16, gap: 16 },
  backRow: { alignSelf: 'flex-start', paddingVertical: 6 },
  backText: { fontSize: 15, fontWeight: '600' },
  heading: { fontSize: 24, fontWeight: '700' },
  card: { padding: 20, gap: 12 },
  label: { fontSize: 13, fontWeight: '500' },
  input: {
    height: 46,
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 14,
    fontSize: 15,
  },
  error: { color: '#F28B82', fontSize: 13 },
  ctaWrap: { height: 48, borderRadius: 24, overflow: 'hidden', marginTop: 6 },
  ctaBtn: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  ctaText: { color: '#260F00', fontSize: 15, fontWeight: '700' },
  gateSub: { fontSize: 14, lineHeight: 21 },
  gateBtn: { height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center' },
  gateBtnText: { fontSize: 15, fontWeight: '700' },
});
