import { type ComponentRef, useEffect, useMemo, useRef, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { GlassSurface, Screen } from '../../src/components';
import {
  EffectivenessReportCard,
} from '../../src/components/review/EffectivenessReportCard';
import {
  ReviewMediationBar,
  ReviewPrivacyCard,
} from '../../src/components/review/ReviewPrivacyFooter';
import {
  TensionCurveChart,
  type CurveViewMode,
} from '../../src/components/review/TensionCurveChart';
import { TurningPointCard } from '../../src/components/review/TurningPointCard';
import { useAuth, useGuardReview } from '../../src/providers';
import {
  GUARD_STATUS_LABELS,
  REVIEW_TRIGGER_LABELS,
  canUnlockDualPerspective,
  formatDurationLabel,
  getReviewShareBadgeLabel,
} from '../../src/state/guardReview';
import { useThemeTokens } from '../../src/theme';

/**
 * `/review/[id]` — 矛盾复盘详情页 (`ADR-0003`, `ADR-0005` Option A: discrete tension bands).
 *
 * Self-contained vertical flow:
 * 1. Summary Header (date, duration, trigger source, neutral 1-sentence summary)
 * 2. TensionCurveChart (pure RN `View` + `LinearGradient`, single/dual toggle, 3 pin types)
 * 3. Turning Points Timeline (abstract emotion tags & summaries — never raw quarrel quotes)
 * 4. AI Effectiveness Report (3 qualitative metric cards + What Worked / Missed + vote)
 * 5. Privacy & Next Step controls + opaque mediation footer bar
 */
export default function ConflictReviewDetailScreen() {
  const tokens = useThemeTokens();
  const router = useRouter();
  const params = useLocalSearchParams<{ id?: string | string[] }>();
  const reviewId = Array.isArray(params.id) ? params.id[0] : params.id ?? '';
  const { tier } = useAuth();
  const {
    guardStatus,
    getReviewDetail,
    refreshReviewDetail,
    voteReviewFeedback,
    inviteReviewShare,
    acceptReviewShare,
    revokeReviewShare,
    archiveReviewRecord,
    deleteReviewRecord,
  } = useGuardReview();

  const review = getReviewDetail(reviewId);

  // List rows carry no curve series; pull the full detail on open.
  useEffect(() => {
    if (reviewId) {
      refreshReviewDetail(reviewId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reviewId]);
  const [viewMode, setViewMode] = useState<CurveViewMode>('combined');
  const [selectedPointId, setSelectedPointId] = useState<string | null>(null);
  const [inlineNotice, setInlineNotice] = useState<string | null>(null);
  const [showShareSheet, setShowShareSheet] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);

  const scrollRef = useRef<ComponentRef<typeof ScrollView> | null>(null);
  const timelineYRef = useRef(0);
  const timelineListYRef = useRef(0);
  const cardOffsetsRef = useRef<Record<string, number>>({});
  const highlightTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (highlightTimerRef.current) {
        clearTimeout(highlightTimerRef.current);
      }
    };
  }, []);

  const flashSelectPoint = (pointId: string) => {
    setSelectedPointId(pointId);
    if (highlightTimerRef.current) {
      clearTimeout(highlightTimerRef.current);
    }
    highlightTimerRef.current = setTimeout(() => {
      setSelectedPointId((cur) => (cur === pointId ? null : cur));
    }, 1800);
  };

  const pinPoints = useMemo(() => {
    const combined = review?.series?.combined ?? [];
    return combined.filter((p) => p.pinType !== null);
  }, [review]);

  if (tier !== 'paired') {
    return (
      <Screen safeAreaBottom>
        <View style={styles.emptyWrap}>
          <Pressable onPress={() => router.back()} style={styles.backRow}>
            <Text style={[styles.backText, { color: tokens.textAccent }]}>‹ 返回</Text>
          </Pressable>
          <Text style={[styles.emptyTitle, { color: tokens.textPrimary }]}>
            配对并开启沟通守护后可见
          </Text>
        </View>
      </Screen>
    );
  }

  if (!review) {
    return (
      <Screen safeAreaBottom>
        <View style={styles.emptyWrap}>
          <Pressable onPress={() => router.back()} style={styles.backRow}>
            <Text style={[styles.backText, { color: tokens.textAccent }]}>‹ 返回</Text>
          </Pressable>
          <Text style={[styles.emptyTitle, { color: tokens.textPrimary }]}>
            这条复盘记录已不存在或已被移除
          </Text>
        </View>
      </Screen>
    );
  }

  const canDual = canUnlockDualPerspective(review);
  const createdDate = new Date(review.createdAt);
  const dateLabel = Number.isNaN(createdDate.getTime())
    ? ''
    : `${createdDate.getMonth() + 1}月${createdDate.getDate()}日`;

  const handleSelectPoint = (pointId: string) => {
    flashSelectPoint(pointId);
    const localY = cardOffsetsRef.current[pointId];
    if (localY !== undefined && scrollRef.current) {
      scrollRef.current.scrollTo({
        y: Math.max(0, timelineYRef.current + timelineListYRef.current + localY - 18),
        animated: true,
      });
    }
  };

  const handleInviteShare = async () => {
    const res = await inviteReviewShare(review.id);
    setInlineNotice(res.message);
    setShowShareSheet(false);
  };

  const handleAcceptShare = async () => {
    const res = await acceptReviewShare(review.id);
    setInlineNotice(res.message);
  };

  const handleRevokeShare = async () => {
    const res = await revokeReviewShare(review.id);
    if (res.ok) {
      setViewMode('combined');
    }
    setInlineNotice(res.message);
  };

  const handleArchive = async (target: 'capsule' | 'memory') => {
    const res = await archiveReviewRecord(review.id, target);
    setInlineNotice(res.message);
  };

  const handleConfirmDelete = async () => {
    setShowDeleteConfirm(false);
    const res = await deleteReviewRecord(review.id);
    if (res.ok) {
      router.replace('/review' as never);
    } else {
      setInlineNotice(res.message);
    }
  };

  return (
    <Screen safeAreaBottom>
      <View style={styles.root}>
        <ScrollView
          ref={scrollRef}
          contentContainerStyle={styles.scroll}
          showsVerticalScrollIndicator={false}
        >
          {/* Top Navigation Bar */}
          <View style={styles.topRow}>
            <Pressable
              accessibilityLabel="返回"
              onPress={() => router.back()}
              style={styles.backRow}
            >
              <Text style={[styles.backText, { color: tokens.textAccent }]}>‹ 返回</Text>
            </Pressable>
            <View
              style={[
                styles.guardPill,
                { borderColor: tokens.l1Border, backgroundColor: tokens.surfaceL1Bg },
              ]}
            >
              <Text style={[styles.guardPillText, { color: tokens.textAccent }]}>
                沟通守护 · {GUARD_STATUS_LABELS[guardStatus]}
              </Text>
            </View>
          </View>

          {/* 1. Summary Header */}
          <GlassSurface level="L1" contentStyle={styles.summaryCard}>
            <View style={styles.metaLine}>
              <Text style={[styles.metaChip, { color: tokens.textSecondary }]}>
                {dateLabel} · {formatDurationLabel(review.durationSec)}
              </Text>
              <View style={[styles.triggerBadge, { borderColor: tokens.textAccent }]}>
                <Text style={[styles.triggerText, { color: tokens.textAccent }]}>
                  {REVIEW_TRIGGER_LABELS[review.triggerSource]}
                </Text>
              </View>
            </View>
            <View style={styles.summaryTitleRow}>
              <Text style={[styles.summaryTitle, { color: tokens.textPrimary }]}>矛盾复盘</Text>
              <View style={[styles.shareBadge, { borderColor: tokens.l1Border, backgroundColor: tokens.surfaceL1Bg }]}>
                <Text style={[styles.shareBadgeText, { color: tokens.textAccent }]}>
                  {getReviewShareBadgeLabel(review)}
                </Text>
              </View>
            </View>
            <Text style={[styles.summaryText, { color: tokens.textSecondary }]}>
              {review.summaryText}
            </Text>
          </GlassSurface>

          {guardStatus !== 'active' ? (
            <GlassSurface level="L1" contentStyle={styles.noticeBar}>
              <Text style={[styles.noticeText, { color: tokens.textSecondary }]}>
                沟通守护已暂停，需双方同时开启后才会继续评估新的复盘记录。
              </Text>
            </GlassSurface>
          ) : null}

          {inlineNotice ? (
            <GlassSurface level="L1" contentStyle={styles.noticeBar}>
              <Text style={[styles.noticeText, { color: tokens.textAccent }]}>{inlineNotice}</Text>
            </GlassSurface>
          ) : null}

          {!review.sufficientEvidence ? (
            <GlassSurface level="L2" contentStyle={styles.gapCard}>
              <Text style={[styles.gapTitle, { color: tokens.textPrimary }]}>
                暂时还不足以生成曲线与双视角复盘
              </Text>
              <Text style={[styles.gapIntro, { color: tokens.textSecondary }]}>
                为避免凭单方内容猜测结论，7 天内需同时满足 ≥ 5 个有效双向回合、双方各 ≥ 2 条表达且 ≥ 3 条实质内容。
              </Text>
              <Text style={[styles.gapProgress, { color: tokens.textSecondary }]}>
                当前进度：回合 {review.evidenceCounts.rounds}/5 · 我方 {review.evidenceCounts.myCount}/2 · 对方 {review.evidenceCounts.partnerCount}/2 · 实质 {review.evidenceCounts.substantial}/3
              </Text>
              {review.evidenceGapReasons.map((reason) => (
                <Text key={reason} style={[styles.gapItem, { color: tokens.textAccent }]}>
                  • {reason}
                </Text>
              ))}
            </GlassSurface>
          ) : (
            <>
              {/* 2. Tension Curve Chart */}
              {review.series ? (
                <GlassSurface level="L2" contentStyle={styles.chartCard}>
                  <Text style={[styles.sectionTitle, { color: tokens.textPrimary }]}>
                    情绪温度变化（离散温区）
                  </Text>
                  <TensionCurveChart
                    combined={review.series.combined}
                    myPerspective={review.series.myPerspective}
                    partnerPerspective={review.series.partnerPerspective}
                    canViewDualSeries={canDual}
                    viewMode={viewMode}
                    onChangeViewMode={setViewMode}
                    onRequestDualUnlock={() => setShowShareSheet(true)}
                    selectedPointId={selectedPointId}
                    onSelectPoint={handleSelectPoint}
                  />
                </GlassSurface>
              ) : null}

              {/* 3. Turning Points Timeline */}
              {pinPoints.length > 0 ? (
                <View
                  onLayout={(e: LayoutChangeEvent) => {
                    timelineYRef.current = e.nativeEvent.layout.y;
                  }}
                  style={styles.timelineSection}
                >
                  <Text style={[styles.sectionLabel, { color: tokens.textSecondary }]}>
                    关键节点时间轴（轻点与图表联动 · 不展示争吵原话）
                  </Text>
                  <View
                    onLayout={(e: LayoutChangeEvent) => {
                      timelineListYRef.current = e.nativeEvent.layout.y;
                    }}
                    style={styles.timelineList}
                  >
                    {pinPoints.map((pt) => (
                      <View
                        key={pt.id}
                        onLayout={(e: LayoutChangeEvent) => {
                          cardOffsetsRef.current[pt.id] = e.nativeEvent.layout.y;
                        }}
                      >
                        <TurningPointCard
                          point={pt}
                          highlighted={selectedPointId === pt.id}
                          onPress={() => flashSelectPoint(pt.id)}
                        />
                      </View>
                    ))}
                  </View>
                </View>
              ) : null}

              {/* 4. AI Effectiveness Report */}
              {review.effectiveness ? (
                <EffectivenessReportCard
                  report={review.effectiveness}
                  myFeedback={review.myFeedback}
                  onVote={(rating) => {
                    voteReviewFeedback(review.id, rating);
                    setInlineNotice('已记录你的反馈，用于持续优化 AI 引导节奏。');
                  }}
                />
              ) : null}
            </>
          )}

          {/* 5. Privacy & Next Steps */}
          <ReviewPrivacyCard
            review={review}
            onInviteShare={handleInviteShare}
            onAcceptShare={handleAcceptShare}
            onRevokeShare={handleRevokeShare}
            onArchiveCapsule={() => handleArchive('capsule')}
            onArchiveMemory={() => handleArchive('memory')}
            onRequestDelete={() => setShowDeleteConfirm(true)}
          />
        </ScrollView>

        <ReviewMediationBar
          onEnterMediation={() => router.push('/mediation?mode=bilateral' as never)}
        />
      </View>

      {/* Opaque Dual-View Unlock Sheet (AGENTS.md §2) */}
      <Modal
        visible={showShareSheet}
        transparent
        animationType="fade"
        onRequestClose={() => setShowShareSheet(false)}
      >
        <View style={styles.modalBackdrop}>
          <View
            style={[
              styles.modalCard,
              { backgroundColor: tokens.overlayOpaqueBg, borderColor: tokens.l1Border },
            ]}
          >
            <Text style={[styles.modalTitle, { color: tokens.textPrimary }]}>
              解锁「各自视角曲线」
            </Text>
            <Text style={[styles.modalBody, { color: tokens.textSecondary }]}>
              各自视角曲线默认锁定，以保护彼此隐私。需要双方都同意共享本次复盘后，才能对比同一时刻的情绪温差。
            </Text>
            <View style={styles.modalActions}>
              <Pressable
                onPress={() => setShowShareSheet(false)}
                style={[styles.modalBtn, { borderColor: tokens.l1Border }]}
              >
                <Text style={[styles.modalBtnText, { color: tokens.textSecondary }]}>先不了</Text>
              </Pressable>
              <Pressable
                onPress={handleInviteShare}
                style={[
                  styles.modalBtn,
                  { borderColor: tokens.textAccent, backgroundColor: tokens.tabBarActiveBg },
                ]}
              >
                <Text style={[styles.modalBtnText, { color: tokens.textAccent }]}>
                  邀请对方共同查看
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      {/* Opaque Delete Confirmation Modal */}
      <Modal
        visible={showDeleteConfirm}
        transparent
        animationType="fade"
        onRequestClose={() => setShowDeleteConfirm(false)}
      >
        <View style={styles.modalBackdrop}>
          <View
            style={[
              styles.modalCard,
              { backgroundColor: tokens.overlayOpaqueBg, borderColor: tokens.l1Border },
            ]}
          >
            <Text style={[styles.modalTitle, { color: tokens.textPrimary }]}>
              删除本次复盘记录？
            </Text>
            <Text style={[styles.modalBody, { color: tokens.textSecondary }]}>
              {review.visibility === 'shared'
                ? '删除后会从你的列表中移除并自动撤回共享状态，不会影响对方已保留的本地授权视图。'
                : '删除后无法恢复，仅自己可见的本次复盘数据将被移除。'}
            </Text>
            <View style={styles.modalActions}>
              <Pressable
                onPress={() => setShowDeleteConfirm(false)}
                style={[styles.modalBtn, { borderColor: tokens.l1Border }]}
              >
                <Text style={[styles.modalBtnText, { color: tokens.textSecondary }]}>取消</Text>
              </Pressable>
              <Pressable
                onPress={handleConfirmDelete}
                style={[
                  styles.modalBtn,
                  { borderColor: '#F28B82', backgroundColor: 'rgba(242,139,130,0.14)' },
                ]}
              >
                <Text style={[styles.modalBtnText, { color: '#F28B82' }]}>确认删除</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </Screen>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  scroll: {
    paddingHorizontal: 18,
    paddingTop: 12,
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
  summaryCard: { padding: 16, gap: 6 },
  metaLine: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  metaChip: { fontSize: 12, fontWeight: '500' },
  triggerBadge: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 2,
  },
  triggerText: { fontSize: 10, fontWeight: '600' },
  summaryTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  summaryTitle: { fontSize: 22, fontWeight: '700' },
  shareBadge: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 3,
  },
  shareBadgeText: { fontSize: 10, fontWeight: '600' },
  summaryText: { fontSize: 13, lineHeight: 20 },
  noticeBar: { paddingHorizontal: 14, paddingVertical: 10 },
  noticeText: { fontSize: 12, lineHeight: 18 },
  chartCard: { padding: 16, gap: 12 },
  sectionTitle: { fontSize: 16, fontWeight: '700' },
  sectionLabel: { fontSize: 12, fontWeight: '600', marginLeft: 4 },
  timelineSection: { gap: 8 },
  timelineList: { gap: 10 },
  gapCard: { padding: 16, gap: 8 },
  gapTitle: { fontSize: 15, fontWeight: '700' },
  gapIntro: { fontSize: 13, lineHeight: 19 },
  gapProgress: { fontSize: 12, fontWeight: '600' },
  gapItem: { fontSize: 12, lineHeight: 18 },
  emptyWrap: {
    flex: 1,
    padding: 24,
    gap: 12,
  },
  emptyTitle: { fontSize: 16, fontWeight: '700', marginTop: 20 },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.58)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  modalCard: {
    width: '100%',
    borderRadius: 22,
    borderWidth: 1,
    padding: 20,
    gap: 12,
  },
  modalTitle: { fontSize: 17, fontWeight: '700' },
  modalBody: { fontSize: 13, lineHeight: 20 },
  modalActions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 6,
  },
  modalBtn: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 999,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalBtnText: { fontSize: 13, fontWeight: '700' },
});
