import { useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Image,
  type ImageSourcePropType,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { CircleX, PenLine, X } from 'lucide-react-native';
import { EMOTION_ASSETS } from '../../src/assets/emotionAssets';
import { DollGlowDot, GlassSurface, Screen } from '../../src/components';
import { AdaptiveStatusPhoto } from '../../src/components/AdaptiveStatusPhoto';
import { AppIcon } from '../../src/components/AppIcon';
import type { StatusCardDto } from '../../src/contracts/api';
import { useAuth, useDoll, useStatusCards } from '../../src/providers';
import {
  EMOTION_LABELS,
  getHomeStatusLayout,
  getRemainingHoursLabel,
  isStatusCardActive,
} from '../../src/state/statusCard';
import { resolvePartnerLamp } from '../../src/state/dollLight';
import { useThemeMode, useThemeTokens, type ThemeMode } from '../../src/theme';
import {
  HOME_ARTIFACT,
  computeArtifactBreathRatio,
  getHomeArtifactVisual,
} from '../../src/theme/homeArtifact';

const AMBIENT_GLOW = require('../../assets/home/amber-glow-soft.png');
const MAMAI_AVATAR = require('../../assets/images/mamai-avatar.png');
const HERO_DARK = require('../../assets/home/hero-scene-dark.png');
const HERO_LIGHT = require('../../assets/home/hero-scene-light.png');
const ARTIFACT_DOLL_DARK = require('../../assets/home/artifact-doll-dark.png');
const ARTIFACT_DOLL_LIGHT = require('../../assets/home/artifact-doll-light.png');
const ARTIFACT_CAPSULE_DARK = require('../../assets/home/artifact-capsule-dark.png');
const ARTIFACT_CAPSULE_LIGHT = require('../../assets/home/artifact-capsule-light.png');

/**
 * 首页双卡入口资产 (#71): 92dp 本体静止保锐利, 底层 halo 按全局呼吸
 * 口径 (4s / 下限 0.15) 呼吸并以 delayMs 错峰; 浅色加柔和底衬盘
 * 拉开奶油色主体与奶油卡面的边缘对比。减动效时停在中位静态光晕。
 */
function QuickArtifact({
  source,
  mode,
  glowColor,
  delayMs,
}: {
  source: ImageSourcePropType;
  mode: ThemeMode;
  glowColor: string;
  delayMs: number;
}) {
  const visual = getHomeArtifactVisual(mode);
  const progress = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    let cancelled = false;
    let animation: Animated.CompositeAnimation | null = null;
    const halfPeriod = HOME_ARTIFACT.breathPeriodMs / 2;
    const step = (toValue: number) =>
      Animated.timing(progress, {
        toValue,
        duration: halfPeriod,
        easing: Easing.inOut(Easing.cubic),
        useNativeDriver: true,
      });
    const startLoop = () => {
      if (cancelled) return;
      animation = Animated.sequence([
        Animated.delay(delayMs),
        Animated.loop(Animated.sequence([step(1), step(0)])),
      ]);
      animation.start();
    };
    void AccessibilityInfo.isReduceMotionEnabled()
      .then((reduced) => {
        if (cancelled) return;
        if (reduced) {
          progress.setValue(0.65);
          return;
        }
        startLoop();
      })
      .catch(startLoop);
    return () => {
      cancelled = true;
      animation?.stop();
    };
  }, [delayMs, progress]);

  const haloOpacity = progress.interpolate({
    inputRange: [0, 0.5, 1],
    outputRange: [0, 0.5, 1].map(
      (p) => visual.haloPeakOpacity * computeArtifactBreathRatio(p),
    ),
  });
  const haloScale = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [0.94, 1.06],
  });

  return (
    <View style={styles.artifactWrap}>
      <Animated.Image
        source={AMBIENT_GLOW}
        tintColor={glowColor}
        style={[
          styles.artifactHalo,
          {
            width: visual.haloSize,
            height: visual.haloSize,
            opacity: haloOpacity,
            transform: [{ scale: haloScale }],
          },
        ]}
        resizeMode="contain"
        pointerEvents="none"
      />
      {visual.backdropColor ? (
        <View
          pointerEvents="none"
          style={[
            styles.artifactBackdrop,
            {
              backgroundColor: visual.backdropColor,
              borderColor: visual.backdropBorderColor ?? 'transparent',
            },
          ]}
        />
      ) : null}
      <Image source={source} style={styles.artifactIcon} resizeMode="contain" />
    </View>
  );
}

