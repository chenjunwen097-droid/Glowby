import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { ReviewCurvePoint } from '../../contracts/conflictReview';
import {
  REVIEW_BAND_LABELS,
  REVIEW_PIN_LABELS,
  formatOffsetLabel,
} from '../../state/guardReview';
import { DOLL_LIGHT_COLORS, useThemeTokens } from '../../theme';
import { GlassSurface } from '../GlassSurface';

export interface TurningPointCardProps {
  point: ReviewCurvePoint;
  highlighted: boolean;
  onPress: () => void;
}

function accentForPin(point: ReviewCurvePoint): string {
  if (point.pinType === 'peak') return '#FF7B6B';
  if (point.pinType === 'ai_intervention') return DOLL_LIGHT_COLORS.home;
  return DOLL_LIGHT_COLORS.out;
}

/**
 * Abstract turning-point timeline card — never renders raw quarrel quotes.
 */
export function TurningPointCard({
  point,
  highlighted,
  onPress,
}: TurningPointCardProps) {
  const tokens = useThemeTokens();
  const accent = accentForPin(point);
  const typeLabel = point.pinType ? REVIEW_PIN_LABELS[point.pinType] : '情绪节点';

  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={point.pinLabel ?? typeLabel}>
      <GlassSurface
        level={highlighted ? 'L2' : 'L1'}
        contentStyle={[
          styles.card,
          highlighted && {
            borderColor: accent,
            borderWidth: 1.5,
          },
        ]}
      >
        <View style={styles.header}>
          <View style={styles.titleRow}>
            <View style={[styles.dot, { backgroundColor: accent }]} />
            <Text style={[styles.pinTitle, { color: tokens.textPrimary }]}>
              {point.pinLabel ?? typeLabel}
            </Text>
            <View style={[styles.bandBadge, { borderColor: accent }]}>
              <Text style={[styles.bandText, { color: accent }]}>
                {REVIEW_BAND_LABELS[point.band]}
              </Text>
            </View>
          </View>
          <Text style={[styles.timeText, { color: tokens.textSecondary }]}>
            {formatOffsetLabel(point.offsetSec)}
          </Text>
        </View>

        {point.emotionTags.length > 0 ? (
          <View style={styles.tagsRow}>
            {point.emotionTags.map((tag) => (
              <View key={tag} style={[styles.tagChip, { borderColor: tokens.l1Border }]}>
                <Text style={[styles.tagText, { color: tokens.textSecondary }]}>{tag}</Text>
              </View>
            ))}
            {point.durationHintSec ? (
              <Text style={[styles.durationHint, { color: tokens.textSecondary }]}>
                持续约 {Math.max(1, Math.round(point.durationHintSec / 60))} 分钟
              </Text>
            ) : null}
          </View>
        ) : null}

        {point.summaryText ? (
          <Text style={[styles.summary, { color: tokens.textPrimary }]}>{point.summaryText}</Text>
        ) : null}

        {point.aiActionText ? (
          <View style={[styles.aiBox, { borderLeftColor: DOLL_LIGHT_COLORS.home }]}>
            <Text style={[styles.aiLabel, { color: tokens.textAccent }]}>AI 引导动作</Text>
            <Text style={[styles.aiText, { color: tokens.textSecondary }]}>{point.aiActionText}</Text>
          </View>
        ) : null}
      </GlassSurface>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { padding: 14, gap: 8 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 7, flex: 1 },
  dot: { width: 9, height: 9, borderRadius: 4.5 },
  pinTitle: { fontSize: 14, fontWeight: '700' },
  bandBadge: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 7,
    paddingVertical: 1,
  },
  bandText: { fontSize: 10, fontWeight: '600' },
  timeText: { fontSize: 11, fontWeight: '500' },
  tagsRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  tagChip: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  tagText: { fontSize: 11 },
  durationHint: { fontSize: 11, marginLeft: 2 },
  summary: { fontSize: 13, lineHeight: 20 },
  aiBox: {
    borderLeftWidth: 2,
    paddingLeft: 10,
    gap: 2,
    marginTop: 2,
  },
  aiLabel: { fontSize: 11, fontWeight: '700' },
  aiText: { fontSize: 12, lineHeight: 18 },
});
