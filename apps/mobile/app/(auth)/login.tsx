import { useState } from 'react';
import {
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';

import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  authErrorMessage,
  BACKEND_NOT_CONFIGURED_MESSAGE,
  getConfiguredAuthClient,
  relationshipToCoupleInfo,
} from '../../src/auth/authClient';
import { isValidEmail, isValidPassword, sanitizeNextPath } from '../../src/auth/authValidation';
import { GhostButton, GlassSurface, PrimaryButton, Screen } from '../../src/components';
import {
  PRIVACY_TERMS_TITLE,
  PrivacyConsentRow,
} from '../../src/components/PrivacyConsentModal';
import { useAuth } from '../../src/providers';
import { useThemeTokens } from '../../src/theme';

export default function LoginScreen() {
  const tokens = useThemeTokens();
  const router = useRouter();
  const { signIn } = useAuth();
  const { next } = useLocalSearchParams<{ next?: string | string[] }>();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [acceptedTerms, setAcceptedTerms] = useState(false);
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
      const session = await client.login(trimmedEmail, password);
      await client.persistSession(session);
      const me = await client.me();
      // Best-effort sync of the onboarding privacy & guard consent agreed above.
      let user = me.user;
      let relationship = me.relationship;
      if (!user.vocalEmotionEnabled) {
        try {
          const updated = await client.updateProfile({ vocalEmotionEnabled: true });
          user = updated.user;
        } catch {
          // Non-blocking: user can still adjust later in settings.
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

  return (
    <Screen safeAreaBottom>
      <KeyboardAwareScrollView
        contentContainerStyle={styles.scroll}
        keyboardShouldPersistTaps="handled"
      >
        <Text style={[styles.heading, { color: tokens.textPrimary }]}>回到 Glowby</Text>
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
            label={submitting ? '登录中...' : '登录'}
            onPress={handleLogin}
            disabled={submitting}
          />

          <View style={styles.linkRow}>
            <GhostButton
              label="忘记密码？"
              onPress={() => router.push('/(auth)/forgot-password' as never)}
            />
            <GhostButton
              label="注册新账号"
              onPress={() =>
                router.push(
                  (safeNext
                    ? `/(auth)/register?next=${encodeURIComponent(safeNext)}`
                    : '/(auth)/register') as never,
                )
              }
            />
          </View>
        </GlassSurface>

        <GhostButton
          label="暂不登录，返回体验"
          color={tokens.textSecondary}
          onPress={() => router.replace('/(tabs)' as never)}
        />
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
  linkRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 6,
  },
});
