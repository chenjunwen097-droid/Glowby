import { useState } from 'react';
import { Modal, Pressable, ScrollView, Share, StyleSheet, Text, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import {
  authErrorMessage,
  BACKEND_NOT_CONFIGURED_MESSAGE,
  getConfiguredAuthClient,
} from '../../src/auth/authClient';
import { isValidPassword } from '../../src/auth/authValidation';
import { GlassSurface, Screen } from '../../src/components';
import { evaluateRouteAccess } from '../../src/auth/permissions';
import { useAuth } from '../../src/providers';
import { useThemeTokens } from '../../src/theme';

export default function AccountSecurityScreen() {
  const tokens = useThemeTokens();
  const router = useRouter();
  const { user, tier, requestAccess, signOut } = useAuth();

  // Route guard (#64): guest deep-link must not reach account security.
  const guard = evaluateRouteAccess(tier, '/profile/account');
  if (guard && guard.outcome !== 'allow' && guard.outcome !== 'sandbox') {
    return (
      <Screen safeAreaBottom>
        <View style={styles.container}>
          <Pressable accessibilityRole="button" accessibilityLabel="返回" onPress={() => router.back()} style={styles.backRow}>
            <Text style={[styles.backText, { color: tokens.textAccent }]}>‹ 返回</Text>
          </Pressable>
          <Text style={[styles.heading, { color: tokens.textPrimary }]}>账号与安全</Text>
          <Text style={[styles.gateSub, { color: tokens.textSecondary }]}>{guard.message}</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="去登录"
            onPress={() => requestAccess('profile_edit', '/profile/account')}
            style={[styles.gateBtn, { backgroundColor: tokens.tabBarActiveBg }]}
          >
            <Text style={[styles.gateBtnText, { color: tokens.textAccent }]}>去登录</Text>
          </Pressable>
        </View>
      </Screen>
    );
  }

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [deletePassword, setDeletePassword] = useState('');
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const clientOrError = () => {
    const client = getConfiguredAuthClient();
    if (!client) setError(BACKEND_NOT_CONFIGURED_MESSAGE);
    return client;
  };

  const handleChangePassword = async () => {
    if (!isValidPassword(newPassword)) {
      setError('新密码至少需要 8 位字符');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('两次输入的新密码不一致');
      return;
    }
    const client = clientOrError();
    if (!client) return;
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const session = await client.changePassword(currentPassword, newPassword);
      await client.persistSession(session);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setNotice('密码已修改，其他设备上的登录已失效。');
    } catch (err) {
      setError(authErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleExport = async () => {
    const client = clientOrError();
    if (!client) return;
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const data = await client.exportAccount();
      await Share.share({
        title: 'TimeMate 我的数据导出',
        message: JSON.stringify(data, null, 2),
      });
      setNotice('数据已导出，可通过系统分享保存。');
    } catch (err) {
      setError(authErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteAccount = async () => {
    const client = clientOrError();
    if (!client) return;
    setError(null);
    setBusy(true);
    try {
      await client.deleteAccount(deletePassword);
      setConfirmDeleteOpen(false);
      await signOut();
      router.replace('/(tabs)/profile' as never);
    } catch (err) {
      setConfirmDeleteOpen(false);
      setError(
        `${authErrorMessage(err)}（配对中或解绑冷静期内不能注销，请先解除配对并等待冷静期结束）`,
      );
    } finally {
      setBusy(false);
    }
  };

  const inputStyle = [styles.input, { color: tokens.textPrimary, borderColor: tokens.l1Border }];

  return (
    <Screen safeAreaBottom>
      <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
        <Pressable accessibilityRole="button" accessibilityLabel="返回" onPress={() => router.back()} style={styles.backRow}>
          <Text style={[styles.backText, { color: tokens.textAccent }]}>‹ 返回</Text>
        </Pressable>

        <Text style={[styles.heading, { color: tokens.textPrimary }]}>账号与安全</Text>

        <GlassSurface level="L1" contentStyle={styles.card}>
          <View style={styles.rowLast}>
            <Text style={[styles.label, { color: tokens.textSecondary }]}>绑定邮箱</Text>
            <Text style={[styles.value, { color: tokens.textPrimary }]}>
              {user?.email ?? '未登录'}
            </Text>
          </View>
        </GlassSurface>

        {user ? (
          <>
            <GlassSurface level="L1" contentStyle={styles.section}>
              <Text style={[styles.sectionTitle, { color: tokens.textPrimary }]}>修改密码</Text>
              <TextInput
                value={currentPassword}
                onChangeText={setCurrentPassword}
                placeholder="当前密码"
                placeholderTextColor={tokens.textSecondary}
                secureTextEntry
                autoComplete="current-password"
                style={inputStyle}
              />
              <TextInput
                value={newPassword}
                onChangeText={setNewPassword}
                placeholder="新密码（至少 8 位）"
                placeholderTextColor={tokens.textSecondary}
                secureTextEntry
                autoComplete="new-password"
                style={inputStyle}
              />
              <TextInput
                value={confirmPassword}
                onChangeText={setConfirmPassword}
                placeholder="再次输入新密码"
                placeholderTextColor={tokens.textSecondary}
                secureTextEntry
                autoComplete="new-password"
                style={inputStyle}
              />
              <Pressable
                onPress={() => void handleChangePassword()}
                disabled={busy}
                style={[styles.actionBtn, { borderColor: tokens.l1Border }]}
              >
                <Text style={[styles.actionText, { color: tokens.textAccent }]}>
                  {busy ? '处理中...' : '确认修改密码'}
                </Text>
              </Pressable>
              <Pressable onPress={() => router.push('/(auth)/forgot-password' as never)}>
                <Text style={[styles.linkText, { color: tokens.textSecondary }]}>
                  忘了当前密码？用邮箱验证码重置 ›
                </Text>
              </Pressable>
            </GlassSurface>

            <GlassSurface level="L1" contentStyle={styles.section}>
              <Text style={[styles.sectionTitle, { color: tokens.textPrimary }]}>我的数据</Text>
              <Text style={[styles.hint, { color: tokens.textSecondary }]}>
                导出你的账号资料、消息、麦麦对话与状态卡记录（JSON）。
              </Text>
              <Pressable
                onPress={() => void handleExport()}
                disabled={busy}
                style={[styles.actionBtn, { borderColor: tokens.l1Border }]}
              >
                <Text style={[styles.actionText, { color: tokens.textAccent }]}>
                  {busy ? '处理中...' : '导出我的数据'}
                </Text>
              </Pressable>
            </GlassSurface>

            <GlassSurface level="L1" contentStyle={styles.section}>
              <Text style={[styles.sectionTitle, styles.dangerText]}>注销账号</Text>
              <Text style={[styles.hint, { color: tokens.textSecondary }]}>
                注销后账号资料将被清除且不可恢复。配对中或解绑冷静期内不能注销。
              </Text>
              <TextInput
                value={deletePassword}
                onChangeText={setDeletePassword}
                placeholder="输入当前密码以确认注销"
                placeholderTextColor={tokens.textSecondary}
                secureTextEntry
                autoComplete="current-password"
                style={inputStyle}
              />
              <Pressable
                onPress={() => {
                  if (!deletePassword) {
                    setError('请先输入当前密码');
                    return;
                  }
                  setError(null);
                  setConfirmDeleteOpen(true);
                }}
                disabled={busy}
                style={[styles.actionBtn, { borderColor: '#F28B82' }]}
              >
                <Text style={styles.dangerText}>注销账号</Text>
              </Pressable>
            </GlassSurface>
          </>
        ) : null}

        {notice ? <Text style={[styles.notice, { color: tokens.textAccent }]}>{notice}</Text> : null}
        {error ? <Text style={styles.error}>{error}</Text> : null}

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="退出登录"
          onPress={async () => {
            await signOut();
            router.replace('/(tabs)/profile' as never);
          }}
          style={[styles.signOutBtn, { borderColor: tokens.l1Border }]}
        >
          <Text style={[styles.signOutText, { color: tokens.textPrimary }]}>退出登录</Text>
        </Pressable>
      </ScrollView>

      <Modal
        transparent
        animationType="fade"
        visible={confirmDeleteOpen}
        onRequestClose={() => setConfirmDeleteOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <GlassSurface
            level="L2"
            opaque
            borderRadius={24}
            style={styles.modalOuter}
            contentStyle={styles.modalCard}
          >
            <Text style={[styles.modalTitle, { color: tokens.textPrimary }]}>
              二次确认：注销账号？
            </Text>
            <Text style={[styles.hint, { color: tokens.textSecondary }]}>
              这是不可恢复的操作：账号将被注销，登录状态立即失效。如需保留数据，请先导出。
            </Text>
            <View style={styles.modalActions}>
              <Pressable
                onPress={() => setConfirmDeleteOpen(false)}
                disabled={busy}
                style={[styles.modalBtn, { borderColor: tokens.l1Border }]}
              >
                <Text style={{ color: tokens.textSecondary }}>取消</Text>
              </Pressable>
              <Pressable
                onPress={() => void handleDeleteAccount()}
                disabled={busy}
                style={[styles.modalBtn, { borderColor: '#F28B82' }]}
              >
                <Text style={styles.dangerText}>{busy ? '注销中...' : '确认注销'}</Text>
              </Pressable>
            </View>
          </GlassSurface>
        </View>
      </Modal>
    </Screen>
  );
}

const styles = StyleSheet.create({
  container: { paddingHorizontal: 20, paddingTop: 16, paddingBottom: 40, gap: 16 },
  backRow: { alignSelf: 'flex-start', paddingVertical: 6 },
  backText: { fontSize: 15, fontWeight: '600' },
  heading: { fontSize: 24, fontWeight: '700' },
  card: { paddingHorizontal: 18 },
  section: { padding: 18, gap: 12 },
  sectionTitle: { fontSize: 16, fontWeight: '700' },
  rowLast: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 16,
  },
  label: { fontSize: 14, fontWeight: '500' },
  value: { fontSize: 14 },
  hint: { fontSize: 13, lineHeight: 19 },
  input: {
    height: 46,
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 14,
    fontSize: 15,
  },
  actionBtn: {
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionText: { fontSize: 14, fontWeight: '600' },
  linkText: { fontSize: 13, fontWeight: '500' },
  notice: { fontSize: 13, fontWeight: '600' },
  error: { color: '#F28B82', fontSize: 13, lineHeight: 19 },
  dangerText: { color: '#F28B82', fontSize: 14, fontWeight: '600' },
  signOutBtn: {
    height: 46,
    borderRadius: 23,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 8,
  },
  signOutText: { fontSize: 14, fontWeight: '600' },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(10,6,3,0.65)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  modalOuter: { width: '100%', maxWidth: 340 },
  modalCard: { padding: 22, gap: 12 },
  modalTitle: { fontSize: 17, fontWeight: '700' },
  modalActions: { flexDirection: 'row', gap: 10, marginTop: 6 },
  modalBtn: {
    flex: 1,
    height: 42,
    borderRadius: 21,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  gateSub: { fontSize: 14, lineHeight: 21 },
  gateBtn: { height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center' },
  gateBtnText: { fontSize: 15, fontWeight: '700' },
});
