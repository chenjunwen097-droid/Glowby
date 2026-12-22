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

import { useRouter } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ChevronRight, CircleX, Heart, PenLine, X } from 'lucide-react-native';
import { EMOTION_ASSETS } from '../../src/assets/emotionAssets';
import {
  DangerButton,
  DollGlowDot,
  GhostButton,
  GlassSurface,
  IconButton,
  PrimaryButton,
  Screen,
  SecondaryButton,
} from '../../src/components';
import { AdaptiveStatusPhoto } from '../../src/components/AdaptiveStatusPhoto';
import { AppIcon } from '../../src/components/AppIcon';
import type { StatusCardDto } from '../../src/contracts/api';
import {
  useAuth,
  useCapsules,
  useCouple,
  useDoll,
  useGuardReview,
  usePartnerChat,
  useStatusCards,
} from '../../src/providers';
import { selectHomeNotice } from '../../src/state/homeNotice';
import {
  EMOTION_LABELS,
  getHomeStatusLayout,
  getRemainingHoursLabel,
  isStatusCardActive,
} from '../../src/state/statusCard';
import { DOLL_LIGHT_META, resolvePartnerLamp } from '../../src/state/dollLight';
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
  size = HOME_ARTIFACT.iconSize,
}: {
  source: ImageSourcePropType;
  mode: ThemeMode;
  glowColor: string;
  delayMs: number;
  size?: number;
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
      {/* No hard circular backdrop behind bear/capsule — soft warm ambient glow only. */}
      <Image
        source={source}
        style={[styles.artifactIcon, { width: size, height: size }]}
        resizeMode="contain"
      />
    </View>
  );
}

function QuickSilkArc({ alt }: { alt?: boolean }) {
  return (
    <View pointerEvents="none" style={[styles.quickSilkArc, alt && styles.quickSilkArcAlt]}>
      <LinearGradient
        colors={
          alt
            ? ['rgba(255,248,242,0.56)', 'rgba(244,212,186,0.30)']
            : ['rgba(255,245,240,0.58)', 'rgba(248,212,202,0.32)']
        }
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={StyleSheet.absoluteFill}
      />
    </View>
  );
}

function PillConvexGlass({ mode }: { mode: ThemeMode }) {
  return (
    <>
      <LinearGradient
        testID="doll-pill-convex-highlight"
        colors={
          mode === 'dark'
            ? ['rgba(255, 240, 214, 0.42)', 'rgba(255, 240, 214, 0.10)', 'rgba(255, 240, 214, 0)']
            : ['rgba(255, 255, 255, 0.85)', 'rgba(255, 255, 255, 0.28)', 'rgba(255, 255, 255, 0)']
        }
        locations={[0, 0.45, 1]}
        start={{ x: 0, y: 0 }}
        end={{ x: 0, y: 1 }}
        style={styles.pillConvexHighlight}
        pointerEvents="none"
      />
      <LinearGradient
        testID="doll-pill-convex-reflect"
        colors={
          mode === 'dark'
            ? ['rgba(245, 178, 78, 0)', 'rgba(245, 178, 78, 0.30)']
            : ['rgba(217, 164, 65, 0)', 'rgba(217, 164, 65, 0.22)']
        }
        locations={[0, 1]}
        start={{ x: 0, y: 0 }}
        end={{ x: 0, y: 1 }}
        style={styles.pillConvexReflect}
        pointerEvents="none"
      />
    </>
  );
}

