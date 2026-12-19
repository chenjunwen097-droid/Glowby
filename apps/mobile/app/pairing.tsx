import { useCallback, useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, Share, StyleSheet, Text, TextInput, View } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { LinearGradient } from 'expo-linear-gradient';
import { useFocusEffect, useRouter } from 'expo-router';
import {
  authErrorMessage,
  BACKEND_NOT_CONFIGURED_MESSAGE,
  getConfiguredAuthClient,
  relationshipToCoupleInfo,
} from '../src/auth/authClient';
import { isValidInviteCode } from '../src/auth/authValidation';
import { GlassSurface, Screen } from '../src/components';
import { useAuth } from '../src/providers';
import { canBindNewPartner, getCooldownRemainingDays } from '../src/state/pairing';
import { useThemeTokens } from '../src/theme';

export default function PairingScreen() {
  const tokens = useThemeTokens();
  const router = useRouter();
  const { user, tier, couple, setCouple, refreshRelationship } = useAuth();

  const [myInviteCode, setMyInviteCode] = useState<string | null>(null);
  const [myInviteExpiresAt, setMyInviteExpiresAt] = useState<string | null>(null);
  const [partnerCode, setPartnerCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmUnbindOpen, setConfirmUnbindOpen] = useState(false);
  const [confirmEarlyReleaseOpen, setConfirmEarlyReleaseOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const cooldown = couple?.cooldown ?? null;
  const bindCheck = canBindNewPartner(cooldown);

  const inviteStorageKey = user ? `timemate.invite.${user.id}` : null;
  const persistInvite = useCallback(
    async (code: string | null, expiresAt: string | null) => {
      if (!inviteStorageKey) return;
      try {
        if (code) {
          await SecureStore.setItemAsync(inviteStorageKey, JSON.stringify({ code, expiresAt }));
        } else {
          await SecureStore.deleteItemAsync(inviteStorageKey);
        }
      } catch {}
    },
    [inviteStorageKey],
  );
  const clearInvite = useCallback(() => {
    setMyInviteCode(null);
    setMyInviteExpiresAt(null);
    void persistInvite(null, null);
  }, [persistInvite]);

  // Restore a previously generated invite (leaving the page / restarting no
  // longer loses it) and confirm with the backend it is still the active one;
  // regenerating would invalidate the code already sent to the partner.
  const restoreInvite = useCallback(async () => {
    if (!inviteStorageKey || couple) return;
    try {
      const raw = await SecureStore.getItemAsync(inviteStorageKey);
      if (!raw) return;
      const saved = JSON.parse(raw) as { code?: string; expiresAt?: string | null };
      if (!saved.code || (saved.expiresAt && Date.parse(saved.expiresAt) <= Date.now())) {
        clearInvite();
        return;
      }
      const client = getConfiguredAuthClient();
      if (client) {
        const active = await client.getActiveInvite().catch(() => null);
        if (active && !active.active) {
          clearInvite();
          return;
        }
        if (active?.expiresAt) saved.expiresAt = active.expiresAt;
      }
      setMyInviteCode(saved.code);
      setMyInviteExpiresAt(saved.expiresAt ?? null);
    } catch {}
  }, [inviteStorageKey, couple, clearInvite]);

  // Sync latest relationship state whenever the screen gains focus.
  useFocusEffect(
    useCallback(() => {
      if (tier === 'guest') return;
      void refreshRelationship();
      void restoreInvite();
    }, [tier, refreshRelationship, restoreInvite]),
  );

  // Poll GET /api/v1/me while an invite code is waiting for the partner to join.
  useEffect(() => {
    if (tier === 'guest' || !myInviteCode || couple) {
      return;
    }
    const timer = setInterval(() => {
      void refreshRelationship().then((nextCouple) => {
        if (nextCouple && nextCouple.cooldown.status !== 'released') {
          clearInvite();
          setNotice('已成功与伴侣配对！');
        }
      });
    }, 3000);
    return () => clearInterval(timer);
  }, [tier, myInviteCode, couple, refreshRelationship, clearInvite]);

  if (tier === 'guest') {
    return (
      <Screen safeAreaBottom>
        <View style={styles.scroll}>
          <Pressable onPress={() => router.back()} style={styles.backRow}>
            <Text style={[styles.backText, { color: tokens.textAccent }]}>‹ 返回</Text>
          </Pressable>
          <GlassSurface level="L2" contentStyle={styles.card}>
            <Text style={[styles.cardTitle, { color: tokens.textPrimary }]}>登录后即可伴侣配对</Text>
            <Text style={[styles.hint, { color: tokens.textSecondary }]}>
              访客模式下暂不支持生成或绑定 6 位邀请码。
            </Text>
            <Pressable
              onPress={() => router.replace('/(auth)/login?next=%2Fpairing' as never)}
              style={styles.ctaWrap}
            >
              <LinearGradient
                colors={tokens.ctaGradient}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={styles.ctaBtn}
              >
                <Text style={styles.ctaText}>去登录</Text>
              </LinearGradient>
            </Pressable>
          </GlassSurface>
        </View>
      </Screen>
    );
  }

  const runPairingAction = async (
    action: (client: NonNullable<ReturnType<typeof getConfiguredAuthClient>>) => Promise<void>,
  ) => {
    const client = getConfiguredAuthClient();
    if (!client) {
      setError(BACKEND_NOT_CONFIGURED_MESSAGE);
      return;
    }
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      await action(client);
    } catch (err) {
      setError(authErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleGenerateInvite = () =>
    runPairingAction(async (client) => {
      const { code, expiresAt } = await client.createInvite();
      setMyInviteCode(code);
      setMyInviteExpiresAt(expiresAt);
      await persistInvite(code, expiresAt);
    });

  const handleConfirmPair = (confirmReleaseCoupleId?: string) => {
    if (!confirmReleaseCoupleId && !bindCheck.allowed) {
      setError('当前处于关系绑定或冷静期中，请先释放原关系');
      return;
    }
    if (!isValidInviteCode(partnerCode)) {
      setError('请输入有效的 6 位数字邀请码');
      return;
    }
    void runPairingAction(async (client) => {
      const relationship = await client.joinCouple(partnerCode.trim(), confirmReleaseCoupleId);
      setCouple(relationshipToCoupleInfo(relationship, null));
      setPartnerCode('');
      clearInvite();
      setConfirmEarlyReleaseOpen(false);
      setNotice('已成功与伴侣配对！');
    });
  };

  const handleOpenEarlyReleaseConfirm = () => {
    if (!isValidInviteCode(partnerCode)) {
      setError('请先输入新伴侣的有效 6 位数字邀请码');
      return;
    }
    setError(null);
    setConfirmEarlyReleaseOpen(true);
  };

  const handleInitiateUnbind = () => {
    if (!couple || !user) return;
    void runPairingAction(async (client) => {
      const relationship = await client.unlinkCouple();
      setCouple(relationshipToCoupleInfo(relationship, couple));
      setConfirmUnbindOpen(false);
    });
  };

  const handleRestoreRelation = () => {
    if (!couple) return;
    void runPairingAction(async (client) => {
      const relationship = await client.restoreCouple();
      setCouple(relationshipToCoupleInfo(relationship, couple));
      if (relationship.unlinkedAt) {
        setError('已记录你的撤回同意，等待对方也同意后恢复关系');
      }
    });
  };

  return (
    <Screen safeAreaBottom>
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <Pressable onPress={() => router.back()} style={styles.backRow}>
          <Text style={[styles.backText, { color: tokens.textAccent }]}>‹ 返回</Text>
        </Pressable>

        <Text style={[styles.heading, { color: tokens.textPrimary }]}>伴侣配对与冷静期</Text>

        {!couple || cooldown?.status === 'released' ? (
          <GlassSurface level="L2" contentStyle={styles.card}>
            <Text style={[styles.cardTitle, { color: tokens.textPrimary }]}>邀请 TA 加入 TimeMate</Text>
            <Pressable
              onPress={() => void handleGenerateInvite()}
              disabled={busy}
              style={[styles.secondaryBtn, { borderColor: tokens.l1Border }]}
            >
              <Text style={[styles.secondaryBtnText, { color: tokens.textAccent }]}>
                生成我的 6 位邀请码
              </Text>
            </Pressable>
            {myInviteCode ? (
              <View style={styles.codeBox}>
                <Text style={[styles.generatedCode, { color: tokens.textPrimary }]}>
                  {myInviteCode}
                </Text>
                <Text style={[styles.hint, { color: tokens.textSecondary }]}>
                  24 小时内有效，单次使用
                  {myInviteExpiresAt
                    ? ` · 有效期至 ${new Date(myInviteExpiresAt).toLocaleString('zh-CN')}`
                    : ''}
                </Text>
                <Pressable
                  onPress={() =>
                    void Share.share({
                      title: 'TimeMate 邀请码',
                      message: `来 TimeMate 和我配对吧，我的 6 位邀请码是 ${myInviteCode}（24 小时内有效，单次使用）`,
                    }).catch(() => {})
                  }
                  style={[styles.secondaryBtn, { borderColor: tokens.l1Border, paddingHorizontal: 20 }]}
                >
                  <Text style={[styles.secondaryBtnText, { color: tokens.textAccent }]}>
                    分享邀请码
                  </Text>
                </Pressable>
              </View>
            ) : null}

            <Text style={[styles.label, { color: tokens.textSecondary }]}>输入 TA 的 6 位邀请码</Text>
            <TextInput
              value={partnerCode}
              onChangeText={setPartnerCode}
              placeholder="6 位数字邀请码"
              placeholderTextColor={tokens.textSecondary}
              keyboardType="number-pad"
              maxLength={6}
              style={[styles.input, { color: tokens.textPrimary, borderColor: tokens.l1Border }]}
            />
            {error ? <Text style={styles.error}>{error}</Text> : null}

            <Pressable onPress={() => handleConfirmPair()} disabled={busy} style={styles.ctaWrap}>
              <LinearGradient
                colors={tokens.ctaGradient}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={styles.ctaBtn}
              >
                <Text style={styles.ctaText}>确认配对</Text>
              </LinearGradient>
            </Pressable>
          </GlassSurface>
        ) : cooldown?.status === 'cooling_down' ? (
          <GlassSurface level="L2" contentStyle={styles.card}>
            <Text style={[styles.cardTitle, { color: tokens.textPrimary }]}>
              30 天解绑冷静期（剩余 {getCooldownRemainingDays(cooldown)} 天）
            </Text>
            <Text style={[styles.hint, { color: tokens.textSecondary }]}>
              双人空间当前处于只读冻结宽限期。双方均同意可撤回恢复；若需提前与新人配对，必须先确认提前结束冷静期并释放原关系。
            </Text>

            {error ? <Text style={styles.error}>{error}</Text> : null}

            <Pressable onPress={handleRestoreRelation} disabled={busy} style={styles.ctaWrap}>
              <LinearGradient
                colors={tokens.ctaGradient}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={styles.ctaBtn}
              >
                <Text style={styles.ctaText}>我同意撤回解绑</Text>
              </LinearGradient>
            </Pressable>

            <Text style={[styles.label, { color: tokens.textSecondary }]}>
              与新人配对（将提前释放原关系）
            </Text>
            <TextInput
              value={partnerCode}
              onChangeText={setPartnerCode}
              placeholder="新伴侣的 6 位邀请码"
              placeholderTextColor={tokens.textSecondary}
              keyboardType="number-pad"
              maxLength={6}
              style={[styles.input, { color: tokens.textPrimary, borderColor: tokens.l1Border }]}
            />
            <Pressable
              onPress={handleOpenEarlyReleaseConfirm}
              disabled={busy}
              style={[styles.dangerBtn, { borderColor: '#F28B82' }]}
            >
              <Text style={styles.dangerText}>提前结束冷静期并与新人配对</Text>
            </Pressable>
            <Pressable
              onPress={() => void refreshRelationship()}
              disabled={busy}
              style={[styles.secondaryBtn, { borderColor: tokens.l1Border }]}
            >
              <Text style={[styles.secondaryBtnText, { color: tokens.textAccent }]}>刷新状态</Text>
            </Pressable>
          </GlassSurface>
        ) : (
          <GlassSurface level="L2" contentStyle={styles.card}>
            <Text style={[styles.cardTitle, { color: tokens.textPrimary }]}>
              当前伴侣：{couple.partnerNickname}
            </Text>
            {notice ? <Text style={[styles.notice, { color: tokens.textAccent }]}>{notice}</Text> : null}
            <Text style={[styles.hint, { color: tokens.textSecondary }]}>
              发起解绑后将进入 30 天解绑冷静期，期间双人空间只读冻结，双方同意可撤回。
            </Text>
            <Pressable
              onPress={() => {
                setError(null);
                setConfirmUnbindOpen(true);
              }}
              style={[styles.dangerBtn, { borderColor: '#F28B82' }]}
            >
              <Text style={styles.dangerText}>解除伴侣绑定</Text>
            </Pressable>
          </GlassSurface>
        )}
      </ScrollView>

      {/* Opaque Confirmation Modal: Initiate Unbind */}
      <Modal
        transparent
        animationType="fade"
        visible={confirmUnbindOpen}
        onRequestClose={() => setConfirmUnbindOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <GlassSurface level="L2" opaque borderRadius={24} style={styles.modalOuter} contentStyle={styles.modalCard}>
            <Text style={[styles.modalTitle, { color: tokens.textPrimary }]}>确认解除伴侣绑定？</Text>
            <Text style={[styles.hint, { color: tokens.textSecondary }]}>
              进入 30 天解绑冷静期后，双人空间将变为只读；满 30 天后共享数据将被清理。
            </Text>
            {error ? <Text style={styles.error}>{error}</Text> : null}
            <View style={styles.modalActions}>
              <Pressable
                onPress={() => setConfirmUnbindOpen(false)}
                disabled={busy}
                style={[styles.modalBtn, { borderColor: tokens.l1Border }]}
              >
                <Text style={{ color: tokens.textSecondary }}>取消</Text>
              </Pressable>
              <Pressable
                onPress={handleInitiateUnbind}
                disabled={busy}
                style={[styles.modalBtn, { borderColor: '#F28B82' }]}
              >
                <Text style={styles.dangerText}>{busy ? '处理中...' : '确认解绑'}</Text>
              </Pressable>
            </View>
          </GlassSurface>
        </View>
      </Modal>

      {/* Opaque Double-Confirmation Modal: Early Cooldown Release */}
      <Modal
        transparent
        animationType="fade"
        visible={confirmEarlyReleaseOpen}
        onRequestClose={() => setConfirmEarlyReleaseOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <GlassSurface level="L2" opaque borderRadius={24} style={styles.modalOuter} contentStyle={styles.modalCard}>
            <Text style={[styles.modalTitle, { color: tokens.textPrimary }]}>
              二次确认：提前结束冷静期？
            </Text>
            <Text style={[styles.hint, { color: tokens.textSecondary }]}>
              提前释放原关系后不可撤回，将使用你输入的新邀请码立即配对。
            </Text>
            {error ? <Text style={styles.error}>{error}</Text> : null}
            <View style={styles.modalActions}>
              <Pressable
                onPress={() => setConfirmEarlyReleaseOpen(false)}
                disabled={busy}
                style={[styles.modalBtn, { borderColor: tokens.l1Border }]}
              >
                <Text style={{ color: tokens.textSecondary }}>再想想</Text>
              </Pressable>
              <Pressable
                onPress={() => couple && handleConfirmPair(couple.id)}
                disabled={busy}
                style={[styles.modalBtn, { borderColor: '#F28B82' }]}
              >
                <Text style={styles.dangerText}>{busy ? '处理中...' : '确认释放并配对'}</Text>
              </Pressable>
            </View>
          </GlassSurface>
        </View>
      </Modal>
    </Screen>
  );
}

const styles = StyleSheet.create({
  scroll: { paddingHorizontal: 20, paddingTop: 16, paddingBottom: 40, gap: 16 },
  backRow: { alignSelf: 'flex-start', paddingVertical: 6 },
  backText: { fontSize: 15, fontWeight: '600' },
  heading: { fontSize: 24, fontWeight: '700' },
  card: { padding: 20, gap: 12 },
  cardTitle: { fontSize: 17, fontWeight: '700' },
  label: { fontSize: 13, fontWeight: '500', marginTop: 4 },
  hint: { fontSize: 13, lineHeight: 19 },
  secondaryBtn: {
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryBtnText: { fontSize: 14, fontWeight: '600' },
  codeBox: { alignItems: 'center', paddingVertical: 8, gap: 4 },
  generatedCode: { fontSize: 28, fontWeight: '700', letterSpacing: 6 },
  input: {
    height: 46,
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 14,
    fontSize: 15,
  },
  error: { color: '#F28B82', fontSize: 13 },
  notice: { fontSize: 13, fontWeight: '600' },
  ctaWrap: { height: 48, borderRadius: 24, overflow: 'hidden', marginTop: 4 },
  ctaBtn: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  ctaText: { color: '#260F00', fontSize: 15, fontWeight: '700' },
  consentRow: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  consentText: { fontSize: 14 },
  dangerBtn: {
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  dangerText: { color: '#F28B82', fontSize: 14, fontWeight: '600' },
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
});
