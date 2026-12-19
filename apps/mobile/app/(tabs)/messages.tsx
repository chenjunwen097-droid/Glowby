import { useRouter } from 'expo-router';
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { GlassSurface, Screen } from '../../src/components';
import { useAuth, useCouple, useGuardReview, usePartnerChat } from '../../src/providers';
import { GUARD_STATUS_LABELS } from '../../src/state/guardReview';
import {
  formatConversationPreview,
  shouldShowPartnerConversation,
} from '../../src/state/messagesSummary';
import { formatMessageTime } from '../../src/state/partnerChat';
import { useThemeTokens } from '../../src/theme';

const MAMAI_AVATAR = require('../../assets/images/mamai-avatar.png');

export default function MessagesScreen() {
  const tokens = useThemeTokens();
  const router = useRouter();
  const { tier, requestAccess } = useAuth();
  const { couple } = useCouple();
  const { guardStatus, myGuardEnabled, preferences, evaluations, isGuestExample } =
    useGuardReview();
  const { messages: partnerMessages } = usePartnerChat();
  const latestEval = guardStatus === 'active' ? (evaluations[0] ?? null) : null;
  const firstPref = preferences[0] ?? null;

  const showPartner = shouldShowPartnerConversation(tier);
  const lastPartnerMsg =
    partnerMessages.length > 0 ? partnerMessages[partnerMessages.length - 1] : null;
  const partnerPreview = formatConversationPreview({
    draft: null,
    lastMessage: lastPartnerMsg
      ? {
          messageType:
            lastPartnerMsg.messageType === 'bilateral_invite'
              ? 'text'
              : lastPartnerMsg.messageType,
          content: lastPartnerMsg.recalledAt ? '撤回了一条消息' : lastPartnerMsg.content,
        }
      : null,
  });
  const partnerTimeLabel = lastPartnerMsg ? formatMessageTime(lastPartnerMsg.createdAt) : '伴侣';

  return (
    <Screen>
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <Text style={[styles.heading, { color: tokens.textPrimary }]}>消息</Text>
        <Text style={[styles.subheading, { color: tokens.textSecondary }]}>
          和麦麦私密聊聊，或与伴侣保持安心连结
        </Text>

        {/* Upper: Conversation List (Surface L1) */}
        <Text style={[styles.sectionLabel, { color: tokens.textSecondary }]}>对话</Text>
        <View style={styles.list}>
          <Pressable
            accessibilityLabel="打开麦麦私密对话"
            onPress={() => {
              const decision = requestAccess('mamai_chat', '/mamai');
              if (decision.outcome === 'allow') {
                router.push('/mamai' as never);
              }
            }}
          >
            <GlassSurface level="L1" contentStyle={styles.convCard}>
              <View style={styles.avatarWrap}>
                <Image source={MAMAI_AVATAR} style={styles.mamaiAvatar} resizeMode="contain" />
              </View>
              <View style={styles.convBody}>
                <View style={styles.convTop}>
                  <Text style={[styles.convTitle, { color: tokens.textPrimary }]}>麦麦</Text>
                  <Text style={[styles.convTime, { color: tokens.textSecondary }]}>随时都在</Text>
                </View>
                <Text
                  numberOfLines={1}
                  style={[styles.convSummary, { color: tokens.textSecondary }]}
                >
                  {tier === 'guest'
                    ? '登录后开启 1 对 1 私密关系助手对话'
                    : '你的私密关系助手，随时陪你理清感受'}
                </Text>
              </View>
            </GlassSurface>
          </Pressable>

          {showPartner && couple ? (
            <Pressable
              onPress={() => {
                const decision = requestAccess('partner_chat', '/conversation');
                if (decision.outcome === 'allow') {
                  router.push('/conversation' as never);
                }
              }}
            >
              <GlassSurface level="L1" contentStyle={styles.convCard}>
                <View style={[styles.partnerBadge, { backgroundColor: tokens.tabBarActiveBg }]}>
                  <Text style={[styles.partnerLetter, { color: tokens.textAccent }]}>
                    {(couple.partnerNickname.trim()[0] ?? 'T').toUpperCase()}
                  </Text>
                </View>
                <View style={styles.convBody}>
                  <View style={styles.convTop}>
                    <Text style={[styles.convTitle, { color: tokens.textPrimary }]}>
                      {couple.partnerNickname}
                    </Text>
                    <Text style={[styles.convTime, { color: tokens.textSecondary }]}>
                      {partnerTimeLabel}
                    </Text>
                  </View>
                  <Text
                    numberOfLines={1}
                    style={[styles.convSummary, { color: tokens.textSecondary }]}
                  >
                    {partnerPreview}
                  </Text>
                </View>
              </GlassSurface>
            </Pressable>
          ) : null}
        </View>

        {/* Lower: Dual Relationship Insight Entries */}
        <Text style={[styles.sectionLabel, { color: tokens.textSecondary }]}>关系洞察</Text>
        <View style={styles.list}>
          <Pressable
            accessibilityLabel="打开矛盾复盘"
            onPress={() => {
              const decision = requestAccess('communication_guard', '/review');
              if (decision.outcome === 'allow') {
                router.push('/review' as never);
              }
            }}
          >
            <GlassSurface level="L2" contentStyle={styles.insightCard}>
              <View style={styles.insightHeader}>
                <Text style={[styles.insightTitle, { color: tokens.textPrimary }]}>矛盾复盘</Text>
                <View style={[styles.pill, { borderColor: tokens.l1Border }]}>
                  <Text style={[styles.pillText, { color: tokens.textAccent }]}>
                    {GUARD_STATUS_LABELS[guardStatus]}
                  </Text>
                </View>
              </View>
              <View style={styles.tagRow}>
                {['每 5 轮轻度感知', '不读私密吐槽', '不回溯历史'].map((tag) => (
                  <View
                    key={tag}
                    style={[
                      styles.tagChip,
                      { borderColor: tokens.l1Border, backgroundColor: tokens.surfaceL1Bg },
                    ]}
                  >
                    <Text style={[styles.tagText, { color: tokens.textSecondary }]}>{tag}</Text>
                  </View>
                ))}
              </View>
              <Text style={[styles.insightSub, { color: tokens.textSecondary }]}>
                {tier === 'paired'
                  ? latestEval
                    ? `最近提醒（${latestEval.windowLabel}）：${latestEval.summary}`
                    : '基于双授权沟通守护周期，查看双视角需要与破冰起手句'
                  : '登录并配对、双方开启沟通守护后解锁阶段评估与复盘'}
              </Text>
              <View style={[styles.insightFooterRow, { borderTopColor: tokens.l1Border }]}>
                <Text style={[styles.insightMetaText, { color: tokens.textSecondary }]}>
                  我的守护：{myGuardEnabled ? '已开启' : '暂未开启'}
                </Text>
                <Text style={[styles.insightActionText, { color: tokens.textAccent }]}>
                  查看复盘
                </Text>
              </View>
            </GlassSurface>
          </Pressable>

          <Pressable
            accessibilityLabel="打开相处档案"
            onPress={() => {
              const decision = requestAccess('mamai_preferences', '/relationship-profile');
              if (decision.outcome === 'allow') {
                router.push('/relationship-profile' as never);
              }
            }}
          >
            <GlassSurface level="L2" contentStyle={styles.insightCard}>
              <View style={styles.insightHeader}>
                <Text style={[styles.insightTitle, { color: tokens.textPrimary }]}>相处档案</Text>
                <View style={[styles.pill, { borderColor: tokens.l1Border }]}>
                  <Text style={[styles.pillText, { color: tokens.textAccent }]}>
                    {isGuestExample
                      ? `个人偏好示例 · ${preferences.length} 条`
                      : `个人偏好 · ${preferences.length} 条`}
                  </Text>
                </View>
              </View>
              <View style={styles.tagRow}>
                {['沟通偏好', '情绪触发点', '安抚方式'].map((tag) => (
                  <View
                    key={tag}
                    style={[
                      styles.tagChip,
                      { borderColor: tokens.l1Border, backgroundColor: tokens.surfaceL1Bg },
                    ]}
                  >
                    <Text style={[styles.tagText, { color: tokens.textSecondary }]}>{tag}</Text>
                  </View>
                ))}
              </View>
              <Text style={[styles.insightSub, { color: tokens.textSecondary }]}>
                {firstPref
                  ? `最近记录：${firstPref.summary}`
                  : '集中管理仅归属你本人的沟通习惯，并查看关系阶段评估小结'}
              </Text>
              <View style={[styles.insightFooterRow, { borderTopColor: tokens.l1Border }]}>
                <Text style={[styles.insightMetaText, { color: tokens.textSecondary }]}>
                  仅归属你本人 · 随时可改
                </Text>
                <View
                  style={[
                    styles.inlineActionPill,
                    { borderColor: tokens.l1Border, backgroundColor: tokens.surfaceL1Bg },
                  ]}
                >
                  <Text style={[styles.insightActionText, { color: tokens.textAccent }]}>
                    补充偏好
                  </Text>
                </View>
              </View>
            </GlassSurface>
          </Pressable>
        </View>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  scroll: {
    paddingHorizontal: 18,
    paddingTop: 16,
    paddingBottom: 112,
    gap: 12,
  },
  heading: { fontSize: 26, fontWeight: '700' },
  subheading: { fontSize: 13, marginBottom: 4 },
  sectionLabel: { fontSize: 12, fontWeight: '600', marginLeft: 4, marginTop: 4 },
  list: { gap: 10 },
  convCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
    gap: 12,
  },
  avatarWrap: {
    width: 46,
    height: 46,
    borderRadius: 23,
    alignItems: 'center',
    justifyContent: 'center',
  },
  mamaiAvatar: { width: 44, height: 44 },
  unreadDot: {
    position: 'absolute',
    right: 2,
    top: 2,
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: '#E26A5A',
  },
  partnerBadge: {
    width: 46,
    height: 46,
    borderRadius: 23,
    alignItems: 'center',
    justifyContent: 'center',
  },
  partnerLetter: { fontSize: 18, fontWeight: '700' },
  convBody: { flex: 1, gap: 4 },
  convTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  convTitle: { fontSize: 15, fontWeight: '700' },
  convTime: { fontSize: 11 },
  convSummary: { fontSize: 13 },
  insightCard: {
    padding: 18,
    gap: 10,
  },
  insightHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  insightTitle: { fontSize: 16, fontWeight: '700' },
  pill: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  pillText: { fontSize: 11, fontWeight: '600' },
  tagRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tagChip: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  tagText: { fontSize: 11, fontWeight: '500' },
  insightSub: { fontSize: 12, lineHeight: 18 },
  insightFooterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 10,
    marginTop: 2,
  },
  insightMetaText: { fontSize: 11, fontWeight: '500' },
  insightActionText: { fontSize: 12, fontWeight: '600' },
  inlineActionPill: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
});
