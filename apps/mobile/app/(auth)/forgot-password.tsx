import { useEffect, useRef, useState } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import {
  authErrorMessage,
  BACKEND_NOT_CONFIGURED_MESSAGE,
  getConfiguredAuthClient,
} from '../../src/auth/authClient';
import {
  isValidEmail,
  isValidPassword,
  isValidVerificationCode,
} from '../../src/auth/authValidation';
import { GlassSurface, Screen } from '../../src/components';
import { useThemeTokens } from '../../src/theme';

export default function ForgotPasswordScreen() {
  const tokens = useThemeTokens();
  const router = useRouter();

  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [cooldownSec, setCooldownSec] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const redirectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (redirectTimerRef.current) {
        clearTimeout(redirectTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (cooldownSec <= 0) return;
    const timer = setTimeout(() => {
      setCooldownSec((s) => Math.max(0, s - 1));
    }, 1000);
    return () => clearTimeout(timer);
  }, [cooldownSec]);

  const handleSendCode = async () => {
    if (!isValidEmail(email)) {
      setError('请先输入有效的邮箱地址');
      return;
    }
    const client = getConfiguredAuthClient();
    if (!client) {
      setError(BACKEND_NOT_CONFIGURED_MESSAGE);
      return;
    }
    setError(null);
    try {
      await client.forgotPassword(email.trim());
      setCooldownSec(60);
      setSuccessMsg('如果该邮箱已注册，验证码已发送（15 分钟内有效）');
    } catch (err) {
      setError(authErrorMessage(err));
    }
  };

  const handleReset = async () => {
    if (!isValidEmail(email)) {
      setError('请输入有效的邮箱地址');
      return;
    }
    if (!isValidVerificationCode(code)) {
      setError('请输入 6 位数字验证码');
      return;
    }
    if (!isValidPassword(newPassword)) {
      setError('新密码至少需要 8 位字符');
      return;
    }
    const client = getConfiguredAuthClient();
    if (!client) {
      setError(BACKEND_NOT_CONFIGURED_MESSAGE);
      return;
    }
    setError(null);
    try {
      await client.resetPassword(email.trim(), code.trim(), newPassword);
    } catch (err) {
      setError(authErrorMessage(err));
      return;
    }
    setSuccessMsg('密码已重置，请使用新密码登录');
    if (redirectTimerRef.current) {
      clearTimeout(redirectTimerRef.current);
    }
    redirectTimerRef.current = setTimeout(() => {
      router.replace('/(auth)/login' as never);
    }, 500);
  };

  return (
    <Screen safeAreaBottom>
      <KeyboardAwareScrollView
        contentContainerStyle={styles.scroll}
        keyboardShouldPersistTaps="handled"
      >
        <Text style={[styles.heading, { color: tokens.textPrimary }]}>找回密码</Text>
        <Text style={[styles.subheading, { color: tokens.textSecondary }]}>
          验证邮箱后即可重置登录密码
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

          <Text style={[styles.label, { color: tokens.textSecondary }]}>6 位验证码</Text>
          <View style={styles.codeRow}>
            <TextInput
              value={code}
              onChangeText={setCode}
              placeholder="6 位数字"
              placeholderTextColor={tokens.textSecondary}
              keyboardType="number-pad"
              maxLength={6}
              style={[
                styles.input,
                styles.codeInput,
                { color: tokens.textPrimary, borderColor: tokens.l1Border },
              ]}
            />
            <Pressable
              onPress={handleSendCode}
              disabled={cooldownSec > 0}
              style={[styles.sendBtn, { borderColor: tokens.l1Border }]}
            >
              <Text style={[styles.sendBtnText, { color: tokens.textAccent }]}>
                {cooldownSec > 0 ? `${cooldownSec}s` : '发送验证码'}
              </Text>
            </Pressable>
          </View>

          <Text style={[styles.label, { color: tokens.textSecondary }]}>新密码</Text>
          <TextInput
            value={newPassword}
            onChangeText={setNewPassword}
            placeholder="至少 8 位新密码"
            placeholderTextColor={tokens.textSecondary}
            secureTextEntry
            style={[styles.input, { color: tokens.textPrimary, borderColor: tokens.l1Border }]}
          />

          {error ? <Text style={styles.error}>{error}</Text> : null}
          {successMsg ? (
            <Text style={[styles.success, { color: tokens.textAccent }]}>{successMsg}</Text>
          ) : null}

          <Pressable onPress={handleReset} style={styles.ctaWrap}>
            <LinearGradient
              colors={tokens.ctaGradient}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={styles.ctaBtn}
            >
              <Text style={styles.ctaText}>重置密码</Text>
            </LinearGradient>
          </Pressable>
        </GlassSurface>

        <Pressable onPress={() => router.back()} style={styles.backBtn}>
          <Text style={[styles.backText, { color: tokens.textSecondary }]}>返回</Text>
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
  codeRow: { flexDirection: 'row', gap: 10 },
  codeInput: { flex: 1 },
  sendBtn: {
    height: 46,
    paddingHorizontal: 14,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendBtnText: { fontSize: 13, fontWeight: '600' },
  error: { color: '#F28B82', fontSize: 13 },
  success: { fontSize: 13 },
  ctaWrap: { height: 48, borderRadius: 24, overflow: 'hidden', marginTop: 6 },
  ctaBtn: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  ctaText: { color: '#260F00', fontSize: 15, fontWeight: '700' },
  backBtn: { alignItems: 'center', paddingVertical: 18 },
  backText: { fontSize: 14 },
});
