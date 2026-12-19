import { useState } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  TextInput,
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
import {
  isValidEmail,
  isValidNickname,
  isValidPassword,
  isValidVerificationCode,
  sanitizeNextPath,
} from '../../src/auth/authValidation';
import { GlassSurface, Screen } from '../../src/components';
import { useAuth } from '../../src/providers';
import { useThemeTokens } from '../../src/theme';

export default function RegisterScreen() {
  const tokens = useThemeTokens();
  const router = useRouter();
  const { signIn } = useAuth();
  const { next } = useLocalSearchParams<{ next?: string | string[] }>();

  const [nickname, setNickname] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [codeSent, setCodeSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const safeNext = sanitizeNextPath(next);

  const handleRegister = async () => {
    const trimmedName = nickname.trim();
    const trimmedEmail = email.trim();
    if (!isValidNickname(trimmedName)) {
      setError('请输入 1–24 字的昵称');
      return;
    }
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
      if (!codeSent) {
        await client.register(trimmedEmail, password, trimmedName);
        setCodeSent(true);
        return;
      }
      if (!isValidVerificationCode(code)) {
        setError('请输入邮箱收到的 6 位验证码');
        return;
      }
      const session = await client.verify(trimmedEmail, code.trim());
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
        <Text style={[styles.heading, { color: tokens.textPrimary }]}>创建你的账号</Text>
        <Text style={[styles.subheading, { color: tokens.textSecondary }]}>
          准备好后，再通过 6 位邀请码和 TA 连结
        </Text>

        <GlassSurface level="L2" contentStyle={styles.card}>
          <Text style={[styles.label, { color: tokens.textSecondary }]}>昵称</Text>
          <TextInput
            value={nickname}
            onChangeText={setNickname}
            placeholder="怎么称呼你"
            placeholderTextColor={tokens.textSecondary}
            style={[styles.input, { color: tokens.textPrimary, borderColor: tokens.l1Border }]}
          />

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

          {codeSent ? (
            <>
              <Text style={[styles.label, { color: tokens.textSecondary }]}>
                邮箱验证码（15 分钟内有效）
              </Text>
              <TextInput
                value={code}
                onChangeText={setCode}
                placeholder="6 位数字验证码"
                placeholderTextColor={tokens.textSecondary}
                keyboardType="number-pad"
                maxLength={6}
                style={[styles.input, { color: tokens.textPrimary, borderColor: tokens.l1Border }]}
              />
            </>
          ) : null}

          {error ? <Text style={styles.error}>{error}</Text> : null}

          <Pressable onPress={handleRegister} disabled={submitting} style={styles.ctaWrap}>
            <LinearGradient
              colors={tokens.ctaGradient}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={styles.ctaBtn}
            >
              <Text style={styles.ctaText}>
                {submitting ? '处理中...' : codeSent ? '验证并登录' : '发送验证码'}
              </Text>
            </LinearGradient>
          </Pressable>
        </GlassSurface>

        <Pressable onPress={() => router.back()} style={styles.backBtn}>
          <Text style={[styles.backText, { color: tokens.textAccent }]}>已有账号？返回登录</Text>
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
  backBtn: { alignItems: 'center', paddingVertical: 18 },
  backText: { fontSize: 14, fontWeight: '500' },
});
