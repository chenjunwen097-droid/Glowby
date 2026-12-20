import { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { ChevronRight } from 'lucide-react-native';
import {
  BackButton,
  GhostButton,
  GlassSurface,
  PrimaryButton,
  Screen,
  SecondaryButton,
} from '../../src/components';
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
 * 1. 麦麦沟通守护 (default-enabled via login/register terms; explanatory text only)
 * 2. 隐私与能力边界说明
 * 3. 语音语气隐式感知 (default-enabled via terms; never exposes emotion labels to partner)
 * 4. 个人沟通偏好速览 (clear-all with inline confirm, per-item delete, link to 相处档案)
 */
export default function MaMaiSettingsScreen() {
  const tokens = useThemeTokens();
  const router = useRouter();
  const { tier, requestAccess } = useAuth();
  const {
    guardStatus,
    guardNotice,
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
          <BackButton onPress={() => router.back()} />
          <Text style={[styles.heading, { color: tokens.textPrimary }]}>麦麦守护与偏好</Text>
          <Text style={[styles.gateSub, { color: tokens.textSecondary }]}>
            登录后可管理仅归属你本人的沟通偏好，配对后可与伴侣共同开启沟通守护。
          </Text>
          <PrimaryButton
            label="去登录"
            onPress={() => requestAccess('mamai_preferences', '/profile/mamai-settings')}
          />
        </View>
      </Screen>
    );
  }

  const isPaired = tier === 'paired';
  const statusLabel = GUARD_STATUS_LABELS[guardStatus];

  return (
    <Screen safeAreaBottom>
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <BackButton onPress={() => router.back()} />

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
                  {isPaired ? statusLabel : '随条款默认开启'}
                </Text>
              </View>
            </View>
          </View>
          <Text style={[styles.bodyText, { color: tokens.textSecondary }]}>
            {isPaired
              ? '你在登录/注册时已默认同意《隐私保护与沟通守护条款》，系统会在双方均完成授权后提供情绪升温提醒与矛盾复盘，无需在此手动开关。'
              : '你在登录/注册时已默认同意《隐私保护与沟通守护条款》，完成伴侣配对后将自动适用沟通守护，无需在此手动开关。'}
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
              • 你已在登录/注册时阅读并同意《隐私保护与沟通守护条款》，沟通守护与语音语气隐式感知默认启用，无需手动开关。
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
            <View
              style={[
                styles.statusPill,
                {
                  borderColor: tokens.l1Border,
                  backgroundColor: tokens.surfaceL1Bg,
                },
              ]}
            >
              <Text style={[styles.statusPillText, { color: tokens.textSecondary }]}>
                随条款默认开启
              </Text>
            </View>
          </View>
          <Text style={[styles.bodyText, { color: tokens.textSecondary }]}>
            仅在麦麦对话与双边调解室发送语音时隐式参考声学语气，绝不向伴侣界面展示任何情绪标签，不影响语音转文字。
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
                  <GhostButton
                    compact
                    label="取消"
                    color={tokens.textSecondary}
                    onPress={() => setConfirmingClear(false)}
                  />
                  <GhostButton
                    compact
                    label="确认清空"
                    color={tokens.danger}
                    accessibilityLabel="确认清空全部偏好"
                    onPress={() => {
                      clearAllPreferences();
                      setConfirmingClear(false);
                    }}
                  />
                </View>
              ) : (
                <GhostButton
                  compact
                  label="清空全部偏好"
                  color={tokens.textSecondary}
                  onPress={() => setConfirmingClear(true)}
                />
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
                  <GhostButton
                    compact
                    label="删除"
                    color={tokens.textSecondary}
                    accessibilityLabel={`删除偏好 ${item.summary}`}
                    onPress={() => deletePreference(item.id)}
                  />
                </View>
              ))}
            </View>
          )}

          <SecondaryButton
            compact
            label="打开「相处档案」完整编辑与新增"
            trailingIcon={ChevronRight}
            accessibilityLabel="前往相处档案完整管理"
            onPress={() => router.push('/relationship-profile' as never)}
          />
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
  gateWrap: {
    flex: 1,
    padding: 24,
    justifyContent: 'center',
    gap: 12,
  },
  gateSub: { fontSize: 14, lineHeight: 20 },
});
