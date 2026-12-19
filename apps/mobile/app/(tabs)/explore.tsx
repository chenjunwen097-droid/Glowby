import { Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { ArrowRight, Image as ImageIcon } from 'lucide-react-native';
import { GlassSurface, Screen } from '../../src/components';
import { useCommonMemories } from '../../src/providers';
import { ROOM_OVERVIEW_COVER } from '../../src/room/roomAssets';
import { useThemeMode, useThemeTokens, type ThemeMode } from '../../src/theme';

function formatMemoryShortTime(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Pure RN stacked polaroid deck illustration matching dark & light design references. */
function MemoriesDeckArt({ mode }: { mode: ThemeMode }) {
  const isDark = mode === 'dark';
  const haloBg = isDark ? 'rgba(210,164,104,0.16)' : 'rgba(212,162,102,0.18)';
  const backLeftBg = isDark ? '#322923' : '#EFE0C9';
  const backRightBg = isDark ? '#2A3342' : '#E9D6BA';
  const backBorder = isDark ? 'rgba(255,244,224,0.20)' : 'rgba(138,94,52,0.18)';
  const frontBg = isDark ? '#231D19' : '#FFFBF3';
  const frontBorder = isDark ? 'rgba(243,211,156,0.38)' : 'rgba(166,118,68,0.24)';
  const photoBg = isDark ? '#433326' : '#F2E4CE';
  const sunColor = isDark ? '#E8B878' : '#D99345';
  const lineLong = isDark ? 'rgba(255,244,224,0.52)' : 'rgba(130,90,52,0.36)';
  const lineShort = isDark ? 'rgba(255,244,224,0.32)' : 'rgba(130,90,52,0.22)';

  return (
    <View style={styles.deckWrap} pointerEvents="none">
      <View style={[styles.deckHalo, { backgroundColor: haloBg }]} />
      <View
        style={[
          styles.deckBackCard,
          styles.deckBackLeft,
          { backgroundColor: backLeftBg, borderColor: backBorder },
        ]}
      />
      <View
        style={[
          styles.deckBackCard,
          styles.deckBackRight,
          { backgroundColor: backRightBg, borderColor: backBorder },
        ]}
      />
      <View
        style={[
          styles.deckFrontCard,
          { backgroundColor: frontBg, borderColor: frontBorder },
        ]}
      >
        <View style={[styles.deckPhotoBox, { backgroundColor: photoBg }]}>
          <View style={[styles.deckSunDot, { backgroundColor: sunColor }]} />
        </View>
        <View style={styles.deckLines}>
          <View style={[styles.deckLineLong, { backgroundColor: lineLong }]} />
          <View style={[styles.deckLineShort, { backgroundColor: lineShort }]} />
        </View>
      </View>
    </View>
  );
}

export default function ExploreScreen() {
  const mode = useThemeMode();
  const tokens = useThemeTokens(mode);
  const router = useRouter();
  const { stats } = useCommonMemories();

  const latestTitle =
    stats.latestItem?.title?.trim() ||
    stats.latestItem?.body?.trim() ||
    '先去写张状态卡或拆封胶囊吧';
  const latestTime = formatMemoryShortTime(stats.latestItem?.createdAt);
  const isDark = mode === 'dark';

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

        {/* Card 2: Common Memories (Surface L2 — rebuilt stacked polaroid layout) */}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="翻开共同回忆"
          onPress={() => router.push('/memories' as never)}
        >
          <GlassSurface level="L2" contentStyle={styles.memoriesCard}>
            <View style={styles.memoriesTopRow}>
              <View
                style={[
                  styles.memoriesBadge,
                  {
                    backgroundColor: isDark ? 'rgba(218,162,92,0.16)' : '#F5E8D5',
                    borderColor: isDark ? 'rgba(243,211,156,0.28)' : 'rgba(184,116,42,0.20)',
                  },
                ]}
              >
                <ImageIcon size={13} color={tokens.textAccent} strokeWidth={2} />
                <Text style={[styles.countText, { color: tokens.textAccent }]}>
                  共 {stats.total} 条珍藏
                </Text>
              </View>
              <MemoriesDeckArt mode={mode} />
            </View>

            <View style={styles.memoriesHeadingBlock}>
              <Text style={[styles.memoriesTitle, { color: tokens.textPrimary }]}>共同回忆</Text>
              <Text style={[styles.memoriesSub, { color: tokens.textSecondary }]}>
                状态卡片、情感胶囊和你们收藏的话，都在这里。
              </Text>
            </View>

            <View style={styles.chipRow}>
              {[
                `状态卡片 ${stats.statusCardCount}`,
                `情感胶囊 ${stats.capsuleCount}`,
                `收藏的话 ${stats.favoriteCount}`,
              ].map((label) => (
                <View
                  key={label}
                  style={[
                    styles.chip,
                    {
                      borderColor: tokens.l1Border,
                      backgroundColor: isDark ? 'rgba(255,244,224,0.06)' : '#F4EBDE',
                    },
                  ]}
                >
                  <Text style={[styles.chipText, { color: tokens.textPrimary }]}>{label}</Text>
                </View>
              ))}
            </View>

            <View
              style={[
                styles.latestStrip,
                {
                  borderColor: tokens.l1Border,
                  backgroundColor: isDark ? 'rgba(20,14,10,0.42)' : '#F8EFE3',
                },
              ]}
            >
              <View
                style={[
                  styles.latestTag,
                  {
                    backgroundColor: isDark ? 'rgba(218,162,92,0.20)' : '#F3E1C8',
                  },
                ]}
              >
                <Text style={[styles.latestTagText, { color: tokens.textAccent }]}>
                  最近珍藏
                </Text>
              </View>
              <Text
                numberOfLines={1}
                style={[styles.latestTitle, { color: tokens.textPrimary }]}
              >
                {latestTitle}
              </Text>
              {latestTime ? (
                <Text style={[styles.latestTime, { color: tokens.textSecondary }]}>
                  {latestTime}
                </Text>
              ) : null}
            </View>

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
    paddingTop: 14,
    paddingBottom: 92,
    gap: 14,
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
  memoriesCard: { padding: 20, gap: 14 },
  memoriesTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    minHeight: 96,
  },
  memoriesBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  countText: { fontSize: 12, fontWeight: '600' },
  deckWrap: {
    width: 112,
    height: 98,
    alignItems: 'center',
    justifyContent: 'center',
  },
  deckHalo: {
    position: 'absolute',
    width: 96,
    height: 96,
    borderRadius: 48,
  },
  deckBackCard: {
    position: 'absolute',
    width: 68,
    height: 82,
    borderRadius: 14,
    borderWidth: 1,
  },
  deckBackLeft: {
    transform: [{ translateX: -12 }, { translateY: 2 }, { rotate: '-13deg' }],
  },
  deckBackRight: {
    transform: [{ translateX: 12 }, { translateY: 2 }, { rotate: '12deg' }],
  },
  deckFrontCard: {
    width: 68,
    height: 86,
    borderRadius: 14,
    borderWidth: 1,
    padding: 7,
    gap: 8,
    justifyContent: 'space-between',
  },
  deckPhotoBox: {
    flex: 1,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  deckSunDot: {
    width: 18,
    height: 18,
    borderRadius: 9,
  },
  deckLines: {
    gap: 4,
    paddingHorizontal: 2,
    paddingBottom: 2,
  },
  deckLineLong: {
    height: 3.5,
    width: '78%',
    borderRadius: 2,
  },
  deckLineShort: {
    height: 3.5,
    width: '50%',
    borderRadius: 2,
  },
  memoriesHeadingBlock: { gap: 4, marginTop: -8 },
  memoriesTitle: { fontSize: 25, fontWeight: '700' },
  memoriesSub: { fontSize: 13, lineHeight: 19 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    borderWidth: 1,
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  chipText: { fontSize: 12, fontWeight: '500' },
  latestStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  latestTag: {
    borderRadius: 10,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  latestTagText: { fontSize: 11, fontWeight: '700' },
  latestTitle: { flex: 1, fontSize: 13, fontWeight: '600' },
  latestTime: { fontSize: 11, fontWeight: '500' },
  ctaLinkRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 2 },
  ctaLink: { fontSize: 14, fontWeight: '700' },
});
