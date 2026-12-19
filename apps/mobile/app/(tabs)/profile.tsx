import { useCallback } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import {
  getProfileAvatarLetter,
  getProfileDisplayName,
  shouldShowGuestDisclaimer,
} from '../../src/auth/authValidation';
import { GlassSurface, Screen } from '../../src/components';
import { AppIcon, AppIconTile } from '../../src/components/AppIcon';
import { useAuth, useCouple } from '../../src/providers';
import { getCooldownRemainingDays } from '../../src/state/pairing';
import { useTheme, useThemeTokens } from '../../src/theme';

export default function ProfileScreen() {
  const tokens = useThemeTokens();
  const { mode, toggleMode } = useTheme();
  const router = useRouter();
  const {
    user,
    tier,
    sessionUnreachable,
    requestAccess,
    signOut,
    refreshRelationship,
  } = useAuth();
  const { couple, unbindCooldown } = useCouple();

  useFocusEffect(
    useCallback(() => {
      if (user || sessionUnreachable) {
        void refreshRelationship();
      }
    }, [user, sessionUnreachable, refreshRelationship]),
  );

  const isGuest = tier === 'guest';
  const showDisclaimer = shouldShowGuestDisclaimer(tier);
  const displayName = getProfileDisplayName(user);
  const avatarLetter = getProfileAvatarLetter(user);

  const pairingStatusLabel =
    tier === 'guest'
      ? '访客体验'
      : tier === 'unpaired'
        ? '未配对'
        : unbindCooldown?.status === 'cooling_down'
          ? `冷静期剩 ${getCooldownRemainingDays(unbindCooldown)} 天`
          : '已配对';

  const handleProfileCardPress = () => {
    if (isGuest) {
      router.push('/(auth)/login' as never);
      return;
    }
    router.push('/profile/edit' as never);
  };

  const handlePairingPress = () => {
    if (isGuest) {
      requestAccess('pair_manage', '/pairing');
      return;
    }
    router.push('/pairing' as never);
  };

  const handleMaMaiSettingsPress = () => {
    const decision = requestAccess('mamai_preferences', '/profile/mamai-settings');
    if (decision.outcome === 'allow') {
      router.push('/profile/mamai-settings' as never);
    }
  };

  const handleAccountPress = () => {
    if (isGuest) {
      requestAccess('profile_edit', '/profile/account');
      return;
    }
    router.push('/profile/account' as never);
  };

  const handleDollConnectPress = () => {
    const decision = requestAccess('doll_connect', '/doll/connect');
    if (decision.outcome === 'allow' || decision.outcome === 'sandbox') {
      router.push('/doll/connect' as never);
    }
  };

  return (
    <Screen>
      <ScrollView contentContainerStyle={styles.scroll}>
        {/* 1. Profile Card (Surface L2) */}
        <Pressable onPress={handleProfileCardPress}>
          <GlassSurface level="L2" contentStyle={styles.profileCard}>
            <View style={[styles.avatarBadge, { backgroundColor: tokens.tabBarActiveBg }]}>
              {user?.avatarUrl ? (
                <Image source={{ uri: user.avatarUrl }} style={styles.avatarImage} />
              ) : user ? (
                <Text style={[styles.avatarLetter, { color: tokens.textAccent }]}>
                  {avatarLetter}
                </Text>
              ) : (
                <AppIcon name="smile" mode={mode} size={28} />
              )}
            </View>
            <View style={styles.profileInfo}>
              <Text style={[styles.nickname, { color: tokens.textPrimary }]}>
                {displayName}
              </Text>
              <Text style={[styles.email, { color: tokens.textSecondary }]}>
                {user ? user.email : '点击登录或注册账号'}
              </Text>
            </View>
            <View style={[styles.statusPill, { borderColor: tokens.l1Border }]}>
              <Text style={[styles.statusPillText, { color: tokens.textAccent }]}>
                {pairingStatusLabel}
              </Text>
            </View>
          </GlassSurface>
        </Pressable>

        {/* 2. Guest-only disclaimer (strictly forbidden when signed in) */}
        {showDisclaimer ? (
          <GlassSurface level="L1" contentStyle={styles.disclaimerCard}>
            <Text style={[styles.disclaimerText, { color: tokens.textSecondary }]}>
              {sessionUnreachable
                ? '网络暂时不可用，登录凭据已保留；点击此处或回到前台后会自动重试。'
                : '访客本地体验的数据不会保存，注册后也不会迁移。'}
            </Text>
          </GlassSurface>
        ) : null}

        {/* 3. Partner bind / unbind card */}
        <Pressable onPress={handlePairingPress}>
          <GlassSurface level="L2" contentStyle={styles.bindCard}>
            <View style={styles.bindRow}>
              <AppIconTile name="link" mode={mode} />
              <View style={styles.bindTextWrap}>
                <Text style={[styles.bindTitle, { color: tokens.textPrimary }]}>
                  {couple
                    ? unbindCooldown?.status === 'cooling_down'
                      ? `解绑冷静期（剩 ${getCooldownRemainingDays(unbindCooldown)} 天）`
                      : `已与 ${couple.partnerNickname} 连结`
                    : '伴侣配对'}
                </Text>
                <Text style={[styles.bindSub, { color: tokens.textSecondary }]}>
                  {couple
                    ? unbindCooldown?.status === 'cooling_down'
                      ? '点击管理解绑冷静期与撤回'
                      : '点击解除伴侣绑定（进入 30 天冷静期）'
                    : '输入或生成 6 位邀请码配对'}
                </Text>
              </View>
            </View>
            <Text style={[styles.chevron, { color: tokens.textAccent }]}>
              {couple
                ? unbindCooldown?.status === 'cooling_down'
                  ? '管理解绑冷静期'
                  : '解除伴侣绑定'
                : '输入 6 位邀请码配对'}
            </Text>
          </GlassSurface>
        </Pressable>

        {/* 4. Brand quote */}
        <View style={styles.quoteRow}>
          <AppIcon
            name="heart"
            mode={mode}
            size={17}
            color={mode === 'dark' ? '#E39AA0' : '#BE5563'}
          />
          <Text style={[styles.quote, { color: tokens.textSecondary }]}>
            “能好好表达，也能安心沉默。”
          </Text>
        </View>

        {/* 5. Product Settings (Surface L1) */}
        <Text style={[styles.sectionTitle, { color: tokens.textSecondary }]}>产品设置</Text>
        <GlassSurface level="L1" contentStyle={styles.settingsList}>
          <Pressable onPress={toggleMode} style={[styles.settingRow, { borderBottomColor: tokens.l1Border }]}>
            <AppIconTile name="moon" mode={mode} />
            <Text style={[styles.settingLabel, { color: tokens.textPrimary }]}>外观主题切换</Text>
            <Text style={[styles.settingValue, { color: tokens.textAccent }]}>
              {mode === 'dark' ? '深夜暖灯' : '晨光暖白'}
            </Text>
          </Pressable>

          <Pressable
            onPress={handleMaMaiSettingsPress}
            style={[styles.settingRow, { borderBottomColor: tokens.l1Border }]}
          >
            <AppIconTile name="shield" mode={mode} />
            <Text style={[styles.settingLabel, { color: tokens.textPrimary }]}>麦麦守护与偏好</Text>
            <Text style={[styles.settingValue, { color: tokens.textSecondary }]}>›</Text>
          </Pressable>

          <Pressable
            onPress={handleAccountPress}
            style={[styles.settingRow, { borderBottomColor: tokens.l1Border }]}
          >
            <AppIconTile name="key" mode={mode} />
            <Text style={[styles.settingLabel, { color: tokens.textPrimary }]}>账号与安全</Text>
            <Text style={[styles.settingValue, { color: tokens.textSecondary }]}>›</Text>
          </Pressable>

          <Pressable onPress={handleDollConnectPress} style={styles.settingRowLast}>
            <AppIconTile name="bluetooth" mode={mode} />
            <Text style={[styles.settingLabel, { color: tokens.textPrimary }]}>连接玩偶</Text>
            <Text style={[styles.settingValue, { color: tokens.textSecondary }]}>›</Text>
          </Pressable>
        </GlassSurface>

        {/* 6. Bottom auth button */}
        <Pressable
          onPress={() => {
            if (isGuest) {
              router.push('/(auth)/login' as never);
            } else {
              void signOut();
            }
          }}
          style={[styles.bottomBtn, { borderColor: tokens.l1Border }]}
        >
          <Text style={[styles.bottomBtnText, { color: tokens.textPrimary }]}>
            {isGuest ? '登录 / 注册' : '退出登录'}
          </Text>
        </Pressable>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  scroll: {
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 112,
    gap: 14,
  },
  profileCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 18,
    gap: 14,
  },
  avatarBadge: {
    width: 48,
    height: 48,
    borderRadius: 24,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarImage: { width: '100%', height: '100%', borderRadius: 999 },
  avatarLetter: { fontSize: 18, fontWeight: '700' },
  profileInfo: { flex: 1, gap: 3 },
  nickname: { fontSize: 17, fontWeight: '700' },
  email: { fontSize: 12 },
  statusPill: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  statusPillText: { fontSize: 11, fontWeight: '600' },
  disclaimerCard: { paddingHorizontal: 16, paddingVertical: 12 },
  disclaimerText: { fontSize: 12, lineHeight: 18 },
  bindCard: {
    padding: 18,
    gap: 10,
  },
  bindRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  bindTextWrap: { flex: 1, gap: 4 },
  bindTitle: { fontSize: 15, fontWeight: '600' },
  bindSub: { fontSize: 12 },
  chevron: { fontSize: 13, fontWeight: '600', marginLeft: 58 },
  // Brand-quote heart stays pink (deliberate exception to the gold icons);
  // drawn as a AppIcon because the text glyph rendered thin and washed out.
  quoteRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 4,
  },
  quote: {
    fontSize: 13,
  },
  sectionTitle: { fontSize: 12, fontWeight: '600', marginLeft: 4 },
  settingsList: { paddingHorizontal: 16 },
  settingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  settingRowLast: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingVertical: 10,
  },
  settingLabel: { flex: 1, fontSize: 15, fontWeight: '500' },
  settingValue: { fontSize: 13 },
  bottomBtn: {
    height: 46,
    borderRadius: 23,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  bottomBtnText: { fontSize: 14, fontWeight: '600' },
});
