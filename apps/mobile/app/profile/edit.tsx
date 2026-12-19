import { useEffect, useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import * as ImagePicker from 'expo-image-picker';
import { useRouter } from 'expo-router';
import {
  authErrorMessage,
  BACKEND_NOT_CONFIGURED_MESSAGE,
  getConfiguredAuthClient,
} from '../../src/auth/authClient';
import { getProfileAvatarLetter, isValidNickname } from '../../src/auth/authValidation';
import { evaluateRouteAccess } from '../../src/auth/permissions';
import {
  BackButton,
  GlassSurface,
  PrimaryButton,
  Screen,
  SecondaryButton,
} from '../../src/components';
import { useAuth } from '../../src/providers';
import { useThemeTokens } from '../../src/theme';

type Gender = 'female' | 'male' | 'other' | null;

const GENDER_OPTIONS: { value: Gender; label: string }[] = [
  { value: 'female', label: '女' },
  { value: 'male', label: '男' },
  { value: 'other', label: '其他' },
  { value: null, label: '不填写' },
];

export default function ProfileEditScreen() {
  const tokens = useThemeTokens();
  const router = useRouter();
  const { user, tier, requestAccess, updateProfile } = useAuth();
  const [nickname, setNickname] = useState(user?.nickname ?? '');
  const [gender, setGender] = useState<Gender>(user?.gender ?? null);
  const [avatarUrl, setAvatarUrl] = useState<string | null>(user?.avatarUrl ?? null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);

  // Echo the stored avatar: avatar_key needs a short-lived presigned URL.
  useEffect(() => {
    if (!user?.avatarKey || avatarUrl) return;
    const client = getConfiguredAuthClient();
    if (!client) return;
    let cancelled = false;
    client
      .fetchAvatarUrl()
      .then((url) => {
        if (!cancelled && url) {
          setAvatarUrl(url);
          updateProfile({ avatarUrl: url });
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.avatarKey]);

  const handlePickAvatar = async () => {
    const client = getConfiguredAuthClient();
    if (!client) {
      setError(BACKEND_NOT_CONFIGURED_MESSAGE);
      return;
    }
    setError(null);
    setNotice(null);
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        quality: 0.85,
        allowsEditing: true,
        aspect: [1, 1],
      });
      if (result.canceled || !result.assets[0]?.uri) return;
      const uri = result.assets[0].uri;
      setUploading(true);
      const updated = await client.uploadAvatar(uri);
      const url = (await client.fetchAvatarUrl().catch(() => null)) ?? uri;
      setAvatarUrl(url);
      updateProfile({ avatarUrl: url, avatarKey: updated.user.avatarKey ?? null });
      setNotice('头像已上传。');
    } catch (err) {
      setError(authErrorMessage(err));
    } finally {
      setUploading(false);
    }
  };

  const handleRemoveAvatar = async () => {
    const client = getConfiguredAuthClient();
    if (!client) {
      setError(BACKEND_NOT_CONFIGURED_MESSAGE);
      return;
    }
    setError(null);
    setUploading(true);
    try {
      await client.updateProfile({ avatarKey: null });
      setAvatarUrl(null);
      updateProfile({ avatarUrl: null, avatarKey: null });
      setNotice('已恢复默认头像。');
    } catch (err) {
      setError(authErrorMessage(err));
    } finally {
      setUploading(false);
    }
  };

  // Route guard (#64): guest deep-link must not reach profile editing.
  const guard = evaluateRouteAccess(tier, '/profile/edit');
  if (guard && guard.outcome !== 'allow' && guard.outcome !== 'sandbox') {
    return (
      <Screen safeAreaBottom>
        <View style={styles.container}>
          <BackButton onPress={() => router.back()} />
          <Text style={[styles.heading, { color: tokens.textPrimary }]}>编辑个人资料</Text>
          <Text style={[styles.gateSub, { color: tokens.textSecondary }]}>{guard.message}</Text>
          <PrimaryButton
            label="去登录"
            onPress={() => requestAccess('profile_edit', '/profile/edit')}
          />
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
      const updated = await client.updateProfile({ nickname: trimmed, gender });
      updateProfile({ nickname: updated.user.nickname, gender: updated.user.gender ?? null });
      router.back();
    } catch (err) {
      setError(authErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Screen safeAreaBottom>
      <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
        <BackButton onPress={() => router.back()} />

        <Text style={[styles.heading, { color: tokens.textPrimary }]}>编辑个人资料</Text>

        <GlassSurface level="L2" contentStyle={styles.card}>
          <View style={styles.avatarRow}>
            {avatarUrl ? (
              <Image source={{ uri: avatarUrl }} style={styles.avatarImage} />
            ) : (
              <View style={[styles.avatarBadge, { backgroundColor: tokens.tabBarActiveBg }]}>
                <Text style={[styles.avatarLetter, { color: tokens.textAccent }]}>
                  {getProfileAvatarLetter(user)}
                </Text>
              </View>
            )}
            <View style={styles.avatarActions}>
              <SecondaryButton
                compact
                label={uploading ? '上传中...' : '上传头像'}
                onPress={() => void handlePickAvatar()}
                disabled={uploading}
              />
              {avatarUrl || user?.avatarKey ? (
                <SecondaryButton
                  compact
                  label="恢复默认"
                  onPress={() => void handleRemoveAvatar()}
                  disabled={uploading}
                />
              ) : null}
            </View>
          </View>

          <Text style={[styles.label, { color: tokens.textSecondary }]}>昵称</Text>
          <TextInput
            accessibilityLabel="昵称输入框"
            value={nickname}
            onChangeText={setNickname}
            placeholder="输入 1–24 字昵称"
            placeholderTextColor={tokens.textSecondary}
            style={[styles.input, { color: tokens.textPrimary, borderColor: tokens.l1Border }]}
          />

          <Text style={[styles.label, { color: tokens.textSecondary }]}>性别（可选）</Text>
          <View style={styles.genderRow}>
            {GENDER_OPTIONS.map((option) => {
              const selected = gender === option.value;
              return (
                <Pressable
                  key={option.label}
                  onPress={() => setGender(option.value)}
                  style={[
                    styles.genderChip,
                    {
                      borderColor: selected ? tokens.textAccent : tokens.l1Border,
                      backgroundColor: selected ? tokens.tabBarActiveBg : 'transparent',
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.genderChipText,
                      { color: selected ? tokens.textAccent : tokens.textSecondary },
                    ]}
                  >
                    {option.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {notice ? <Text style={[styles.notice, { color: tokens.textAccent }]}>{notice}</Text> : null}
          {error ? <Text style={[styles.error, { color: tokens.danger }]}>{error}</Text> : null}

          <PrimaryButton
            label={saving ? '保存中...' : '保存修改'}
            accessibilityLabel="保存修改"
            onPress={() => void handleSave()}
            disabled={saving}
          />
        </GlassSurface>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  container: { paddingHorizontal: 20, paddingTop: 16, paddingBottom: 40, gap: 16 },
  backRow: { alignSelf: 'flex-start', paddingVertical: 6 },
  backText: { fontSize: 15, fontWeight: '600' },
  heading: { fontSize: 24, fontWeight: '700' },
  card: { padding: 20, gap: 12 },
  avatarRow: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  avatarImage: { width: 72, height: 72, borderRadius: 36 },
  avatarBadge: {
    width: 72,
    height: 72,
    borderRadius: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarLetter: { fontSize: 28, fontWeight: '700' },
  avatarActions: { gap: 8 },
  secondaryBtn: {
    height: 38,
    paddingHorizontal: 16,
    borderRadius: 19,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryBtnText: { fontSize: 13, fontWeight: '600' },
  label: { fontSize: 13, fontWeight: '500' },
  input: {
    height: 46,
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 14,
    fontSize: 15,
  },
  genderRow: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  genderChip: {
    height: 36,
    paddingHorizontal: 16,
    borderRadius: 18,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  genderChipText: { fontSize: 13, fontWeight: '600' },
  notice: { fontSize: 13, fontWeight: '600' },
  error: { fontSize: 13 },
  ctaWrap: { height: 48, borderRadius: 24, overflow: 'hidden', marginTop: 6 },
  ctaBtn: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  ctaText: { color: '#260F00', fontSize: 15, fontWeight: '700' },
  gateSub: { fontSize: 14, lineHeight: 21 },
  gateBtn: { height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center' },
  gateBtnText: { fontSize: 15, fontWeight: '700' },
});
