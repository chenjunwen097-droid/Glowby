import { useState } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import type {
  ReviewBand,
  ReviewCurvePoint,
} from '../../contracts/conflictReview';
import {
  REVIEW_BAND_LABELS,
  formatOffsetLabel,
  getBandYRatio,
} from '../../state/guardReview';
import { DOLL_LIGHT_COLORS, useThemeMode, useThemeTokens } from '../../theme';

export type CurveViewMode = 'combined' | 'dual';

export interface TensionCurveChartProps {
  combined: ReviewCurvePoint[];
  myPerspective: ReviewCurvePoint[] | null;
  partnerPerspective: ReviewCurvePoint[] | null;
  canViewDualSeries: boolean;
  viewMode: CurveViewMode;
  onChangeViewMode: (mode: CurveViewMode) => void;
  onRequestDualUnlock: () => void;
  selectedPointId: string | null;
  onSelectPoint: (pointId: string) => void;
}

const PLOT_HEIGHT = 188;
const Y_AXIS_WIDTH = 38;
const PAD_X = 16;

function bandColor(band: ReviewBand): string {
  if (band === 'heated') return '#FF7B6B';
  if (band === 'fluctuating') return DOLL_LIGHT_COLORS.home;
  return DOLL_LIGHT_COLORS.out;
}

function pinSymbol(pinType: ReviewCurvePoint['pinType']): string {
  if (pinType === 'peak') return '▲';
  if (pinType === 'ai_intervention') return '✦';
  return '●';
}

function pinTint(point: ReviewCurvePoint): string {
  if (point.pinType === 'peak') return '#FF7B6B';
  if (point.pinType === 'ai_intervention') {
    const key = point.dollLightState as keyof typeof DOLL_LIGHT_COLORS | null;
    return (key && DOLL_LIGHT_COLORS[key]) || DOLL_LIGHT_COLORS.home;
  }
  return DOLL_LIGHT_COLORS.out;
}

interface Segment {
  key: string;
  left: number;
  top: number;
  length: number;
  angleRad: number;
  color: string;
}

function buildSegments(
  points: ReviewCurvePoint[],
  plotWidth: number,
  colorFor: (p: ReviewCurvePoint) => string,
  prefix: string,
): Segment[] {
  if (points.length < 2 || plotWidth <= PAD_X * 2) return [];
  const usableW = plotWidth - PAD_X * 2;
  const coords = points.map((p, idx) => ({
    p,
    x: PAD_X + (idx / (points.length - 1)) * usableW,
    y: getBandYRatio(p.band) * PLOT_HEIGHT,
  }));

  const segments: Segment[] = [];
  for (let i = 0; i < coords.length - 1; i += 1) {
    const a = coords[i];
    const b = coords[i + 1];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const length = Math.hypot(dx, dy);
    const angleRad = Math.atan2(dy, dx);
    segments.push({
      key: `${prefix}-${i}`,
      left: (a.x + b.x) / 2 - length / 2,
      top: (a.y + b.y) / 2 - 1.5,
      length,
      angleRad,
      color: colorFor(b.p),
    });
  }
  return segments;
}

/**
 * Pure React Native `View` + `LinearGradient` communication-tension curve (`ADR-0005` band mode).
 * Zero extra native charting dependencies; supports single/dual view toggle & 3 clickable pin types.
 */