export default function HomeScreen() {
  const mode = useThemeMode();
  const tokens = useThemeTokens(mode);
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();

  // Available vertical space between top safe area and floating tab bar (68dp + 10dp gap).
  const tabBarReserved = Math.max(insets.bottom, 0) + 78;
  const availableHeight = height - insets.top - tabBarReserved;
  const layoutTier: 'tight' | 'compact' | 'roomy' =
    availableHeight < 630 ? 'tight' : availableHeight < 710 ? 'compact' : 'roomy';
  const compact = layoutTier !== 'roomy';
  const sectionGap = layoutTier === 'tight' ? 12 : layoutTier === 'compact' ? 16 : 22;
  const heroPadV = layoutTier === 'tight' ? 16 : layoutTier === 'compact' ? 22 : 28;
  const quickHeight = layoutTier === 'tight' ? 98 : layoutTier === 'compact' ? 106 : 114;
  const noticeMinH = layoutTier === 'tight' ? 60 : layoutTier === 'compact' ? 66 : 72;
  const bottomPad = tabBarReserved + (layoutTier === 'tight' ? 12 : 16);

  const { user, tier, requestAccess } = useAuth();
  const { couple } = useCouple();
  const { myState, partnerState, partnerStateKnown, dndEnabled } = useDoll();
  const partnerLamp = resolvePartnerLamp(tier, partnerState, partnerStateKnown);
  const myLampLabel = `你 · ${DOLL_LIGHT_META[dndEnabled ? 'dnd' : myState].label}`;
  const { myCard, partnerCard, removeMyCard } = useStatusCards();
  const { capsules } = useCapsules();
  const { messages: partnerMessages } = usePartnerChat();
  const { overlayState, pendingShareInviteId } = useGuardReview();

  const latestPartnerMessage =
    partnerMessages.length > 0 ? partnerMessages[partnerMessages.length - 1] : null;
  const homeNotice = selectHomeNotice({
    tier,
    partnerName: couple?.partnerNickname,
    hasConflictOverlay: overlayState.activePrompt !== null,
    pendingReviewInviteId: pendingShareInviteId,
    capsules,
    latestPartnerMessage,
    viewerUserId: user?.id,
  });

  const handleNoticePress = () => {
    if (homeNotice.route === '/review') {
      const decision = requestAccess('communication_guard', '/review');
      if (decision.outcome !== 'allow') return;
    } else if (homeNotice.route === '/conversation') {
      const decision = requestAccess('partner_chat', '/conversation');
      if (decision.outcome !== 'allow') return;
    } else if (homeNotice.route === '/mediation') {
      const decision = requestAccess('partner_chat', '/mediation');
      if (decision.outcome !== 'allow') return;
    }
    router.push(homeNotice.route as never);
  };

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

  const isLivePaired = Boolean(
    tier === 'paired' && process.env.EXPO_PUBLIC_API_BASE_URL?.trim(),
  );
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
          {
            gap: sectionGap,
            paddingTop: layoutTier === 'tight' ? 8 : layoutTier === 'compact' ? 12 : 18,
            paddingBottom: bottomPad,
          },
        ]}
        showsVerticalScrollIndicator={false}
      >
        {/* 1. Top Brand Header */}
        <View style={styles.headerRow}>
          <View style={styles.brandLeft}>
            <View>
              <Text style={[styles.brandTitle, { color: tokens.textPrimary }]}>Glowby</Text>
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
                style={({ pressed }) => [
                  styles.statusPill,
                  pressed && styles.pillPressed,
                  {
                    backgroundColor: mode === 'light' ? '#FFFBF5' : tokens.surfaceL1Bg,
                    borderColor:
                      mode === 'light' ? 'rgba(184,116,42,0.22)' : tokens.l1Border,
                  },
                ]}
              >
                <PillConvexGlass mode={mode} />
                <DollGlowDot state={partnerLamp.dotState} size={8} />
                <Text numberOfLines={1} style={[styles.pillText, { color: tokens.textSecondary }]}>
                  {partnerLamp.label}
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="查看我的灯语状态"
                onPress={() => router.push('/doll/light' as never)}
                style={({ pressed }) => [
                  styles.statusPill,
                  pressed && styles.pillPressed,
                  {
                    backgroundColor: mode === 'light' ? '#FFFBF5' : tokens.surfaceL1Bg,
                    borderColor:
                      mode === 'light' ? 'rgba(184,116,42,0.22)' : tokens.l1Border,
                  },
                ]}
              >
                <PillConvexGlass mode={mode} />
                <DollGlowDot state={myState} dndEnabled={dndEnabled} size={8} />
                <Text numberOfLines={1} style={[styles.pillText, { color: tokens.textPrimary }]}>{myLampLabel}</Text>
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
          contentStyle={[styles.heroCard, { paddingVertical: heroPadV }]}
        >
          <View style={styles.heroLeft}>
            <View style={styles.heroTextWrap}>
              <Text style={[styles.heroTitle, { color: tokens.textPrimary }]}>
                今天过得怎么样？
              </Text>
              <Text
                numberOfLines={1}
                style={[styles.heroSub, { color: tokens.textSecondary }]}
              >
                选一张照片和心情，分享你的状态
              </Text>
            </View>
            <PrimaryButton
              compact
              label="写下此刻心情"
              accessibilityLabel="写下此刻心情"
              trailingIcon={ChevronRight}
              onPress={() => router.push('/emotion/card' as never)}
              style={styles.heroCtaWrap}
            />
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
            <GhostButton
              compact
              label={isLivePaired ? '已连接 · 48 小时后下线' : '本机演示 · 不会同步 · 48 小时后下线'}
              trailingIcon={ChevronRight}
              color={tokens.textSecondary}
              accessibilityLabel="写状态卡，48 小时后下线"
              onPress={() => router.push('/emotion/card' as never)}
            />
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
                    {isLivePaired
                      ? '点这里留下一句今天的心情或照片，48 小时后自动下线'
                      : '点这里留下一句今天的心情或照片（本机演示，48 小时后下线，不会同步给 TA）'}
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
                      <View style={styles.pairBodyRow}>
                        <Text
                          numberOfLines={2}
                          style={[styles.statusNote, styles.pairNoteFlex, { color: tokens.textPrimary }]}
                        >
                          {currentCard.note}
                        </Text>
                        {currentCard.photoUrl ? (
                          <Image
                            source={{ uri: currentCard.photoUrl }}
                            style={styles.pairThumb}
                          />
                        ) : null}
                      </View>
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

        {/* 3.5 MaMai Note Notice Banner (Surface L2, 1 priority item) */}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`麦麦小纸条：${homeNotice.body}`}
          onPress={handleNoticePress}
        >
          <GlassSurface
            level="L2"
            contentStyle={[styles.noticeCard, { minHeight: noticeMinH }]}
          >
            <Image source={MAMAI_AVATAR} style={styles.noticeAvatar} resizeMode="contain" />
            <View style={styles.noticeBody}>
              <View style={styles.noticeTopRow}>
                <Text style={[styles.noticeLabel, { color: tokens.textAccent }]}>
                  {homeNotice.badge}
                </Text>
              </View>
              <Text
                numberOfLines={2}
                style={[styles.noticeText, { color: tokens.textPrimary }]}
              >
                {homeNotice.body}
              </Text>
            </View>
            <ChevronRight size={16} color={tokens.textSecondary} strokeWidth={2} />
          </GlassSurface>
        </Pressable>

        {/* 4. Do It Now Row (Compact horizontal 2 half-width cards: Doll Light + Capsule) */}
        <View style={styles.sectionBlock}>
          <View style={styles.sectionHeader}>
            <View style={styles.sectionTitleRow}>
              <View style={[styles.sectionAccentBar, { backgroundColor: tokens.textAccent }]} />
              <Text style={[styles.sectionTitle, { color: tokens.textPrimary }]}>现在就做</Text>
            </View>
            <View style={styles.sectionMetaRow}>
              <Text style={[styles.sectionMeta, { color: tokens.textSecondary }]}>
                轻轻开始就好
              </Text>
              <Heart size={13} color={tokens.textAccent} strokeWidth={2} />
            </View>
          </View>

          <View style={styles.pairRow}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="打开玩偶灯语"
              onPress={() => router.push('/doll/light' as never)}
              style={styles.halfCardWrap}
            >
              <GlassSurface
                level="L2"
                contentStyle={[styles.quickCardCompact, { height: quickHeight }]}
              >
                {mode === 'light' ? <QuickSilkArc /> : null}
                <View style={styles.quickCardLeft}>
                  <View style={styles.quickTitleRow}>
                    <Text style={[styles.quickTitle, { color: tokens.textPrimary }]}>
                      玩偶灯语
                    </Text>
                    <View
                      style={[
                        styles.linkBadgeInline,
                        {
                          backgroundColor:
                            mode === 'dark' ? 'rgba(212,165,112,0.16)' : tokens.tabBarActiveBg,
                          borderColor:
                            mode === 'dark' ? 'rgba(255,224,184,0.18)' : 'transparent',
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.linkBadgeText,
                          { color: mode === 'dark' ? '#E5C7A3' : tokens.textAccent },
                        ]}
                      >
                        联动
                      </Text>
                    </View>
                  </View>
                  <View
                    style={[
                      styles.quickArrowCircle,
                      {
                        borderColor:
                          mode === 'dark' ? 'rgba(255,232,200,0.18)' : tokens.l1Border,
                        backgroundColor:
                          mode === 'dark' ? 'rgba(255,240,220,0.07)' : tokens.surfaceL1Bg,
                      },
                    ]}
                  >
                    <ChevronRight
                      size={15}
                      color={mode === 'dark' ? 'rgba(255,242,226,0.75)' : tokens.textSecondary}
                      strokeWidth={2.2}
                    />
                  </View>
                </View>
                <View
                  style={[
                    styles.quickArtifactSlot,
                    mode === 'light' && { width: HOME_ARTIFACT.lightBearIconSize },
                  ]}
                >
                  <QuickArtifact
                    source={mode === 'dark' ? ARTIFACT_DOLL_DARK : ARTIFACT_DOLL_LIGHT}
                    mode={mode}
                    glowColor={tokens.glowWarmColor}
                    delayMs={0}
                    size={mode === 'light' ? HOME_ARTIFACT.lightBearIconSize : undefined}
                  />
                </View>
              </GlassSurface>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="打开情感胶囊"
              onPress={() => router.push('/emotion/capsule' as never)}
              style={styles.halfCardWrap}
            >
              <GlassSurface
                level="L2"
                contentStyle={[styles.quickCardCompact, { height: quickHeight }]}
              >
                {mode === 'light' ? <QuickSilkArc alt /> : null}
                <View style={styles.quickCardLeft}>
                  <Text style={[styles.quickTitle, { color: tokens.textPrimary }]}>情感胶囊</Text>
                  <View
                    style={[
                      styles.quickArrowCircle,
                      {
                        borderColor:
                          mode === 'dark' ? 'rgba(255,232,200,0.18)' : tokens.l1Border,
                        backgroundColor:
                          mode === 'dark' ? 'rgba(255,240,220,0.07)' : tokens.surfaceL1Bg,
                      },
                    ]}
                  >
                    <ChevronRight
                      size={15}
                      color={mode === 'dark' ? 'rgba(255,242,226,0.75)' : tokens.textSecondary}
                      strokeWidth={2.2}
                    />
                  </View>
                </View>
                <View style={styles.quickArtifactSlot}>
                  <QuickArtifact
                    source={mode === 'dark' ? ARTIFACT_CAPSULE_DARK : ARTIFACT_CAPSULE_LIGHT}
                    mode={mode}
                    glowColor={tokens.glowWarmColor}
                    delayMs={HOME_ARTIFACT.staggerMs}
                  />
                </View>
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
                <IconButton
                  icon={X}
                  label="收起状态卡片"
                  size={30}
                  onPress={closeSelectedCard}
                  style={styles.modalDismissIcon}
                />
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
                    <DangerButton
                      accessibilityLabel="取消状态"
                      label="取消状态"
                      icon={CircleX}
                      flex
                      height={48}
                      style={styles.modalActionBtn}
                      onPress={() => setConfirmingRemove(true)}
                    />
                    <SecondaryButton
                      accessibilityLabel="更换状态"
                      label="更换状态"
                      icon={PenLine}
                      flex
                      height={48}
                      style={styles.modalActionBtn}
                      onPress={() => {
                        closeSelectedCard();
                        router.push('/emotion/card' as never);
                      }}
                    />
                  </>
                ) : (
                  <SecondaryButton
                    accessibilityLabel="关闭状态卡片"
                    label="关闭"
                    flex
                    height={48}
                    style={styles.modalActionBtn}
                    onPress={closeSelectedCard}
                  />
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
              {isLivePaired
                ? '这只会撤下当前状态卡，48 小时内的历史记录仍会保留在共同回忆中。'
                : '这只会撤下首页的当前状态展示（本机演示），不会同步给 TA。'}
            </Text>
            <View style={styles.modalActions}>
              <SecondaryButton
                accessibilityLabel="取消撤下"
                label="取消"
                flex
                height={48}
                style={styles.modalActionBtn}
                onPress={() => setConfirmingRemove(false)}
              />
              <DangerButton
                accessibilityLabel="确认取消状态"
                label="确认取消"
                flex
                height={48}
                style={styles.modalActionBtn}
                onPress={() => {
                  removeMyCard();
                  closeSelectedCard();
                }}
              />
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
  dollStack: { gap: 6 },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'stretch',
    gap: 6,
    borderWidth: 1,
    borderRadius: 999,
    paddingLeft: 10,
    paddingRight: 12,
    height: 30,
    overflow: 'visible',
  },
  pillPressed: { opacity: 0.75, transform: [{ scale: 0.985 }] },
  pillConvexHighlight: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    height: '62%',
    borderTopLeftRadius: 999,
    borderTopRightRadius: 999,
  },
  pillConvexReflect: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: '45%',
    borderBottomLeftRadius: 999,
    borderBottomRightRadius: 999,
  },
  quickSilkArc: {
    position: 'absolute',
    right: -22,
    bottom: -24,
    width: 124,
    height: 84,
    borderTopLeftRadius: 78,
    borderTopWidth: 1.5,
    borderLeftWidth: 1.5,
    borderColor: 'rgba(255,255,255,0.72)',
    overflow: 'hidden',
    opacity: 0.85,
  },
  quickSilkArcAlt: {
    right: -28,
    bottom: -18,
    width: 132,
    height: 76,
    borderTopLeftRadius: 92,
  },
  pillText: { fontSize: 11, fontWeight: '600' },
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
  heroArtWrap: { alignItems: 'center', justifyContent: 'center' },
  heroHalo: { position: 'absolute', width: 210, height: 210 },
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
  sectionMetaRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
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
  pairBodyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  pairNoteFlex: { flex: 1 },
  pairThumb: { width: 38, height: 38, borderRadius: 8 },
  pairEmotionIcon: { width: 24, height: 24 },
  sectionTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  sectionAccentBar: { width: 3, height: 16, borderRadius: 2 },
  noticeCard: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 12,
    minHeight: 72,
    gap: 12,
  },
  noticeAvatar: { width: 36, height: 36 },
  noticeBody: { flex: 1, gap: 3 },
  noticeTopRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  noticeLabel: { fontSize: 11, fontWeight: '700' },
  noticeText: { fontSize: 13, lineHeight: 18 },
  quickCardCompact: {
    flexDirection: 'row',
    alignItems: 'stretch',
    justifyContent: 'space-between',
    height: 114,
    paddingVertical: 12,
    paddingLeft: 14,
    paddingRight: 8,
  },
  quickCardLeft: {
    flex: 1,
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    paddingVertical: 2,
  },
  quickTitleRow: {
    gap: 5,
    alignItems: 'flex-start',
  },
  linkBadgeInline: {
    borderRadius: 6,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  linkBadgeText: { fontSize: 10, fontWeight: '600' },
  quickArrowCircle: {
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  quickArtifactSlot: {
    justifyContent: 'flex-end',
    alignItems: 'flex-end',
    width: HOME_ARTIFACT.iconSize,
  },
  artifactIcon: { width: HOME_ARTIFACT.iconSize, height: HOME_ARTIFACT.iconSize },
  quickTitle: { fontSize: 15, fontWeight: '700' },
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
    zIndex: 3,
  },
  modalEmotionIcon: { width: 40, height: 40 },
  modalHeaderText: { flex: 1, gap: 2 },
  modalTitle: { fontSize: 16, fontWeight: '700' },
  modalNote: { fontSize: 15, lineHeight: 22 },
  modalActions: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  // AUDIT-15: detail/confirm actions are 48dp solid shared buttons.
  modalActionBtn: { height: 48 },
});
