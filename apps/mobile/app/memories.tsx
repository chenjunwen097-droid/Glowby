import { useState } from 'react';
import { Image, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { EMOTION_ASSETS } from '../src/assets/emotionAssets';
import { GlassSurface, LocalDemoBanner, Screen } from '../src/components';
import { useCommonMemories } from '../src/providers';
import { formatCapsuleTimestamp } from '../src/state/capsule';
import {
  MEMORY_FILTER_OPTIONS,
  MEMORY_KIND_LABELS,
  filterCommonMemories,
  type MemoryFilter,
  type MemoryItem,
} from '../src/state/commonMemories';
import { EMOTION_LABELS } from '../src/state/statusCard';
import { useThemeTokens } from '../src/theme';

export default function CommonMemoriesScreen() {
  const tokens = useThemeTokens();
  const router = useRouter();
  const { items, stats, removeFromMemories } = useCommonMemories();

  const [filter, setFilter] = useState<MemoryFilter>('all');
  const [confirmRemoveItem, setConfirmRemoveItem] = useState<MemoryItem | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const visibleItems = filterCommonMemories(items, filter);

  return (
    <Screen safeAreaBottom>
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <Pressable onPress={() => router.back()} style={styles.backRow}>
          <Text style={[styles.backText, { color: tokens.textAccent }]}>‹ 返回</Text>
        </Pressable>

        <View style={styles.headerRow}>
          <View style={styles.headerText}>
            <Text style={[styles.heading, { color: tokens.textPrimary }]}>共同回忆</Text>
            <Text style={[styles.subheading, { color: tokens.textSecondary }]}>
              只读纪念时间流（本机演示聚合）
            </Text>
          </View>
          <View style={[styles.totalBadge, { backgroundColor: tokens.tabBarActiveBg }]}>
            <Text style={[styles.totalText, { color: tokens.textAccent }]}>
              共 {stats.total} 条
            </Text>
          </View>
        </View>

        <LocalDemoBanner subject="共同回忆" />

        {/* Filter Chips */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterRow}
        >
          {MEMORY_FILTER_OPTIONS.map((opt) => {
            const active = opt.key === filter;
            return (
              <Pressable
                key={opt.key}
                onPress={() => setFilter(opt.key)}
                style={[
                  styles.filterChip,
                  { borderColor: tokens.l1Border },
                  active && {
                    backgroundColor: tokens.tabBarActiveBg,
                    borderColor: tokens.textAccent,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.filterText,
                    { color: active ? tokens.textAccent : tokens.textSecondary },
                  ]}
                >
                  {opt.label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {notice ? <Text style={[styles.notice, { color: tokens.textAccent }]}>{notice}</Text> : null}

        {visibleItems.length === 0 ? (
          <GlassSurface level="L1" contentStyle={styles.emptyCard}>
            <Text style={[styles.emptyTitle, { color: tokens.textPrimary }]}>
              暂时还没有这类珍藏
            </Text>
            <Text style={[styles.emptySub, { color: tokens.textSecondary }]}>
              本机演示期间，保存状态卡片、拆封胶囊或收藏的话只会沉淀在这台设备上
            </Text>
          </GlassSurface>
        ) : (
          <View style={styles.list}>
            {visibleItems.map((item) => (
              <GlassSurface key={item.id} level="L1" contentStyle={styles.memoryCard}>
                <View style={styles.cardTop}>
                  <View style={styles.cardMetaLeft}>
                    {item.emotion ? (
                      <Image source={EMOTION_ASSETS[item.emotion]} style={styles.emotionIcon} />
                    ) : null}
                    <View>
                      <Text style={[styles.cardTitle, { color: tokens.textPrimary }]}>
                        {item.title}
                        {item.isWelcomeDemo
                          ? ' · 演示'
                          : item.isLocalSimulated
                            ? ' · 本机模拟'
                            : ''}
                      </Text>
                      <Text style={[styles.cardSub, { color: tokens.textSecondary }]}>
                        {MEMORY_KIND_LABELS[item.kind]}
                        {item.emotion ? ` · ${EMOTION_LABELS[item.emotion]}` : ''}
                      </Text>
                    </View>
                  </View>
                  <Text style={[styles.timeText, { color: tokens.textSecondary }]}>
                    {formatCapsuleTimestamp(item.createdAt)}
                  </Text>
                </View>

                {item.photoUrl ? (
                  <Image source={{ uri: item.photoUrl }} style={styles.photo} />
                ) : null}

                <Text style={[styles.bodyText, { color: tokens.textPrimary }]}>{item.body}</Text>

                <View style={styles.cardFooter}>
                  <Text style={[styles.readonlyTag, { color: tokens.textSecondary }]}>
                    只读纪念
                  </Text>
                  <Pressable onPress={() => setConfirmRemoveItem(item)} hitSlop={8}>
                    <Text style={[styles.removeText, { color: tokens.textSecondary }]}>
                      从回忆中移除
                    </Text>
                  </Pressable>
                </View>
              </GlassSurface>
            ))}
          </View>
        )}
      </ScrollView>

      {/* Opaque Non-Destructive Removal Confirmation */}
      <Modal
        transparent
        animationType="fade"
        visible={confirmRemoveItem !== null}
        onRequestClose={() => setConfirmRemoveItem(null)}
      >
        <View style={styles.modalBackdrop}>
          <GlassSurface
            level="L2"
            opaque
            borderRadius={24}
            style={styles.modalOuter}
            contentStyle={styles.modalCard}
          >
            <Text style={[styles.modalTitle, { color: tokens.textPrimary }]}>
              从共同回忆中移除？
            </Text>
            <Text style={[styles.modalHint, { color: tokens.textSecondary }]}>
              仅从共同回忆聚合时间流中隐藏这条记录，不会删除原伴侣聊天消息、状态卡或情感胶囊。
            </Text>
            <View style={styles.modalActions}>
              <Pressable
                onPress={() => setConfirmRemoveItem(null)}
                style={[styles.modalBtn, { borderColor: tokens.l1Border }]}
              >
                <Text style={{ color: tokens.textSecondary }}>取消</Text>
              </Pressable>
              <Pressable
                onPress={() => {
                  if (confirmRemoveItem) {
                    removeFromMemories(confirmRemoveItem);
                    setNotice('本机演示：已在本机隐藏这条回忆，不会同步给对方（原聊天消息未删除）');
                  }
                  setConfirmRemoveItem(null);
                }}
                style={[styles.modalBtn, { borderColor: '#F28B82' }]}
              >
                <Text style={{ color: '#F28B82', fontWeight: '600' }}>确认移除</Text>
              </Pressable>
            </View>
          </GlassSurface>
        </View>
      </Modal>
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
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
  },
  headerText: { flex: 1, gap: 4 },
  heading: { fontSize: 26, fontWeight: '700' },
  subheading: { fontSize: 12 },
  totalBadge: {
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 5,
    marginTop: 4,
  },
  totalText: { fontSize: 12, fontWeight: '700' },
  filterRow: { gap: 8, paddingVertical: 2 },
  filterChip: {
    borderWidth: 1,
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 7,
  },
  filterText: { fontSize: 13, fontWeight: '600' },
  notice: { fontSize: 12, textAlign: 'center' },
  list: { gap: 12 },
  memoryCard: { padding: 16, gap: 10 },
  cardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  cardMetaLeft: { flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 },
  emotionIcon: { width: 30, height: 30 },
  cardTitle: { fontSize: 14, fontWeight: '700' },
  cardSub: { fontSize: 11 },
  timeText: { fontSize: 11 },
  photo: { width: '100%', height: 160, borderRadius: 14 },
  bodyText: { fontSize: 14, lineHeight: 22 },
  cardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 2,
  },
  readonlyTag: { fontSize: 11 },
  removeText: { fontSize: 12, fontWeight: '500' },
  emptyCard: { padding: 24, alignItems: 'center', gap: 8 },
  emptyTitle: { fontSize: 15, fontWeight: '600' },
  emptySub: { fontSize: 12, textAlign: 'center', lineHeight: 19 },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(10,6,3,0.68)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  modalOuter: { width: '100%', maxWidth: 340 },
  modalCard: { padding: 22, gap: 12 },
  modalTitle: { fontSize: 17, fontWeight: '700' },
  modalHint: { fontSize: 13, lineHeight: 20 },
  modalActions: { flexDirection: 'row', gap: 10, marginTop: 6 },
  modalBtn: {
    flex: 1,
    height: 42,
    borderRadius: 21,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
