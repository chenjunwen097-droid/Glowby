import { useEffect, useState } from 'react';
import {
  StyleSheet,
  Text,
  TextInput,
} from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';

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
import { GhostButton, GlassSurface, PrimaryButton, Screen } from '../../src/components';
import {
  PRIVACY_TERMS_TITLE,
  PrivacyConsentRow,
} from '../../src/components/PrivacyConsentModal';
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
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [codeSent, setCodeSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [cooldownSec, setCooldownSec] = useState(0);

  useEffect(() => {
    if (cooldownSec <= 0) return;
    const timer = setTimeout(() => setCooldownSec((v) => Math.max(0, v - 1)), 1000);
    return () => clearTimeout(timer);
  }, [cooldownSec]);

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
    if (!acceptedTerms) {
      setError(`请先阅读并同意${PRIVACY_TERMS_TITLE}`);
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
        setCooldownSec(60);
        setNotice('验证码已发送到邮箱，15 分钟内有效。若该邮箱已注册，将不会收到验证码，请直接登录或使用忘记密码。');
        return;
      }
      if (!isValidVerificationCode(code)) {
        setError('请输入邮箱收到的 6 位验证码');
        return;
      }
      const session = await client.verify(trimmedEmail, code.trim());
      await client.persistSession(session);
      const me = await client.me();
      let user = me.user;
      let relationship = me.relationship;
      if (!user.vocalEmotionEnabled) {
        try {
          const updated = await client.updateProfile({ vocalEmotionEnabled: true });
          user = updated.user;
        } catch {
          // Non-blocking.
        }
      }
      if (relationship && !relationship.monitoringConsentAt) {
        try {
          relationship = await client.setMonitoringConsent(true);
        } catch {
          // Non-blocking.
        }
      }
      await signIn(
        user,
        session.tokens,
        relationship ? relationshipToCoupleInfo(relationship) : null,
      );
      router.replace((safeNext ?? '/(tabs)') as never);
    } catch (err) {
      setError(authErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleResend = async () => {
    if (cooldownSec > 0 || submitting) return;
    const client = getConfiguredAuthClient();
    if (!client) {
      setError(BACKEND_NOT_CONFIGURED_MESSAGE);
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      await client.register(email.trim(), password, nickname.trim());
      setCooldownSec(60);
      setNotice('验证码已重新发送。若一直收不到，该邮箱可能已注册，请直接登录或使用忘记密码。');
    } catch (err) {
      setError(authErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleRestart = () => {
    setCodeSent(false);
    setCode('');
    setError(null);
    setNotice(null);
    setCooldownSec(0);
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
            editable={!codeSent}
            placeholder="怎么称呼你"
            placeholderTextColor={tokens.textSecondary}
            style={[styles.input, { color: tokens.textPrimary, borderColor: tokens.l1Border }]}
          />

          <Text style={[styles.label, { color: tokens.textSecondary }]}>邮箱</Text>
          <TextInput
            value={email}
            onChangeText={setEmail}
            editable={!codeSent}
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
            editable={!codeSent}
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

          {notice ? (
            <Text style={[styles.notice, { color: tokens.textSecondary }]}>{notice}</Text>
          ) : null}
          {codeSent ? (
            <>
              <GhostButton
                align="flex-start"
                label={cooldownSec > 0 ? `重新发送验证码（${cooldownSec}s）` : '重新发送验证码'}
                onPress={() => void handleResend()}
                disabled={cooldownSec > 0 || submitting}
              />
              <GhostButton
                align="flex-start"
                label="邮箱填错了？换邮箱重新填写"
                color={tokens.textSecondary}
                onPress={handleRestart}
              />
              <GhostButton
                align="flex-start"
                label="已注册但忘了密码？去找回密码"
                color={tokens.textSecondary}
                onPress={() => router.replace('/(auth)/forgot-password' as never)}
              />
            </>
          ) : null}
          <PrivacyConsentRow
            accepted={acceptedTerms}
            onToggle={(next) => {
              setAcceptedTerms(next);
              if (next && error?.includes(PRIVACY_TERMS_TITLE)) setError(null);
            }}
            disabled={submitting}
          />

          {error ? <Text style={[styles.error, { color: tokens.danger }]}>{error}</Text> : null}

          <PrimaryButton
            label={submitting ? '处理中...' : codeSent ? '验证并登录' : '发送验证码'}
            onPress={handleRegister}
            disabled={submitting}
          />
        </GlassSurface>

        <GhostButton label="已有账号？返回登录" onPress={() => router.back()} />
      </KeyboardAwareScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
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
  error: { fontSize: 13 },
  notice: { fontSize: 13, lineHeight: 19 },
});
