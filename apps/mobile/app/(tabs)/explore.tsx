import { useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { GlassSurface, Screen } from '../../src/components';
import { useCapsules, useStatusCards } from '../../src/providers';
import { isCapsuleDelivered } from '../../src/state/capsule';
import { useThemeMode, useThemeTokens } from '../../src/theme';

const HERO_DARK = require('../../assets/home/hero-scene-dark.png');
const HERO_LIGHT = require('../../assets/home/hero-scene-light.png');

export default function ExploreScreen() {
  const mode = useThemeMode();
  const tokens = useThemeTokens(mode);
  const { myCard, partnerCard } = useStatusCards();
  const { capsules } = useCapsules();
  const [inlineHint, setInlineHint] = useState<string | null>(null);

  const statusCount = (myCard ? 1 : 0) + (partnerCard ? 1 : 0);
  const openedCapsuleCount = capsules.filter(
    (c) => isCapsuleDelivered(c) && c.capsuleOpenedAt !== null,
  ).length;
  const totalCount = statusCount + openedCapsuleCount;

  const latestPreview =
    myCard?.note ??
    partnerCard?.note ??
    (openedCapsuleCount > 0 ? '已拆封的情感胶囊已收录进共同回忆' : '还没有珍藏条目，先去写张状态卡吧');

  return (
    <Screen>
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <Text style={[styles.heading, { color: tokens.textPrimary }]}>一起探索</Text>
        <Text style={[styles.subheading, { color: tokens.textSecondary }]}>
          只放你们可以一起进入的空间和共同记忆。
        </Text>

        {/* Card 1: Immersive Room (Surface L3) */}
        <Pressable onPress={() => setInlineHint('3D 沉浸房间将在 M2 FE-11 接入')}>
          <GlassSurface level="L3" contentStyle={styles.roomCard}>
            <View style={styles.roomCoverWrap}>
              <LinearGradient
                colors={mode === 'dark' ? ['#3D2818', '#1C130C'] : ['#F4DFC6', '#EED1AF']}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={StyleSheet.absoluteFill}
              />
              <Image
                source={mode === 'dark' ? HERO_DARK : HERO_LIGHT}
                style={styles.roomCoverArt}
                resizeMode="contain"
              />
              <LinearGradient
                colors={['transparent', mode === 'dark' ? '#1D140C' : '#F9DAB4']}
                start={{ x: 0, y: 0.45 }}
                end={{ x: 0, y: 1 }}
                style={styles.roomFade}
              />
              <View style={[styles.roomBadge, { backgroundColor: 'rgba(38,24,14,0.72)' }]}>
                <Text style={styles.roomBadgeText}>暖灯书房 · 暗房胶片</Text>
              </View>
            </View>

            <View style={styles.roomBody}>
              <Text style={[styles.roomTitle, { color: tokens.textPrimary }]}>沉浸房间</Text>
              <Text style={[styles.roomSub, { color: tokens.textSecondary }]}>
                2400K 深夜暖灯书房、暗房冲印与 30 张双人共享照片墙
              </Text>
              <Text style={[styles.ctaLink, { color: tokens.textAccent }]}>推门进入 →</Text>
            </View>
          </GlassSurface>
        </Pressable>

        {/* Card 2: Common Memories (Surface L2) */}
        <Pressable onPress={() => setInlineHint('共同回忆时间流将在 M2 FE-12 接入')}>
          <GlassSurface level="L2" contentStyle={styles.memoriesCard}>
            <View style={styles.memoriesTop}>
              <Text style={[styles.memoriesTitle, { color: tokens.textPrimary }]}>共同回忆</Text>
              <View style={[styles.countBadge, { backgroundColor: tokens.tabBarActiveBg }]}>
                <Text style={[styles.countText, { color: tokens.textAccent }]}>
                  共 {totalCount} 条珍藏
                </Text>
              </View>
            </View>

            <View style={styles.chipRow}>
              <View style={[styles.chip, { borderColor: tokens.l1Border }]}>
                <Text style={[styles.chipText, { color: tokens.textSecondary }]}>
                  状态卡片 {statusCount}
                </Text>
              </View>
              <View style={[styles.chip, { borderColor: tokens.l1Border }]}>
                <Text style={[styles.chipText, { color: tokens.textSecondary }]}>
                  情感胶囊 {openedCapsuleCount}
                </Text>
              </View>
              <View style={[styles.chip, { borderColor: tokens.l1Border }]}>
                <Text style={[styles.chipText, { color: tokens.textSecondary }]}>收藏的话 0</Text>
              </View>
            </View>

            <Text
              numberOfLines={2}
              style={[styles.previewText, { color: tokens.textPrimary }]}
            >
              {latestPreview}
            </Text>

            <Text style={[styles.ctaLink, { color: tokens.textAccent }]}>翻开回忆 →</Text>
          </GlassSurface>
        </Pressable>

        {inlineHint ? (
          <Text style={[styles.inlineHint, { color: tokens.textAccent }]}>{inlineHint}</Text>
        ) : null}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  scroll: {
    paddingHorizontal: 18,
    paddingTop: 16,
    paddingBottom: 112,
    gap: 16,
  },
  heading: { fontSize: 26, fontWeight: '700' },
  subheading: { fontSize: 13, marginTop: -8 },
  roomCard: { overflow: 'hidden' },
  roomCoverWrap: {
    height: 176,
    alignItems: 'center',
    justifyContent: 'center',
  },
  roomCoverArt: { width: 220, height: 150 },
  roomFade: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 52,
  },
  roomBadge: {
    position: 'absolute',
    top: 14,
    left: 14,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  roomBadgeText: {
    color: '#FFF9EE',
    fontSize: 11,
    fontWeight: '600',
  },
  roomBody: {
    paddingHorizontal: 18,
    paddingBottom: 18,
    paddingTop: 12,
    gap: 6,
  },
  roomTitle: { fontSize: 20, fontWeight: '700' },
  roomSub: { fontSize: 13, lineHeight: 19 },
  memoriesCard: { padding: 18, gap: 12 },
  memoriesTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  memoriesTitle: { fontSize: 19, fontWeight: '700' },
  countBadge: {
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  countText: { fontSize: 11, fontWeight: '700' },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  chipText: { fontSize: 11, fontWeight: '500' },
  previewText: { fontSize: 13, lineHeight: 19 },
  ctaLink: { fontSize: 14, fontWeight: '700', marginTop: 2 },
  inlineHint: { fontSize: 12, textAlign: 'center' },
});