export default function HomeScreen() {
  const mode = useThemeMode();
  const tokens = useThemeTokens(mode);
  const router = useRouter();
  const { height } = useWindowDimensions();
  const compact = height < 760;

  const { tier, requestAccess } = useAuth();
  const { myState, partnerState, partnerStateKnown, dndEnabled } = useDoll();
  const partnerLamp = resolvePartnerLamp(tier, partnerState, partnerStateKnown);
  const { myCard, partnerCard, removeMyCard } = useStatusCards();

  const [selectedCard, setSelectedCard] = useState<{
    card: StatusCardDto;
    isOwn: boolean;
  } | null>(null);
  const [confirmingRemove, setConfirmingRemove] = useState(false);

  const closeSelectedCard = () => {
    setConfirmingRemove(false);
    setSelectedCard(null);
  };
  const layout = getHomeStatusLayout(myCard, partnerCard);

  const handleMaMaiShortcut = () => {
    const decision = requestAccess('mamai_chat', '/mamai');
    if (decision.outcome === 'allow') {
      router.push('/mamai' as never);
    }
  };

  return (
    <Screen>
      <ScrollView
        contentContainerStyle={[
          styles.scroll,
          { gap: compact ? 18 : 26, paddingTop: compact ? 12 : 20 },
        ]}
        showsVerticalScrollIndicator={false}
      >
        {/* 1. Top Brand Header */}
        <View style={styles.headerRow}>
          <View style={styles.brandLeft}>
            <View>
              <Text style={[styles.brandTitle, { color: tokens.textPrimary }]}>TimeMate</Text>
              <Text style={[styles.brandSub, { color: tokens.textSecondary }]}>
                在意彼此，也照顾自己
              </Text>
            </View>
          </View>

          <View style={styles.headerRight}>
            <View style={styles.dollStack}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="查看 TA 的灯语状态"
                onPress={() => router.push('/doll/light' as never)}
                style={[styles.statusPill, { backgroundColor: tokens.surfaceL1Bg, borderColor: tokens.l1Border }]}
              >
                <DollGlowDot state={partnerLamp.dotState} size={8} />
                <Text style={[styles.pillText, { color: tokens.textSecondary }]}>
                  {partnerLamp.label}
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="查看我的灯语状态"
                onPress={() => router.push('/doll/light' as never)}
                style={[styles.statusPill, { backgroundColor: tokens.surfaceL1Bg, borderColor: tokens.l1Border }]}
              >
                <DollGlowDot state={myState} dndEnabled={dndEnabled} size={8} />
                <Text style={[styles.pillText, { color: tokens.textPrimary }]}>你状态</Text>
              </Pressable>
            </View>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="打开麦麦私密对话"
              onPress={handleMaMaiShortcut}
              style={[styles.mamaiBtn, { borderColor: tokens.l1Border, backgroundColor: tokens.mamaiBtnBg }]}
            >
              <Image source={MAMAI_AVATAR} style={styles.mamaiAvatar} resizeMode="contain" />
            </Pressable>
          </View>
        </View>

        {/* 2. Hero Main Card (Surface L3) */}
        <GlassSurface
          level="L3"
          contentStyle={[styles.heroCard, { paddingVertical: compact ? 20 : 28 }]}
        >
          <View style={styles.heroLeft}>
            <View style={styles.heroTextWrap}>
              <Text style={[styles.heroTitle, { color: tokens.textPrimary }]}>
                今天过得怎么样？
              </Text>
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.85}
                style={[styles.heroSub, { color: tokens.textSecondary }]}
              >
                选一张照片和心情，分享你的状态
              </Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="写下此刻心情"
              onPress={() => router.push('/emotion/card' as never)}
              style={[
                styles.heroCtaWrap,
                { shadowColor: tokens.ctaBloomColor },
              ]}
            >
              <LinearGradient
                colors={tokens.ctaGradient}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={styles.heroCta}
              >
                <View
                  pointerEvents="none"
                  style={[styles.heroCtaHighlight, { backgroundColor: tokens.ctaHighlight }]}
                />
                <Text style={styles.heroCtaText}>写下此刻心情 ›</Text>
              </LinearGradient>
            </Pressable>
          </View>
          <View style={styles.heroArtWrap}>
            <Image
              source={AMBIENT_GLOW}
              tintColor={tokens.glowWarmColor}
              style={[styles.heroHalo, { opacity: mode === 'dark' ? 0.62 : 0.5 }]}
              resizeMode="contain"
              pointerEvents="none"
            />
            <Image
              source={mode === 'dark' ? HERO_DARK : HERO_LIGHT}
              style={[styles.heroArt, compact && styles.heroArtCompact]}
              resizeMode="contain"
            />
          </View>
        </GlassSurface>

        {/* 3. Your Status Section (48h TTL) */}
        <View style={styles.sectionBlock}>
          <View style={styles.sectionHeader}>
            <Text style={[styles.sectionTitle, { color: tokens.textPrimary }]}>你们的状态</Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="写状态卡，本机演示不会同步，48 小时后下线"
              onPress={() => router.push('/emotion/card' as never)}
            >
              <Text style={[styles.sectionMeta, { color: tokens.textSecondary }]}>
                本机演示 · 不会同步 · 48 小时后下线 ›
              </Text>
            </Pressable>
          </View>

          {layout === 'empty' ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="还没有状态卡，点这里写下此刻心情"
              onPress={() => router.push('/emotion/card' as never)}
            >
              <GlassSurface level="L1" contentStyle={styles.emptyStatusCard}>
                <AppIcon name="cloudUpload" mode={mode} size={30} />
                <View style={styles.emptyTextWrap}>
                  <Text style={[styles.emptyTitle, { color: tokens.textPrimary }]}>
                    还没有此刻的状态卡片
                  </Text>
                  <Text style={[styles.emptySub, { color: tokens.textSecondary }]}>
                    点这里留下一句今天的心情或照片（本机演示，48 小时后下线，不会同步给 TA）
                  </Text>
                </View>
              </GlassSurface>
            </Pressable>
          ) : layout === 'single' ? (
            (() => {
              const activeCard = isStatusCardActive(myCard) ? myCard : partnerCard;
              if (!activeCard) return null;
              const isOwn = activeCard.id === myCard?.id;
              return (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`查看${isOwn ? '我' : 'TA'}的状态卡：${EMOTION_LABELS[activeCard.emotion]}`}
                  onPress={() => setSelectedCard({ card: activeCard, isOwn })}
                >
                  <GlassSurface level="L2" contentStyle={styles.singleStatusCard}>
                    <Image
                      source={EMOTION_ASSETS[activeCard.emotion]}
                      style={styles.statusEmotionIcon}
                    />
                    <View style={styles.singleStatusBody}>
                      <View style={styles.statusTopLine}>
                        <Text style={[styles.statusOwner, { color: tokens.textAccent }]}>
                          {isOwn ? '我' : 'TA'} · {EMOTION_LABELS[activeCard.emotion]}
                        </Text>
                        <Text style={[styles.statusRemaining, { color: tokens.textSecondary }]}>
                          {getRemainingHoursLabel(activeCard)}
                        </Text>
                      </View>
                      <Text
                        numberOfLines={2}
                        style={[styles.statusNote, { color: tokens.textPrimary }]}
                      >
                        {activeCard.note}
                      </Text>
                    </View>
                    {activeCard.photoUrl ? (
                      <Image source={{ uri: activeCard.photoUrl }} style={styles.singleThumb} />
                    ) : null}
                  </GlassSurface>
                </Pressable>
              );
            })()
          ) : (
            <View style={styles.pairRow}>
              {[
                { card: myCard, isOwn: true, label: '我' },
                { card: partnerCard, isOwn: false, label: 'TA' },
              ].map((item) => {
                if (!item.card) return null;
                const currentCard = item.card;
                return (
                  <Pressable
                    key={currentCard.id}
                    accessibilityRole="button"
                    accessibilityLabel={`查看${item.label}的状态卡：${EMOTION_LABELS[currentCard.emotion]}`}
                    onPress={() => setSelectedCard({ card: currentCard, isOwn: item.isOwn })}
                    style={styles.halfCardWrap}
                  >
                    <GlassSurface level="L2" contentStyle={styles.pairStatusCard}>
                      <View style={styles.statusTopLine}>
                        <Image
                          source={EMOTION_ASSETS[currentCard.emotion]}
                          style={styles.pairEmotionIcon}
                        />
                        <Text style={[styles.statusOwner, { color: tokens.textAccent }]}>
                          {item.label} · {EMOTION_LABELS[currentCard.emotion]}
                        </Text>
                      </View>
                      <Text
                        numberOfLines={2}
                        style={[styles.statusNote, { color: tokens.textPrimary }]}
                      >
                        {currentCard.note}
                      </Text>
                      <Text style={[styles.statusRemaining, { color: tokens.textSecondary }]}>
                        {getRemainingHoursLabel(currentCard)}
                      </Text>
                    </GlassSurface>
                  </Pressable>
                );
              })}
            </View>
          )}
        </View>

        {/* 4. Do It Now Row (Strictly ONLY 2 half-width cards: Doll Light + Capsule) */}
        <View style={styles.sectionBlock}>
          <View style={styles.sectionHeader}>
            <Text style={[styles.sectionTitle, { color: tokens.textPrimary }]}>现在就做</Text>
            <Text style={[styles.sectionMeta, { color: tokens.textSecondary }]}>
              轻轻开始就好 <Text style={{ color: tokens.textAccent }}>♡</Text>
            </Text>
          </View>

          <View style={styles.pairRow}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="打开玩偶灯语"
              onPress={() => router.push('/doll/light' as never)}
              style={styles.halfCardWrap}
            >
              <GlassSurface level="L2" contentStyle={styles.quickCard}>
                <View style={[styles.linkBadge, { backgroundColor: tokens.tabBarActiveBg }]}>
                  <Text style={[styles.linkBadgeText, { color: tokens.textAccent }]}>联动</Text>
                </View>
                <QuickArtifact
                  source={mode === 'dark' ? ARTIFACT_DOLL_DARK : ARTIFACT_DOLL_LIGHT}
                  mode={mode}
                  glowColor={tokens.glowWarmColor}
                  delayMs={0}
                />
                <Text style={[styles.quickTitle, { color: tokens.textPrimary }]}>玩偶灯语</Text>
                <Text style={[styles.quickSub, { color: tokens.textSecondary }]}>
                  轻拍传暖 · 本机演示
                </Text>
              </GlassSurface>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="打开情感胶囊"
              onPress={() => router.push('/emotion/capsule' as never)}
              style={styles.halfCardWrap}
            >
              <GlassSurface level="L2" contentStyle={styles.quickCard}>
                <QuickArtifact
                  source={mode === 'dark' ? ARTIFACT_CAPSULE_DARK : ARTIFACT_CAPSULE_LIGHT}
                  mode={mode}
                  glowColor={tokens.glowWarmColor}
                  delayMs={HOME_ARTIFACT.staggerMs}
                />
                <Text style={[styles.quickTitle, { color: tokens.textPrimary }]}>情感胶囊</Text>
                <Text style={[styles.quickSub, { color: tokens.textSecondary }]}>
                  封存心意 · 本机演示
                </Text>
              </GlassSurface>
            </Pressable>
          </View>
        </View>

      </ScrollView>

      {/* Opaque Polaroid Detail Modal (AUDIT-15: old showcase layout) */}
      <Modal
        transparent
        animationType="fade"
        visible={selectedCard !== null && !confirmingRemove}
        onRequestClose={closeSelectedCard}
      >
        <View style={styles.modalBackdrop}>
          <Pressable
            accessibilityLabel="关闭状态卡片背景"
            onPress={closeSelectedCard}
            style={StyleSheet.absoluteFill}
          />
          {selectedCard ? (
            <View style={styles.modalWrap}>
              <GlassSurface
                level="L2"
                opaque
                borderRadius={24}
                contentStyle={styles.modalCard}
              >
                <Pressable
                  accessibilityLabel="收起状态卡片"
                  accessibilityRole="button"
                  hitSlop={8}
                  onPress={closeSelectedCard}
                  style={({ pressed }) => [
                    styles.modalDismissIcon,
                    {
                      backgroundColor: tokens.overlayOpaqueBg,
                      borderColor: tokens.l1Border,
                    },
                    pressed && styles.modalBtnPressed,
                  ]}
                >
                  <X size={18} color={tokens.textSecondary} />
                </Pressable>
                <View style={styles.modalHeader}>
                  <Image
                    source={EMOTION_ASSETS[selectedCard.card.emotion]}
                    style={styles.modalEmotionIcon}
                  />
                  <View style={styles.modalHeaderText}>
                    <Text style={[styles.modalTitle, { color: tokens.textPrimary }]}>
                      {selectedCard.isOwn ? '我的状态卡' : 'TA 的状态卡'} ·{' '}
                      {EMOTION_LABELS[selectedCard.card.emotion]}
                    </Text>
                    <Text style={[styles.statusRemaining, { color: tokens.textSecondary }]}>
                      {getRemainingHoursLabel(selectedCard.card)}
                    </Text>
                  </View>
                </View>

                {selectedCard.card.photoUrl ? (
                  <AdaptiveStatusPhoto
                    accessibilityLabel="状态卡片大图"
                    uri={selectedCard.card.photoUrl}
                    maxHeight={340}
                    borderRadius={18}
                  />
                ) : null}

                <Text style={[styles.modalNote, { color: tokens.textPrimary }]}>
                  {selectedCard.card.note}
                </Text>
              </GlassSurface>

              <View style={styles.modalActions}>
                {selectedCard.isOwn ? (
                  <>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="取消状态"
                      onPress={() => setConfirmingRemove(true)}
                      style={({ pressed }) => [
                        styles.modalActionBtn,
                        {
                          backgroundColor: tokens.overlayOpaqueBg,
                          borderColor: tokens.l1Border,
                        },
                        pressed && styles.modalBtnPressed,
                      ]}
                    >
                      <CircleX size={18} color="#F28B82" />
                      <Text style={styles.modalCancelText}>取消状态</Text>
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="更换状态"
                      onPress={() => {
                        closeSelectedCard();
                        router.push('/emotion/card' as never);
                      }}
                      style={({ pressed }) => [
                        styles.modalActionBtn,
                        {
                          backgroundColor: tokens.overlayOpaqueBg,
                          borderColor: tokens.l1Border,
                        },
                        pressed && styles.modalBtnPressed,
                      ]}
                    >
                      <PenLine size={18} color={tokens.textAccent} />
                      <Text style={[styles.modalActionText, { color: tokens.textAccent }]}>
                        更换状态
                      </Text>
                    </Pressable>
                  </>
                ) : (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="关闭状态卡片"
                    onPress={closeSelectedCard}
                    style={({ pressed }) => [
                      styles.modalActionBtn,
                      {
                        backgroundColor: tokens.overlayOpaqueBg,
                        borderColor: tokens.l1Border,
                      },
                      pressed && styles.modalBtnPressed,
                    ]}
                  >
                    <Text style={[styles.modalActionText, { color: tokens.textPrimary }]}>
                      关闭
                    </Text>
                  </Pressable>
                )}
              </View>
            </View>
          ) : null}
        </View>
      </Modal>

      {/* AUDIT-15: two-step confirmation before removing my status card */}
      <Modal
        transparent
        animationType="fade"
        visible={confirmingRemove}
        onRequestClose={() => setConfirmingRemove(false)}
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
              确认取消当前状态？
            </Text>
            <Text style={[styles.modalNote, { color: tokens.textSecondary }]}>
              这只会撤下首页的当前状态展示（本机演示），不会同步给 TA。
            </Text>
            <View style={styles.modalActions}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="取消撤下"
                onPress={() => setConfirmingRemove(false)}
                style={({ pressed }) => [
                  styles.modalActionBtn,
                  {
                    backgroundColor: tokens.overlayOpaqueBg,
                    borderColor: tokens.l1Border,
                  },
                  pressed && styles.modalBtnPressed,
                ]}
              >
                <Text style={[styles.modalActionText, { color: tokens.textSecondary }]}>
                  取消
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="确认取消状态"
                onPress={() => {
                  removeMyCard();
                  closeSelectedCard();
                }}
                style={({ pressed }) => [
                  styles.modalActionBtn,
                  {
                    backgroundColor: tokens.overlayOpaqueBg,
                    borderColor: tokens.l1Border,
                  },
                  pressed && styles.modalBtnPressed,
                ]}
              >
                <Text style={styles.modalCancelText}>确认取消</Text>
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
    paddingBottom: 108,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  brandLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  brandTitle: { fontSize: 18, fontWeight: '700' },
  brandSub: { fontSize: 11 },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  dollStack: { gap: 4 },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  pillText: { fontSize: 10, fontWeight: '600' },
  mamaiBtn: {
    width: 46,
    height: 46,
    borderRadius: 15,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'flex-end',
    overflow: 'hidden',
    paddingBottom: 3,
  },
  mamaiAvatar: { width: 34, height: 34 },
  heroCard: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 18,
    gap: 10,
  },
  heroLeft: { flex: 1, gap: 14 },
  heroTextWrap: { gap: 8 },
  heroTitle: { fontSize: 15, fontWeight: '600', lineHeight: 22 },
  heroSub: { fontSize: 12, fontWeight: '400', lineHeight: 17 },
  heroCtaWrap: {
    alignSelf: 'flex-start',
    borderRadius: 20,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 1,
    shadowRadius: 12,
    elevation: 4,
  },
  heroCta: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: 20,
    overflow: 'hidden',
  },
  heroCtaHighlight: {
    position: 'absolute',
    top: 0,
    left: 10,
    right: 10,
    height: StyleSheet.hairlineWidth,
  },
  heroCtaText: { color: '#260F00', fontSize: 13, fontWeight: '700' },
  heroArtWrap: { alignItems: 'center', justifyContent: 'center' },
  heroHalo: { position: 'absolute', width: 190, height: 190 },
  heroArt: { width: 128, height: 96 },
  artifactWrap: { alignItems: 'center', justifyContent: 'center' },
  artifactHalo: { position: 'absolute' },
  artifactBackdrop: {
    position: 'absolute',
    width: HOME_ARTIFACT.backdropSize,
    height: HOME_ARTIFACT.backdropSize,
    borderRadius: HOME_ARTIFACT.backdropSize / 2,
    borderWidth: 1,
  },
  heroArtCompact: { width: 110, height: 82 },
  sectionBlock: { gap: 14 },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 2,
  },
  sectionTitle: { fontSize: 17, fontWeight: '700' },
  sectionMeta: { fontSize: 12 },
  emptyStatusCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 20,
    gap: 14,
  },
  emptyTextWrap: { flex: 1, gap: 3 },
  emptyTitle: { fontSize: 14, fontWeight: '600' },
  emptySub: { fontSize: 12 },
  singleStatusCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 14,
    gap: 12,
  },
  statusEmotionIcon: { width: 40, height: 40 },
  singleStatusBody: { flex: 1, gap: 4 },
  singleThumb: { width: 48, height: 48, borderRadius: 10 },
  statusTopLine: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  statusOwner: { fontSize: 12, fontWeight: '600' },
  statusRemaining: { fontSize: 11 },
  statusNote: { fontSize: 13, lineHeight: 18 },
  pairRow: {
    flexDirection: 'row',
    gap: 14,
  },
  halfCardWrap: { flex: 1 },
  pairStatusCard: {
    padding: 14,
    gap: 8,
  },
  pairEmotionIcon: { width: 24, height: 24 },
  quickCard: {
    paddingVertical: 20,
    paddingHorizontal: 14,
    alignItems: 'center',
    gap: 8,
  },
  linkBadge: {
    position: 'absolute',
    top: 10,
    right: 10,
    borderRadius: 10,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  linkBadgeText: { fontSize: 10, fontWeight: '700' },
  artifactIcon: { width: HOME_ARTIFACT.iconSize, height: HOME_ARTIFACT.iconSize },
  quickTitle: { fontSize: 15, fontWeight: '700' },
  quickSub: { fontSize: 11 },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(10,6,3,0.65)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  modalOuter: { width: '100%', maxWidth: 340 },
  modalWrap: { width: '100%', maxWidth: 360, gap: 16 },
  modalCard: { padding: 20, gap: 14 },
  modalHeader: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingRight: 34 },
  modalDismissIcon: {
    position: 'absolute',
    top: 12,
    right: 12,
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 3,
  },
  modalEmotionIcon: { width: 40, height: 40 },
  modalHeaderText: { flex: 1, gap: 2 },
  modalTitle: { fontSize: 16, fontWeight: '700' },
  modalNote: { fontSize: 15, lineHeight: 22 },
  modalActions: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  modalActionBtn: {
    flex: 1,
    height: 48,
    minHeight: 48,
    borderRadius: 999,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 12,
  },
  modalActionText: { fontSize: 14, fontWeight: '700' },
  modalCancelText: { color: '#F28B82', fontSize: 14, fontWeight: '700' },
  modalBtnPressed: { opacity: 0.75, transform: [{ scale: 0.985 }] },
});
