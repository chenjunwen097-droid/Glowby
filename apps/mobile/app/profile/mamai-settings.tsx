import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { GlassSurface, Screen } from '../../src/components';
import { useAuth, useGuardReview } from '../../src/providers';
import {
  GUARD_STATUS_LABELS,
  PREFERENCE_CATEGORY_LABELS,
  PREFERENCE_MAX_COUNT,
} from '../../src/state/guardReview';
import { useThemeTokens } from '../../src/theme';

/**
 * `/profile/mamai-settings` — 4-section layout (`spec.md` §2.3.6, ADR-0003, ADR-0005).
 *
 * 1. 麦麦沟通守护 (dual-consent switch + status pill + neutral pause notice)
 * 2. 隐私与能力边界说明
 * 3. 语音语气隐式感知 (internal only; never exposes emotion labels to partner)
 * 4. 个人沟通偏好速览 (clear-all with inline confirm, per-item delete, link to 相处档案)
 */
export default function MaMaiSettingsScreen() {
  const tokens = useThemeTokens();
  const router = useRouter();
  const { tier, requestAccess } = useAuth();
  const {
    guardStatus,
    myGuardEnabled,
    vocalEmotionEnabled,
    guardNotice,
    toggleMyGuard,
    toggleVocalEmotion,
    preferences,
    preferenceError,
    deletePreference,
    clearAllPreferences,
  } = useGuardReview();

  const [confirmingClear, setConfirmingClear] = useState(false);

  if (tier === 'guest') {
    return (
      <Screen safeAreaBottom>
        <View style={styles.gateWrap}>
          <Pressable onPress={() => router.back()} style={styles.backRow}>
            <Text style={[styles.backText, { color: tokens.textAccent }]}>‹ 返回</Text>
          </Pressable>
          <Text style={[styles.heading, { color: tokens.textPrimary }]}>麦麦守护与偏好</Text>
          <Text style={[styles.gateSub, { color: tokens.textSecondary }]}>
            登录后可管理仅归属你本人的沟通偏好，配对后可与伴侣共同开启沟通守护。
          </Text>
          <Pressable
            onPress={() => requestAccess('mamai_preferences', '/profile/mamai-settings')}
            style={[styles.gateBtn, { backgroundColor: tokens.tabBarActiveBg }]}
          >
            <Text style={[styles.gateBtnText, { color: tokens.textAccent }]}>去登录</Text>
          </Pressable>
        </View>
      </Screen>
    );
  }

  const isPaired = tier === 'paired';
  const statusLabel = GUARD_STATUS_LABELS[guardStatus];

  return (
    <Screen safeAreaBottom>
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <Pressable
          accessibilityLabel="返回"
          onPress={() => router.back()}
          style={styles.backRow}
        >
          <Text style={[styles.backText, { color: tokens.textAccent }]}>‹ 返回</Text>
        </Pressable>

        <Text style={[styles.heading, { color: tokens.textPrimary }]}>麦麦守护与偏好</Text>
        <Text style={[styles.subheading, { color: tokens.textSecondary }]}>
          克制光效、清晰边界，决定权始终在你手里
        </Text>

        {/* 1. 麦麦沟通守护 */}
        <GlassSurface level="L2" contentStyle={styles.card}>
          <View style={styles.cardHeader}>
            <View style={styles.cardTitleWrap}>
              <Text style={[styles.cardTitle, { color: tokens.textPrimary }]}>麦麦沟通守护</Text>
              <View
                style={[
                  styles.statusPill,
                  {
                    borderColor:
                      guardStatus === 'active' ? tokens.textAccent : tokens.l1Border,
                    backgroundColor:
                      guardStatus === 'active' ? tokens.tabBarActiveBg : tokens.surfaceL1Bg,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.statusPillText,
                    {
                      color:
                        guardStatus === 'active' ? tokens.textAccent : tokens.textSecondary,
                    },
                  ]}
                >
                  {statusLabel}
                </Text>
              </View>
            </View>
            <Switch
              accessibilityLabel="麦麦沟通守护开关"
              value={isPaired ? myGuardEnabled : false}
              onValueChange={() => {
                if (!isPaired) {
                  requestAccess('communication_guard', '/profile/mamai-settings');
                  return;
                }
                toggleMyGuard();
              }}
              trackColor={{ false: tokens.l1Border, true: tokens.textAccent }}
              thumbColor={tokens.textPrimary}
            />
          </View>
          <Text style={[styles.bodyText, { color: tokens.textSecondary }]}>
            {isPaired
              ? '需双方同时开启才会激活情绪升温提醒与矛盾复盘；任一方关闭后立即暂停双方评估与悬浮提醒，并仅展示中性变更提示。'
              : '完成伴侣配对后，可与 TA 共同授权开启沟通守护。'}
          </Text>
          {guardNotice ? (
            <View
              style={[
                styles.noticeBox,
                { borderColor: tokens.l1Border, backgroundColor: tokens.surfaceL1Bg },
              ]}
            >
              <Text style={[styles.noticeText, { color: tokens.textAccent }]}>
                {guardNotice}
              </Text>
            </View>
          ) : null}
        </GlassSurface>

        {/* 2. 隐私与能力边界说明 */}
        <GlassSurface level="L1" contentStyle={styles.card}>
          <Text style={[styles.cardTitle, { color: tokens.textPrimary }]}>隐私与能力边界</Text>
          <View style={styles.bulletList}>
            <Text style={[styles.bodyText, { color: tokens.textSecondary }]}>
              • 默认不开启时，麦麦仅响应 1 对 1 主动对话或你点选的那一句，绝不自动读取双人聊天。
            </Text>
            <Text style={[styles.bodyText, { color: tokens.textSecondary }]}>
              • 双方开启沟通守护后，每 5 轮授权对话轻度感知情绪升温或摩擦，结果仅私密推送给你及「矛盾复盘」；绝不回溯历史。
            </Text>
            <Text style={[styles.bodyText, { color: tokens.textSecondary }]}>
              • 若出现高风险安全表达，仅向当事人本人的麦麦会话推送安全支持卡，绝不通知伴侣或触发双边冲突悬浮窗。
            </Text>
            <Text style={[styles.bodyText, { color: tokens.textSecondary }]}>
              • 麦麦不会给出亲密度百分比或量化打分，只提供克制的离散沟通状态参考。
            </Text>
          </View>
        </GlassSurface>

        {/* 3. 语音语气隐式感知 */}
        <GlassSurface level="L2" contentStyle={styles.card}>
          <View style={styles.cardHeader}>
            <Text style={[styles.cardTitle, { color: tokens.textPrimary }]}>
              语音语气隐式感知
            </Text>
            <Switch
              accessibilityLabel="语音语气隐式感知开关"
              value={vocalEmotionEnabled}
              onValueChange={toggleVocalEmotion}
              trackColor={{ false: tokens.l1Border, true: tokens.textAccent }}
              thumbColor={tokens.textPrimary}
            />
          </View>
          <Text style={[styles.bodyText, { color: tokens.textSecondary }]}>
            仅在麦麦对话与双边调解室发送语音时隐式参考声学语气，绝不向伴侣界面展示任何情绪标签；关闭后零等待跳过，不影响语音转文字。
          </Text>
        </GlassSurface>

        {/* 4. 个人沟通偏好速览 */}
        <GlassSurface level="L1" contentStyle={styles.card}>
          <View style={styles.cardHeader}>
            <View style={styles.cardTitleWrap}>
              <Text style={[styles.cardTitle, { color: tokens.textPrimary }]}>
                个人沟通偏好
              </Text>
              <Text style={[styles.countMeta, { color: tokens.textSecondary }]}>
                {preferences.length}/{PREFERENCE_MAX_COUNT} · 60 天有效
              </Text>
            </View>
            {preferences.length > 0 ? (
              confirmingClear ? (
                <View style={styles.confirmInline}>
                  <Pressable onPress={() => setConfirmingClear(false)} hitSlop={6}>
                    <Text style={[styles.inlineCancel, { color: tokens.textSecondary }]}>
                      取消
                    </Text>
                  </Pressable>
                  <Pressable
                    accessibilityLabel="确认清空全部偏好"
                    onPress={() => {
                      clearAllPreferences();
                      setConfirmingClear(false);
                    }}
                    hitSlop={6}
                  >
                    <Text style={[styles.inlineDanger, { color: tokens.textAccent }]}>
                      确认清空
                    </Text>
                  </Pressable>
                </View>
              ) : (
                <Pressable
                  accessibilityLabel="清空全部偏好"
                  onPress={() => setConfirmingClear(true)}
                  hitSlop={6}
                >
                  <Text style={[styles.inlineLink, { color: tokens.textSecondary }]}>
                    清空全部偏好
                  </Text>
                </Pressable>
              )
            ) : null}
          </View>

          <Text style={[styles.metaHint, { color: tokens.textSecondary }]}>
            仅归属你本人，伴侣永远无法查看。
          </Text>

          {preferenceError ? (
            <Text style={[styles.emptyText, { color: tokens.textAccent }]}>
              {preferenceError}
            </Text>
          ) : null}

          {preferences.length === 0 ? (
            <Text style={[styles.emptyText, { color: tokens.textSecondary }]}>
              暂时还没有保存的个人沟通偏好。
            </Text>
          ) : (
            <View style={styles.prefList}>
              {preferences.map((item) => (
                <View
                  key={item.id}
                  style={[styles.prefRow, { borderTopColor: tokens.l1Border }]}
                >
                  <View style={styles.prefContent}>
                    <Text style={[styles.prefTag, { color: tokens.textAccent }]}>
                      {PREFERENCE_CATEGORY_LABELS[item.category]}
                    </Text>
                    <Text style={[styles.prefSummary, { color: tokens.textPrimary }]}>
                      {item.summary}
                    </Text>
                  </View>
                  <Pressable
                    accessibilityLabel={`删除偏好 ${item.summary}`}
                    onPress={() => deletePreference(item.id)}
                    hitSlop={8}
                  >
                    <Text style={[styles.deleteText, { color: tokens.textSecondary }]}>
                      删除
                    </Text>
                  </Pressable>
                </View>
              ))}
            </View>
          )}

          <Pressable
            accessibilityLabel="前往相处档案完整管理"
            onPress={() => router.push('/relationship-profile' as never)}
            style={[styles.archiveLink, { borderColor: tokens.l1Border }]}
          >
            <Text style={[styles.archiveLinkText, { color: tokens.textAccent }]}>
              打开「相处档案」完整编辑与新增 ›
            </Text>
          </Pressable>
        </GlassSurface>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  scroll: {
    paddingHorizontal: 18,
    paddingTop: 14,
    paddingBottom: 48,
    gap: 14,
  },
  backRow: { alignSelf: 'flex-start', paddingVertical: 6 },
  backText: { fontSize: 15, fontWeight: '600' },
  heading: { fontSize: 24, fontWeight: '700' },
  subheading: { fontSize: 13, marginTop: -6 },
  card: { padding: 18, gap: 10 },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  cardTitleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
    flex: 1,
  },
  cardTitle: { fontSize: 16, fontWeight: '700' },
  statusPill: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 9,
    paddingVertical: 2,
  },
  statusPillText: { fontSize: 11, fontWeight: '600' },
  bodyText: { fontSize: 13, lineHeight: 20 },
  bulletList: { gap: 6 },
  noticeBox: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  noticeText: { fontSize: 12, lineHeight: 18 },
  countMeta: { fontSize: 11 },
  metaHint: { fontSize: 12 },
  confirmInline: { flexDirection: 'row', gap: 12, alignItems: 'center' },
  inlineLink: { fontSize: 12, fontWeight: '600' },
  inlineCancel: { fontSize: 12 },
  inlineDanger: { fontSize: 12, fontWeight: '700' },
  emptyText: { fontSize: 13, paddingVertical: 8 },
  prefList: { gap: 2 },
  prefRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    paddingVertical: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  prefContent: { flex: 1, gap: 3 },
  prefTag: { fontSize: 11, fontWeight: '600' },
  prefSummary: { fontSize: 13, lineHeight: 19 },
  deleteText: { fontSize: 12, paddingTop: 2 },
  archiveLink: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 12,
    marginTop: 2,
    alignItems: 'center',
  },
  archiveLinkText: { fontSize: 13, fontWeight: '600' },
  gateWrap: {
    flex: 1,
    padding: 24,
    justifyContent: 'center',
    gap: 12,
  },
  gateSub: { fontSize: 14, lineHeight: 20 },
  gateBtn: {
    alignSelf: 'flex-start',
    borderRadius: 18,
    paddingHorizontal: 18,
    paddingVertical: 10,
    marginTop: 6,
  },
  gateBtnText: { fontSize: 14, fontWeight: '700' },
});
