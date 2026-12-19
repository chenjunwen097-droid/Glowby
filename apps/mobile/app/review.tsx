import { useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { GlassSurface, Screen } from '../src/components';
import { useAuth, useGuardReview } from '../src/providers';
import {
  GUARD_STATUS_LABELS,
  RELATIONSHIP_STATE_LABELS,
} from '../src/state/guardReview';
import { useThemeTokens } from '../src/theme';

/**
 * `/review` — 矛盾复盘 (`spec.md` §2.3.4, ADR-0003, ADR-0005).
 *
 * - Stage evaluation timeline (discrete states only; zero numeric scores / vocal emotion labels).
 * - Dual-perspective review cards with uncertain phrasing & editable icebreaker starters.
 * - Honest gap explanation when sufficient-evidence gate is not met.
 * - Primary bottom action jumps directly into `/mediation?mode=bilateral`.
 */
export default function ConflictReviewScreen() {
  const tokens = useThemeTokens();
  const router = useRouter();
  const { tier, requestAccess } = useAuth();
  const {
    guardStatus,
    guardNotice,
    evaluations,
    reviews,
    pendingShareInviteId,
    acceptReviewShare,
    declineReviewShare,
    generateReview,
  } = useGuardReview();

  const [inlineNotice, setInlineNotice] = useState<string | null>(null);
  const [icebreakerDrafts, setIcebreakerDrafts] = useState<Record<string, string>>({});

  if (tier !== 'paired') {
    return (
      <Screen safeAreaBottom>
        <View style={styles.gateWrap}>
          <Pressable onPress={() => router.back()} style={styles.backRow}>
            <Text style={[styles.backText, { color: tokens.textAccent }]}>‹ 返回</Text>
          </Pressable>
          <Text style={[styles.heading, { color: tokens.textPrimary }]}>矛盾复盘</Text>
          <Text style={[styles.gateSub, { color: tokens.textSecondary }]}>
            {tier === 'guest'
              ? '登录并完成配对、双方开启沟通守护后，才能查看阶段评估与双视角复盘。'
              : '完成伴侣配对并共同开启沟通守护后，即可解锁双视角矛盾复盘。'}
          </Text>
          <Pressable
            onPress={() => requestAccess('communication_guard', '/review')}
            style={[styles.gateBtn, { backgroundColor: tokens.tabBarActiveBg }]}
          >
            <Text style={[styles.gateBtnText, { color: tokens.textAccent }]}>
              {tier === 'guest' ? '去登录' : '去配对'}
            </Text>
          </Pressable>
        </View>
      </Screen>
    );
  }

  const [generating, setGenerating] = useState(false);
  const handleGenerate = async () => {
    if (generating) return;
    setGenerating(true);
    try {
      const result = await generateReview();
      setInlineNotice(result.message);
    } finally {
      setGenerating(false);
    }
  };

  return (
    <Screen safeAreaBottom>
      <View style={styles.root}>
        <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
          <View style={styles.topRow}>
            <Pressable
              accessibilityLabel="返回"
              onPress={() => router.back()}
              style={styles.backRow}
            >
              <Text style={[styles.backText, { color: tokens.textAccent }]}>‹ 返回</Text>
            </Pressable>
            <Pressable
              onPress={() => router.push('/profile/mamai-settings' as never)}
              style={[
                styles.guardPill,
                {
                  borderColor:
                    guardStatus === 'active' ? tokens.textAccent : tokens.l1Border,
                  backgroundColor:
                    guardStatus === 'active' ? tokens.tabBarActiveBg : tokens.surfaceL1Bg,
                },
              ]}
            >
              <Text style={[styles.guardPillText, { color: tokens.textAccent }]}>
                沟通守护 · {GUARD_STATUS_LABELS[guardStatus]}
              </Text>
            </Pressable>
          </View>

          <Text style={[styles.heading, { color: tokens.textPrimary }]}>矛盾复盘</Text>
          <Text style={[styles.subheading, { color: tokens.textSecondary }]}>
            复盘结果默认仅你本人私密可见，不站队、不打分，只帮你看清需要
          </Text>

          {guardNotice ? (
            <GlassSurface level="L1" contentStyle={styles.noticeCard}>
              <Text style={[styles.noticeText, { color: tokens.textAccent }]}>
                {guardNotice}
              </Text>
            </GlassSurface>
          ) : null}

          {pendingShareInviteId ? (
            <GlassSurface level="L2" contentStyle={styles.inviteCard}>
              <Text style={[styles.inviteTitle, { color: tokens.textPrimary }]}>
                TA 邀请你共同查看一次沟通复盘
              </Text>
              <Text style={[styles.inviteSub, { color: tokens.textSecondary }]}>
                双方都同意后，才会解锁并展示各自视角的温差曲线。
              </Text>
              <View style={styles.inviteActions}>
                <Pressable
                  accessibilityRole="button"
                  onPress={async () => {
                    const res = await declineReviewShare(pendingShareInviteId);
                    setInlineNotice(res.message);
                  }}
                  style={[styles.inviteBtn, { borderColor: tokens.l1Border }]}
                >
                  <Text style={[styles.inviteBtnText, { color: tokens.textSecondary }]}>
                    暂不查看
                  </Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  onPress={async () => {
                    const res = await acceptReviewShare(pendingShareInviteId);
                    setInlineNotice(res.message);
                    if (res.ok) {
                      router.push(`/review/${encodeURIComponent(pendingShareInviteId)}` as never);
                    }
                  }}
                  style={[
                    styles.inviteBtn,
                    { borderColor: tokens.textAccent, backgroundColor: tokens.tabBarActiveBg },
                  ]}
                >
                  <Text style={[styles.inviteBtnText, { color: tokens.textAccent }]}>
                    同意并解锁
                  </Text>
                </Pressable>
              </View>
            </GlassSurface>
          ) : null}

          <Pressable
            accessibilityLabel="生成一次复盘"
            onPress={handleGenerate}
            style={[
              styles.generateBtn,
              {
                borderColor: tokens.textAccent,
                backgroundColor: tokens.tabBarActiveBg,
              },
            ]}
          >
            <Text style={[styles.generateBtnText, { color: tokens.textAccent }]}>
              {generating ? '正在生成…' : '生成一次复盘'}
            </Text>
          </Pressable>

          {inlineNotice ? (
            <Text style={[styles.inlineNotice, { color: tokens.textAccent }]}>
              {inlineNotice}
            </Text>
          ) : null}

          {/* Relationship Stage Evaluation Timeline (discrete states only) */}
          <Text style={[styles.sectionLabel, { color: tokens.textSecondary }]}>
            关系阶段评估时间线（不打分）
          </Text>
          {guardStatus !== 'active' ? (
            <GlassSurface level="L1" contentStyle={styles.gapCard}>
              <Text style={[styles.gapTitle, { color: tokens.textPrimary }]}>
                沟通守护未生效
              </Text>
              <Text style={[styles.gapIntro, { color: tokens.textSecondary }]}>
                双方同时开启沟通守护后，才会基于授权对话更新阶段评估与双视角复盘；未开启或已暂停时不回溯历史记录。
              </Text>
            </GlassSurface>
          ) : (
            <>
              {evaluations.length === 0 ? (
                <GlassSurface level="L1" contentStyle={styles.gapCard}>
                  <Text style={[styles.gapTitle, { color: tokens.textPrimary }]}>
                    阶段评估尚未生成
                  </Text>
                  <Text style={[styles.gapIntro, { color: tokens.textSecondary }]}>
                    沟通守护已生效。阶段评估会在授权对话积累到足够证据后出现，在此之前不会用示例数据冒充你们的记录。
                  </Text>
                </GlassSurface>
              ) : null}
              <View style={styles.list}>
                {evaluations.map((ev) => (
                  <GlassSurface key={ev.id} level="L1" contentStyle={styles.timelineCard}>
                    <View style={styles.timelineHeader}>
                      <Text style={[styles.windowLabel, { color: tokens.textPrimary }]}>
                        {ev.windowLabel}
                      </Text>
                      <View style={[styles.stateChip, { borderColor: tokens.l1Border }]}>
                        <Text style={[styles.stateChipText, { color: tokens.textAccent }]}>
                          {RELATIONSHIP_STATE_LABELS[ev.state]}
                        </Text>
                      </View>
                    </View>
                    <Text style={[styles.timelineBody, { color: tokens.textSecondary }]}>
                      {ev.summary}
                    </Text>
                  </GlassSurface>
                ))}
              </View>

              {/* Dual-perspective review cards */}
              <Text style={[styles.sectionLabel, { color: tokens.textSecondary }]}>
                双视角复盘卡片（仅自己可见）
              </Text>
              {reviews.length === 0 ? (
                <GlassSurface level="L1" contentStyle={styles.gapCard}>
                  <Text style={[styles.gapTitle, { color: tokens.textPrimary }]}>
                    还没有生成过复盘
                  </Text>
                  <Text style={[styles.gapIntro, { color: tokens.textSecondary }]}>
                    点上方「生成一次复盘」，麦麦会只基于守护开启后的授权对话整理；证据不足时会诚实说明缺口，不会编造结论。
                  </Text>
                </GlassSurface>
              ) : null}
              <View style={styles.list}>
                {reviews.map((rev) =>
                  rev.sufficientEvidence ? (
                    <GlassSurface key={rev.id} level="L2" contentStyle={styles.reviewCard}>
                      <View style={styles.block}>
                        <Text style={[styles.blockLabel, { color: tokens.textAccent }]}>
                          我的情绪与底层需要
                        </Text>
                        <Text style={[styles.blockText, { color: tokens.textPrimary }]}>
                          {rev.myPerspective?.feeling}
                        </Text>
                        <Text style={[styles.blockSub, { color: tokens.textSecondary }]}>
                          需要：{rev.myPerspective?.need}
                        </Text>
                      </View>

                      <View style={[styles.divider, { backgroundColor: tokens.l1Border }]} />

                      <View style={styles.block}>
                        <Text style={[styles.blockLabel, { color: tokens.textAccent }]}>
                          伴侣可能的视角
                        </Text>
                        <Text style={[styles.blockText, { color: tokens.textPrimary }]}>
                          {rev.partnerPerspective?.possibleView}
                        </Text>
                        <Text style={[styles.blockHint, { color: tokens.textSecondary }]}>
                          {rev.partnerPerspective?.uncertaintyNote}
                        </Text>
                      </View>

                      <View style={[styles.divider, { backgroundColor: tokens.l1Border }]} />

                      <View style={styles.block}>
                        <Text style={[styles.blockLabel, { color: tokens.textAccent }]}>
                          可能的误解点
                        </Text>
                        <Text style={[styles.blockText, { color: tokens.textPrimary }]}>
                          {rev.misunderstandingPoint}
                        </Text>
                      </View>

                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="查看情绪温度曲线与 AI 效能报告"
                        onPress={() => router.push(`/review/${encodeURIComponent(rev.id)}` as never)}
                        style={[
                          styles.detailLinkBtn,
                          {
                            borderColor: tokens.textAccent,
                            backgroundColor: tokens.tabBarActiveBg,
                          },
                        ]}
                      >
                        <Text style={[styles.detailLinkText, { color: tokens.textAccent }]}>
                          查看情绪温度曲线与 AI 效能报告 →
                        </Text>
                      </Pressable>

                      {rev.icebreakers && rev.icebreakers.length > 0 ? (
                        <View style={styles.block}>
                          <Text style={[styles.blockLabel, { color: tokens.textAccent }]}>
                            可编辑破冰起手句
                          </Text>
                          {rev.icebreakers.map((line, idx) => {
                            const key = `${rev.id}-${idx}`;
                            const draftLine = icebreakerDrafts[key] ?? line;
                            return (
                              <View key={key} style={styles.icebreakerRow}>
                                <TextInput
                                  value={draftLine}
                                  onChangeText={(text) =>
                                    setIcebreakerDrafts((prev) => ({ ...prev, [key]: text }))
                                  }
                                  multiline
                                  style={[
                                    styles.icebreakerInput,
                                    {
                                      color: tokens.textPrimary,
                                      borderColor: tokens.l1Border,
                                      backgroundColor: tokens.surfaceL1Bg,
                                    },
                                  ]}
                                />
                                <Pressable
                                  accessibilityLabel="带入这句到双边调解室"
                                  onPress={() =>
                                    router.push(
                                      `/mediation?mode=bilateral&draft=${encodeURIComponent(draftLine)}` as never,
                                    )
                                  }
                                  style={styles.icebreakerUseBtn}
                                >
                                  <Text style={[styles.icebreakerUseText, { color: tokens.textAccent }]}>
                                    带入调解室 →
                                  </Text>
                                </Pressable>
                              </View>
                            );
                          })}
                        </View>
                      ) : null}
                    </GlassSurface>
                  ) : (
                    <GlassSurface key={rev.id} level="L1" contentStyle={styles.gapCard}>
                      <Text style={[styles.gapTitle, { color: tokens.textPrimary }]}>
                        暂时还不足以生成双视角复盘
                      </Text>
                      <Text style={[styles.gapIntro, { color: tokens.textSecondary }]}>
                        为避免凭单方内容猜测编造结论，7 天内需同时满足 ≥ 5 个有效双向回合、双方各 ≥ 2 条表达且 ≥ 3 条实质内容。本次缺口：
                      </Text>
                      {rev.evidenceGapReasons.map((reason) => (
                        <Text key={reason} style={[styles.gapItem, { color: tokens.textAccent }]}>
                          • {reason}
                        </Text>
                      ))}
                    </GlassSurface>
                  ),
                )}
              </View>
            </>
          )}
        </ScrollView>

        {/* Bottom CTA to bilateral mediation room */}
        <View
          style={[
            styles.footerBar,
            {
              backgroundColor: tokens.overlayOpaqueBg,
              borderTopColor: tokens.l1Border,
            },
          ]}
        >
          <Pressable
            accessibilityLabel="进入双边调解室"
            onPress={() => router.push('/mediation?mode=bilateral' as never)}
            style={styles.ctaWrap}
          >
            <LinearGradient
              colors={tokens.ctaGradient}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={styles.ctaBtn}
            >
              <Text style={styles.ctaText}>带着这些想法，进入双边调解室</Text>
            </LinearGradient>
          </Pressable>
        </View>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  scroll: {
    paddingHorizontal: 18,
    paddingTop: 14,
    paddingBottom: 24,
    gap: 12,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  backRow: { paddingVertical: 6 },
  backText: { fontSize: 15, fontWeight: '600' },
  guardPill: {
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  guardPillText: { fontSize: 11, fontWeight: '600' },
  heading: { fontSize: 24, fontWeight: '700' },
  subheading: { fontSize: 13, marginTop: -4 },
  noticeCard: { paddingHorizontal: 14, paddingVertical: 10 },
  noticeText: { fontSize: 12, lineHeight: 18 },
  inviteCard: { padding: 14, gap: 8 },
  inviteTitle: { fontSize: 14, fontWeight: '700' },
  inviteSub: { fontSize: 12, lineHeight: 18 },
  inviteActions: { flexDirection: 'row', gap: 8, marginTop: 2 },
  inviteBtn: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 999,
    paddingVertical: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  inviteBtnText: { fontSize: 12, fontWeight: '700' },
  generateBtn: {
    height: 42,
    borderRadius: 21,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  generateBtnText: { fontSize: 14, fontWeight: '700' },
  inlineNotice: { fontSize: 12, textAlign: 'center', lineHeight: 18 },
  sectionLabel: { fontSize: 12, fontWeight: '600', marginLeft: 4, marginTop: 6 },
  list: { gap: 10 },
  timelineCard: { padding: 14, gap: 6 },
  timelineHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  windowLabel: { fontSize: 14, fontWeight: '700' },
  stateChip: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  stateChipText: { fontSize: 11, fontWeight: '600' },
  timelineBody: { fontSize: 13, lineHeight: 19 },
  reviewCard: { padding: 18, gap: 12 },
  block: { gap: 6 },
  blockLabel: { fontSize: 12, fontWeight: '700' },
  blockText: { fontSize: 14, lineHeight: 21 },
  blockSub: { fontSize: 13, lineHeight: 19 },
  blockHint: { fontSize: 11, lineHeight: 16 },
  divider: { height: StyleSheet.hairlineWidth },
  icebreakerRow: { gap: 4 },
  icebreakerInput: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 13,
    lineHeight: 19,
  },
  icebreakerUseBtn: { alignSelf: 'flex-end', paddingVertical: 2 },
  icebreakerUseText: { fontSize: 12, fontWeight: '600' },
  detailLinkBtn: {
    borderWidth: 1,
    borderRadius: 14,
    paddingVertical: 10,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  detailLinkText: { fontSize: 13, fontWeight: '700' },
  gapCard: { padding: 16, gap: 8 },
  gapTitle: { fontSize: 15, fontWeight: '700' },
  gapIntro: { fontSize: 13, lineHeight: 19 },
  gapItem: { fontSize: 12, lineHeight: 18 },
  footerBar: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 18,
    paddingTop: 10,
    paddingBottom: 14,
  },
  ctaWrap: { height: 46, borderRadius: 23, overflow: 'hidden' },
  ctaBtn: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  ctaText: { color: '#260F00', fontSize: 14, fontWeight: '700' },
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