export function TensionCurveChart({
  combined,
  myPerspective,
  partnerPerspective,
  canViewDualSeries,
  viewMode,
  onChangeViewMode,
  onRequestDualUnlock,
  selectedPointId,
  onSelectPoint,
}: TensionCurveChartProps) {
  const mode = useThemeMode();
  const isDark = mode === 'dark';
  const tokens = useThemeTokens();
  const [plotWidth, setPlotWidth] = useState(0);

  const handleLayout = (e: LayoutChangeEvent) => {
    setPlotWidth(e.nativeEvent.layout.width);
  };

  const showDual = viewMode === 'dual' && canViewDualSeries && myPerspective && partnerPerspective;
  const combinedSegments = !showDual
    ? buildSegments(combined, plotWidth, (p) => bandColor(p.band), 'cmb')
    : [];
  const mySegments = showDual
    ? buildSegments(myPerspective, plotWidth, () => '#FF9E6D', 'my')
    : [];
  const partnerDots = (() => {
    if (!showDual || !partnerPerspective || partnerPerspective.length < 2 || plotWidth <= PAD_X * 2) {
      return [];
    }
    const usableW = plotWidth - PAD_X * 2;
    const out: Array<{ key: string; x: number; y: number }> = [];
    for (let i = 0; i < partnerPerspective.length - 1; i += 1) {
      const x1 = PAD_X + (i / (partnerPerspective.length - 1)) * usableW;
      const y1 = getBandYRatio(partnerPerspective[i].band) * PLOT_HEIGHT;
      const x2 = PAD_X + ((i + 1) / (partnerPerspective.length - 1)) * usableW;
      const y2 = getBandYRatio(partnerPerspective[i + 1].band) * PLOT_HEIGHT;
      const dist = Math.hypot(x2 - x1, y2 - y1);
      const steps = Math.max(2, Math.floor(dist / 9));
      for (let s = 0; s <= steps; s += 1) {
        const t = s / steps;
        out.push({
          key: `pd-${i}-${s}`,
          x: x1 + (x2 - x1) * t,
          y: y1 + (y2 - y1) * t,
        });
      }
    }
    return out;
  })();

  const usableW = Math.max(0, plotWidth - PAD_X * 2);
  const firstLabel = combined.length > 0 ? formatOffsetLabel(combined[0].offsetSec) : '开始';
  const midLabel =
    combined.length > 2
      ? formatOffsetLabel(combined[Math.floor(combined.length / 2)].offsetSec)
      : '';
  const lastLabel =
    combined.length > 1 ? formatOffsetLabel(combined[combined.length - 1].offsetSec) : '结束';

  return (
    <View style={styles.wrap}>
      {/* View Toggle */}
      <View
        style={[
          styles.segmented,
          {
            backgroundColor: isDark ? 'rgba(255,244,224,0.06)' : 'rgba(138,94,52,0.08)',
            borderColor: tokens.l1Border,
          },
        ]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ selected: !showDual && viewMode === 'combined' }}
          onPress={() => onChangeViewMode('combined')}
          style={[
            styles.segBtn,
            viewMode === 'combined' && { backgroundColor: tokens.tabBarActiveBg },
          ]}
        >
          <Text
            style={[
              styles.segText,
              { color: viewMode === 'combined' ? tokens.textAccent : tokens.textSecondary },
            ]}
          >
            综合张力曲线
          </Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ selected: viewMode === 'dual' && canViewDualSeries }}
          onPress={() => {
            if (!canViewDualSeries) {
              onRequestDualUnlock();
              return;
            }
            onChangeViewMode('dual');
          }}
          style={[
            styles.segBtn,
            viewMode === 'dual' && canViewDualSeries && { backgroundColor: tokens.tabBarActiveBg },
          ]}
        >
          <Text
            style={[
              styles.segText,
              {
                color:
                  viewMode === 'dual' && canViewDualSeries
                    ? tokens.textAccent
                    : tokens.textSecondary,
              },
            ]}
          >
            {canViewDualSeries ? '各自视角曲线' : '各自视角曲线 🔒'}
          </Text>
        </Pressable>
      </View>

      {/* Chart Canvas */}
      <View style={styles.chartRow}>
        {/* Discrete Band Y-Axis Labels (ADR-0005 Option A) */}
        <View style={styles.yAxis}>
          {(['heated', 'fluctuating', 'calm'] as ReviewBand[]).map((band) => (
            <View key={band} style={styles.yLabelCell}>
              <Text style={[styles.yLabel, { color: bandColor(band) }]}>
                {REVIEW_BAND_LABELS[band]}
              </Text>
            </View>
          ))}
        </View>

        {/* Plot Area with 3 Thermal Bands */}
        <View onLayout={handleLayout} style={styles.plotArea}>
          <LinearGradient
            colors={
              isDark
                ? ['rgba(255,123,107,0.18)', 'rgba(255,176,103,0.10)', 'rgba(111,203,154,0.14)']
                : ['rgba(255,123,107,0.16)', 'rgba(255,176,103,0.12)', 'rgba(111,203,154,0.16)']
            }
            start={{ x: 0, y: 0 }}
            end={{ x: 0, y: 1 }}
            style={[styles.bandBackdrop, { borderColor: tokens.l1Border }]}
          />

          {/* Subtle horizontal band guides */}
          <View style={[styles.guideLine, { top: PLOT_HEIGHT * 0.34, borderColor: tokens.l1Border }]} />
          <View style={[styles.guideLine, { top: PLOT_HEIGHT * 0.66, borderColor: tokens.l1Border }]} />

          {/* Solid line segments (combined or my perspective) */}
          {(showDual ? mySegments : combinedSegments).map((seg) => (
            <View
              key={seg.key}
              pointerEvents="none"
              style={[
                styles.segment,
                {
                  left: seg.left,
                  top: seg.top,
                  width: seg.length,
                  backgroundColor: seg.color,
                  transform: [{ rotate: `${seg.angleRad}rad` }],
                },
              ]}
            />
          ))}

          {/* Dashed dots for partner perspective in dual mode */}
          {partnerDots.map((dot) => (
            <View
              key={dot.key}
              pointerEvents="none"
              style={[
                styles.dashDot,
                {
                  left: dot.x - 2.2,
                  top: dot.y - 2.2,
                  backgroundColor: DOLL_LIGHT_COLORS.presleep,
                },
              ]}
            />
          ))}

          {/* Interactive Sample Dots & 3 Pin Types */}
          {plotWidth > 0 &&
            combined.map((point, idx) => {
              const cx = PAD_X + (combined.length > 1 ? (idx / (combined.length - 1)) * usableW : usableW / 2);
              const cy = getBandYRatio(point.band) * PLOT_HEIGHT;
              const isSelected = selectedPointId === point.id;
              if (!point.pinType) {
                if (showDual) return null;
                return (
                  <View
                    key={point.id}
                    pointerEvents="none"
                    style={[
                      styles.minorDot,
                      {
                        left: cx - 4,
                        top: cy - 4,
                        backgroundColor: bandColor(point.band),
                        borderColor: isDark ? '#24180F' : '#FFF9EE',
                      },
                    ]}
                  />
                );
              }

              const tint = pinTint(point);
              return (
                <Pressable
                  key={point.id}
                  accessibilityRole="button"
                  accessibilityLabel={point.pinLabel ?? '关键节点'}
                  onPress={() => onSelectPoint(point.id)}
                  style={[
                    styles.pinBtn,
                    {
                      left: cx - 16,
                      top: cy - 16,
                      backgroundColor: isSelected ? tint : isDark ? '#2A1D13' : '#FFF9F0',
                      borderColor: tint,
                      transform: [{ scale: isSelected ? 1.15 : 1 }],
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.pinGlyph,
                      { color: isSelected ? '#260F00' : tint },
                    ]}
                  >
                    {pinSymbol(point.pinType)}
                  </Text>
                </Pressable>
              );
            })}
        </View>
      </View>

      {/* X-Axis */}
      <View style={styles.xAxis}>
        <Text style={[styles.xLabel, { color: tokens.textSecondary }]}>{firstLabel}</Text>
        <Text style={[styles.xLabel, { color: tokens.textSecondary }]}>{midLabel}</Text>
        <Text style={[styles.xLabel, { color: tokens.textSecondary }]}>{lastLabel}</Text>
      </View>

      {/* Legend */}
      <View style={styles.legendRow}>
        {showDual ? (
          <>
            <View style={styles.legendItem}>
              <View style={[styles.legendLine, { backgroundColor: '#FF9E6D' }]} />
              <Text style={[styles.legendText, { color: tokens.textSecondary }]}>我的感受</Text>
            </View>
            <View style={styles.legendItem}>
              <View style={[styles.legendDash, { borderColor: DOLL_LIGHT_COLORS.presleep }]} />
              <Text style={[styles.legendText, { color: tokens.textSecondary }]}>
                TA 的感受（虚线）
              </Text>
            </View>
          </>
        ) : (
          <>
            <View style={styles.legendItem}>
              <Text style={[styles.legendPin, { color: '#FF7B6B' }]}>▲</Text>
              <Text style={[styles.legendText, { color: tokens.textSecondary }]}>情绪顶峰</Text>
            </View>
            <View style={styles.legendItem}>
              <Text style={[styles.legendPin, { color: DOLL_LIGHT_COLORS.home }]}>✦</Text>
              <Text style={[styles.legendText, { color: tokens.textSecondary }]}>AI 介入</Text>
            </View>
            <View style={styles.legendItem}>
              <Text style={[styles.legendPin, { color: DOLL_LIGHT_COLORS.out }]}>●</Text>
              <Text style={[styles.legendText, { color: tokens.textSecondary }]}>转折点</Text>
            </View>
          </>
        )}
      </View>
      {showDual ? (
        <Text style={[styles.tempDiffHint, { color: tokens.textAccent }]}>
          看见温差：同一时刻彼此感受到的张力可能并不同频
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 10 },
  segmented: {
    flexDirection: 'row',
    borderRadius: 14,
    borderWidth: 1,
    padding: 3,
    gap: 4,
  },
  segBtn: {
    flex: 1,
    borderRadius: 11,
    paddingVertical: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segText: { fontSize: 12, fontWeight: '600' },
  chartRow: { flexDirection: 'row', alignItems: 'stretch', gap: 6 },
  yAxis: {
    width: Y_AXIS_WIDTH,
    height: PLOT_HEIGHT,
    justifyContent: 'space-between',
    paddingVertical: 14,
  },
  yLabelCell: { alignItems: 'flex-end' },
  yLabel: { fontSize: 11, fontWeight: '600' },
  plotArea: {
    flex: 1,
    height: PLOT_HEIGHT,
    position: 'relative',
  },
  bandBackdrop: {
    ...StyleSheet.absoluteFill,
    borderRadius: 16,
    borderWidth: 1,
  },
  guideLine: {
    position: 'absolute',
    left: 6,
    right: 6,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderStyle: 'dashed',
  },
  segment: {
    position: 'absolute',
    height: 3,
    borderRadius: 1.5,
  },
  dashDot: {
    position: 'absolute',
    width: 4.4,
    height: 4.4,
    borderRadius: 2.2,
  },
  minorDot: {
    position: 'absolute',
    width: 8,
    height: 8,
    borderRadius: 4,
    borderWidth: 1.5,
  },
  pinBtn: {
    position: 'absolute',
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 1.8,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.16,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 },
    elevation: 3,
  },
  pinGlyph: { fontSize: 13, fontWeight: '800', lineHeight: 15 },
  xAxis: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingLeft: Y_AXIS_WIDTH + 10,
    paddingRight: 8,
    marginTop: -4,
  },
  xLabel: { fontSize: 11 },
  legendRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 14,
    alignItems: 'center',
    paddingLeft: 4,
  },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  legendPin: { fontSize: 12, fontWeight: '700' },
  legendLine: { width: 16, height: 3, borderRadius: 1.5 },
  legendDash: { width: 16, height: 0, borderTopWidth: 2, borderStyle: 'dashed' },
  legendText: { fontSize: 11 },
  tempDiffHint: { fontSize: 11, lineHeight: 16, paddingLeft: 4 },
});
