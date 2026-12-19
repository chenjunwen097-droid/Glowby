import { Pressable, StyleSheet, Text, View } from 'react-native';
import type {
  ReviewEffectivenessReport,
  ReviewFeedbackRating,
} from '../../contracts/conflictReview';
import { REVIEW_FEEDBACK_LABELS } from '../../state/guardReview';
import { DOLL_LIGHT_COLORS, useThemeTokens } from '../../theme';
import { GlassSurface } from '../GlassSurface';

export interface EffectivenessReportCardProps {
  report: ReviewEffectivenessReport;
  myFeedback: ReviewFeedbackRating | null;
  onVote: (rating: ReviewFeedbackRating) => void;
}

const RATINGS: ReviewFeedbackRating[] = ['helpful', 'neutral', 'intrusive'];

/**
 * AI effectiveness report (strict ADR-0005 Option A — qualitative band cooldown, no relationship score).
 */
export function EffectivenessReportCard({
  report,
  myFeedback,
  onVote,
}: EffectivenessReportCardProps) {
  const tokens = useThemeTokens();

  return (
    <GlassSurface level="L2" contentStyle={styles.card}>
      <Text style={[styles.sectionTitle, { color: tokens.textPrimary }]}>
        AI 调节效能评估
      </Text>

      {/* 3 Compact Metric Cards */}
      <View style={styles.metricRow}>
        <View style={[styles.metricBox, { borderColor: tokens.l1Border, backgroundColor: tokens.surfaceL1Bg }]}>
          <Text style={[styles.metricValue, { color: DOLL_LIGHT_COLORS.out }]}>
            {report.cooldownLabel}
          </Text>
          <Text style={[styles.metricLabel, { color: tokens.textSecondary }]}>峰值降温变化</Text>
        </View>
        <View style={[styles.metricBox, { borderColor: tokens.l1Border, backgroundColor: tokens.surfaceL1Bg }]}>
          <Text style={[styles.metricValue, { color: tokens.textAccent }]}>
            {report.recoveryMinutes !== null ? `${report.recoveryMinutes} 分钟` : '持续观察'}
          </Text>
          <Text style={[styles.metricLabel, { color: tokens.textSecondary }]}>冷静恢复耗时</Text>
        </View>
        <View style={[styles.metricBox, { borderColor: tokens.l1Border, backgroundColor: tokens.surfaceL1Bg }]}>
          <Text style={[styles.metricValue, { color: tokens.textPrimary }]}>
            {report.guidanceAcceptedCount}/{report.guidanceOfferedCount}
          </Text>
          <Text style={[styles.metricLabel, { color: tokens.textSecondary }]}>引导被采纳</Text>
        </View>
      </View>

      {/* What Worked */}
      {report.whatWorked.length > 0 ? (
        <View style={styles.listBlock}>
          <Text style={[styles.blockTitle, { color: DOLL_LIGHT_COLORS.out }]}>有效动作</Text>
          {report.whatWorked.map((item) => (
            <Text key={item} style={[styles.listItem, { color: tokens.textPrimary }]}>
              • {item}
            </Text>
          ))}
        </View>
      ) : null}

      {/* Missed / Rejected */}
      {report.missedItems.length > 0 ? (
        <View style={styles.listBlock}>
          <Text style={[styles.blockTitle, { color: tokens.textAccent }]}>待改进点</Text>
          {report.missedItems.map((item) => (
            <Text key={item} style={[styles.listItem, { color: tokens.textSecondary }]}>
              • {item}
            </Text>
          ))}
        </View>
      ) : null}

      {/* Subjective Closing-the-Loop Vote */}
      <View style={[styles.voteBlock, { borderTopColor: tokens.l1Border }]}>
        <Text style={[styles.votePrompt, { color: tokens.textPrimary }]}>
          这次 AI 的引导对你有帮助吗？
        </Text>
        <View style={styles.voteRow}>
          {RATINGS.map((rating) => {
            const active = myFeedback === rating;
            return (
              <Pressable
                key={rating}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                accessibilityLabel={REVIEW_FEEDBACK_LABELS[rating]}
                onPress={() => onVote(rating)}
                style={[
                  styles.voteChip,
                  {
                    borderColor: active ? tokens.textAccent : tokens.l1Border,
                    backgroundColor: active ? tokens.tabBarActiveBg : tokens.surfaceL1Bg,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.voteText,
                    { color: active ? tokens.textAccent : tokens.textSecondary },
                  ]}
                >
                  {REVIEW_FEEDBACK_LABELS[rating]}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>
    </GlassSurface>
  );
}

const styles = StyleSheet.create({
  card: { padding: 16, gap: 14 },
  sectionTitle: { fontSize: 16, fontWeight: '700' },
  metricRow: { flexDirection: 'row', gap: 8 },
  metricBox: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 14,
    paddingVertical: 10,
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  metricValue: { fontSize: 14, fontWeight: '700', textAlign: 'center' },
  metricLabel: { fontSize: 10, textAlign: 'center' },
  listBlock: { gap: 5 },
  blockTitle: { fontSize: 12, fontWeight: '700' },
  listItem: { fontSize: 13, lineHeight: 19 },
  voteBlock: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 12,
    gap: 10,
  },
  votePrompt: { fontSize: 13, fontWeight: '600' },
  voteRow: { flexDirection: 'row', gap: 8 },
  voteChip: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 999,
    paddingVertical: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  voteText: { fontSize: 12, fontWeight: '600' },
});
