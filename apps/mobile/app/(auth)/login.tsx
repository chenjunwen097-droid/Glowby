import { useState } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import { LinearGradient } from 'expo-linear-gradient';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  authErrorMessage,
  BACKEND_NOT_CONFIGURED_MESSAGE,
  getConfiguredAuthClient,
  relationshipToCoupleInfo,
} from '../../src/auth/authClient';
import { isValidEmail, isValidPassword, sanitizeNextPath } from '../../src/auth/authValidation';
import { GlassSurface, Screen } from '../../src/components';
import { useAuth } from '../../src/providers';
import { useThemeTokens } from '../../src/theme';

export default function LoginScreen() {
  const tokens = useThemeTokens();
  const router = useRouter();
  const { signIn } = useAuth();
  const { next } = useLocalSearchParams<{ next?: string | string[] }>();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const safeNext = sanitizeNextPath(next);

  const handleLogin = async () => {
    const trimmedEmail = email.trim();
    if (!isValidEmail(trimmedEmail)) {
      setError('请输入有效的邮箱地址');
      return;
    }
    if (!isValidPassword(password)) {
      setError('密码至少需要 8 位字符');
      return;
    }
    const client = getConfiguredAuthClient();
    if (!client) {
      setError(BACKEND_NOT_CONFIGURED_MESSAGE);
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      const session = await client.login(trimmedEmail, password);
      await client.persistSession(session);
      const me = await client.me();
      await signIn(
        me.user,
        session.tokens,
        me.relationship ? relationshipToCoupleInfo(me.relationship) : null,
      );
      router.replace((safeNext ?? '/(tabs)') as never);
    } catch (err) {
      setError(authErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Screen safeAreaBottom>
      <KeyboardAwareScrollView
        contentContainerStyle={styles.scroll}
        keyboardShouldPersistTaps="handled"
      >
        <Text style={[styles.heading, { color: tokens.textPrimary }]}>回到 TimeMate</Text>
        <Text style={[styles.subheading, { color: tokens.textSecondary }]}>
          在意彼此，也照顾自己
        </Text>

        <GlassSurface level="L2" contentStyle={styles.card}>
          <Text style={[styles.label, { color: tokens.textSecondary }]}>邮箱</Text>
          <TextInput
            value={email}
            onChangeText={setEmail}
            placeholder="you@example.com"
            placeholderTextColor={tokens.textSecondary}
            autoCapitalize="none"
            keyboardType="email-address"
            style={[styles.input, { color: tokens.textPrimary, borderColor: tokens.l1Border }]}
          />

          <Text style={[styles.label, { color: tokens.textSecondary }]}>密码</Text>
          <TextInput
            value={password}
            onChangeText={setPassword}
            placeholder="至少 8 位密码"
            placeholderTextColor={tokens.textSecondary}
            secureTextEntry
            style={[styles.input, { color: tokens.textPrimary, borderColor: tokens.l1Border }]}
          />

          {error ? <Text style={styles.error}>{error}</Text> : null}

          <Pressable onPress={handleLogin} disabled={submitting} style={styles.ctaWrap}>
            <LinearGradient
              colors={tokens.ctaGradient}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={styles.ctaBtn}
            >
              <Text style={styles.ctaText}>{submitting ? '登录中...' : '登录'}</Text>
            </LinearGradient>
          </Pressable>

          <View style={styles.linkRow}>
            <Pressable onPress={() => router.push('/(auth)/forgot-password' as never)}>
              <Text style={[styles.linkText, { color: tokens.textAccent }]}>忘记密码？</Text>
            </Pressable>
            <Pressable
              onPress={() =>
                router.push(
                  (safeNext
                    ? `/(auth)/register?next=${encodeURIComponent(safeNext)}`
                    : '/(auth)/register') as never,
                )
              }
            >
              <Text style={[styles.linkText, { color: tokens.textAccent }]}>注册新账号</Text>
            </Pressable>
          </View>
        </GlassSurface>

        <Pressable onPress={() => router.replace('/(tabs)' as never)} style={styles.guestBtn}>
          <Text style={[styles.guestText, { color: tokens.textSecondary }]}>
            暂不登录，返回体验
          </Text>
        </Pressable>
      </KeyboardAwareScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  scroll: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: 20,
    paddingVertical: 32,
  },
  heading: { fontSize: 28, fontWeight: '700', marginBottom: 6 },
  subheading: { fontSize: 14, marginBottom: 24 },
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
  linkRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 6,
  },
  linkText: { fontSize: 13, fontWeight: '500' },
  guestBtn: { alignItems: 'center', paddingVertical: 18 },
  guestText: { fontSize: 14 },
});
