import { Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { ArrowRight } from 'lucide-react-native';
import { GlassSurface, Screen } from '../../src/components';
import { useCommonMemories } from '../../src/providers';
import { ROOM_OVERVIEW_COVER } from '../../src/room/roomAssets';
import { useThemeMode, useThemeTokens } from '../../src/theme';

export default function ExploreScreen() {
  const mode = useThemeMode();
  const tokens = useThemeTokens(mode);
  const router = useRouter();
  const { stats } = useCommonMemories();

  const latestPreview =
    stats.latestItem?.body ?? '还没有珍藏条目，先去写张状态卡或拆封欢迎胶囊吧';

  return (
    <Screen>
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <Text style={[styles.heading, { color: tokens.textPrimary }]}>一起探索</Text>
        <Text style={[styles.subheading, { color: tokens.textSecondary }]}>
          只放你们可以一起进入的空间和共同记忆。
        </Text>

        {/* Card 1: Immersive Room (Surface L3) */}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="进入沉浸房间"
          onPress={() => router.push('/room' as never)}
        >
          <GlassSurface level="L3" contentStyle={styles.roomCard}>
            <View style={styles.roomCoverWrap}>
              <Image
                source={ROOM_OVERVIEW_COVER}
                style={styles.roomCover}
                resizeMode="cover"
              />
              <LinearGradient
                colors={['transparent', mode === 'dark' ? '#1D140C' : '#F9DAB4']}
                start={{ x: 0, y: 0.45 }}
                end={{ x: 0, y: 1 }}
                style={styles.roomFade}
              />
              <View style={[styles.roomBadge, { backgroundColor: 'rgba(38,24,14,0.78)' }]}>
                <Text style={styles.roomBadgeText}>暖灯书房 · 暗房胶片</Text>
              </View>
            </View>

            <View style={styles.roomBody}>
              <Text style={[styles.roomTitle, { color: tokens.textPrimary }]}>沉浸房间</Text>
              <Text style={[styles.roomSub, { color: tokens.textSecondary }]}>
                2400K 深夜暖灯书房、暗房冲印与 30 张双人共享照片墙
              </Text>
              <View style={styles.ctaLinkRow}>
                <Text style={[styles.ctaLink, { color: tokens.textAccent }]}>推门进入</Text>
                <ArrowRight size={15} color={tokens.textAccent} strokeWidth={2.2} />
              </View>
            </View>
          </GlassSurface>
        </Pressable>

        {/* Card 2: Common Memories (Surface L2) */}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="翻开共同回忆"
          onPress={() => router.push('/memories' as never)}
        >
          <GlassSurface level="L2" contentStyle={styles.memoriesCard}>
            <View style={styles.memoriesTop}>
              <Text style={[styles.memoriesTitle, { color: tokens.textPrimary }]}>共同回忆</Text>
              <View style={[styles.countBadge, { backgroundColor: tokens.tabBarActiveBg }]}>
                <Text style={[styles.countText, { color: tokens.textAccent }]}>
                  共 {stats.total} 条珍藏
                </Text>
              </View>
            </View>

            <View style={styles.chipRow}>
              <View style={[styles.chip, { borderColor: tokens.l1Border }]}>
                <Text style={[styles.chipText, { color: tokens.textSecondary }]}>
                  状态卡片 {stats.statusCardCount}
                </Text>
              </View>
              <View style={[styles.chip, { borderColor: tokens.l1Border }]}>
                <Text style={[styles.chipText, { color: tokens.textSecondary }]}>
                  情感胶囊 {stats.capsuleCount}
                </Text>
              </View>
              <View style={[styles.chip, { borderColor: tokens.l1Border }]}>
                <Text style={[styles.chipText, { color: tokens.textSecondary }]}>
                  收藏的话 {stats.favoriteCount}
                </Text>
              </View>
            </View>

            <Text
              numberOfLines={2}
              style={[styles.previewText, { color: tokens.textPrimary }]}
            >
              {latestPreview}
            </Text>

            <View style={styles.ctaLinkRow}>
                <Text style={[styles.ctaLink, { color: tokens.textAccent }]}>翻开回忆</Text>
                <ArrowRight size={15} color={tokens.textAccent} strokeWidth={2.2} />
              </View>
          </GlassSurface>
        </Pressable>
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
  // Explicit 100% sizing: absoluteFill Image renders at intrinsic
  // asset size on Web, showing only a dark corner slice.
  roomCover: { position: 'absolute', left: 0, top: 0, width: '100%', height: '100%' },
  roomCoverWrap: {
    height: 184,
    overflow: 'hidden',
  },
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
  ctaLinkRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 2 },
  ctaLink: { fontSize: 14, fontWeight: '700' },
});
