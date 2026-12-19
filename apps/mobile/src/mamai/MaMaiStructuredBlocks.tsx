import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { GlassSurface } from '../components/GlassSurface';
import { useThemeTokens } from '../theme';
import type { MaMaiStructuredBlock } from './structuredBlocks';

export interface MaMaiStructuredBlocksProps {
  blocks: MaMaiStructuredBlock[];
  /** Draft card tap: bring the text into the composer draft (never auto-send). */
  onDraftSelect?: (text: string) => void;
  /** Iceberg option tap: the user's explicit answer, sent as their message. */
  onIcebergSelect?: (label: string) => void;
}

/**
 * Structured rich-text blocks inside a MaMai reply (spec.md §2.3.9):
 * comparison table, MI×EFT iceberg progressive choice, tappable draft card.
 * Blocks never expose emotion labels or numeric scores (ADR-0005).
 */
export function MaMaiStructuredBlocks({
  blocks,
  onDraftSelect,
  onIcebergSelect,
}: MaMaiStructuredBlocksProps) {
  const tokens = useThemeTokens();
  const [pickedByBlock, setPickedByBlock] = useState<Record<number, string>>({});

  return (
    <View style={styles.wrap}>
      {blocks.map((block, blockIndex) => {
        if (block.type === 'comparison_table') {
          return (
            <GlassSurface key={blockIndex} level="L1" opaque contentStyle={styles.card}>
              {block.title ? (
                <Text style={[styles.cardTitle, { color: tokens.textPrimary }]}>{block.title}</Text>
              ) : null}
              <View style={styles.tableRow}>
                {block.columns.map((column, i) => (
                  <Text
                    key={i}
                    style={[styles.tableCell, styles.tableHead, { color: tokens.textAccent }]}
                  >
                    {column}
                  </Text>
                ))}
              </View>
              {block.rows.map((row, rowIndex) => (
                <View key={rowIndex} style={[styles.tableRow, { borderTopColor: tokens.l1Border }]}>
                  {row.map((cell, cellIndex) => (
                    <Text
                      key={cellIndex}
                      style={[styles.tableCell, { color: tokens.textPrimary }]}
                    >
                      {cell}
                    </Text>
                  ))}
                </View>
              ))}
            </GlassSurface>
          );
        }

        if (block.type === 'iceberg_choice') {
          const picked = pickedByBlock[blockIndex];
          return (
            <GlassSurface key={blockIndex} level="L1" opaque contentStyle={styles.card}>
              <Text style={[styles.cardTitle, { color: tokens.textPrimary }]}>{block.prompt}</Text>
              {block.options.map((option) => {
                const isPicked = picked === option.id;
                return (
                  <Pressable
                    key={option.id}
                    disabled={picked !== undefined}
                    onPress={() => {
                      setPickedByBlock((prev) => ({ ...prev, [blockIndex]: option.id }));
                      onIcebergSelect?.(option.label);
                    }}
                    style={[
                      styles.option,
                      {
                        borderColor: isPicked ? tokens.textAccent : tokens.l1Border,
                        backgroundColor: isPicked ? tokens.tabBarActiveBg : 'transparent',
                      },
                    ]}
                  >
                    <Text style={[styles.optionLabel, { color: tokens.textPrimary }]}>
                      {option.label}
                    </Text>
                    {isPicked && option.hint ? (
                      <Text style={[styles.optionHint, { color: tokens.textSecondary }]}>
                        {option.hint}
                      </Text>
                    ) : null}
                  </Pressable>
                );
              })}
            </GlassSurface>
          );
        }

        return (
          <Pressable key={blockIndex} onPress={() => onDraftSelect?.(block.text)}>
            <GlassSurface level="L2" opaque contentStyle={styles.card}>
              <Text style={[styles.cardTitle, { color: tokens.textAccent }]}>
                {block.title ?? '可以这样说'}
              </Text>
              <Text style={[styles.draftText, { color: tokens.textPrimary }]}>{block.text}</Text>
              <Text style={[styles.draftHint, { color: tokens.textSecondary }]}>
                点按带入输入框，改好再发
              </Text>
            </GlassSurface>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 10, marginTop: 8 },
  card: { padding: 14, gap: 8 },
  cardTitle: { fontSize: 14, fontWeight: '700' },
  tableRow: { flexDirection: 'row', gap: 10, paddingVertical: 6, borderTopWidth: StyleSheet.hairlineWidth },
  tableCell: { flex: 1, fontSize: 13, lineHeight: 18 },
  tableHead: { fontWeight: '700' },
  option: { borderWidth: 1, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 10, gap: 4 },
  optionLabel: { fontSize: 14 },
  optionHint: { fontSize: 12, lineHeight: 17 },
  draftText: { fontSize: 14, lineHeight: 20 },
  draftHint: { fontSize: 11 },
});
