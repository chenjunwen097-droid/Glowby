import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { EMOTION_ASSETS } from '../../src/assets/emotionAssets';
import {
  getProfileAvatarLetter,
  getProfileDisplayName,
  shouldShowGuestDisclaimer,
} from '../../src/auth/authValidation';
import { Screen } from '../../src/components';
import { useAuth, useStatusCards, type StatusCardDraft } from '../../src/providers';
import { EMOTION_LABELS, EMOTION_TINTS } from '../../src/state/statusCard';
import { useThemeMode, useThemeTokens } from '../../src/theme';

const ARCHIVE_DURATION_MS = 640;

export default function StatusCardPreviewScreen() {
  const mode = useThemeMode();
  const isDark = mode === 'dark';
  const tokens = useThemeTokens();
  const router = useRouter();
  const { user, tier } = useAuth();
  const { draft, setDraft, publishCard } = useStatusCards();

  const [archivedDraft, setArchivedDraft] = useState<StatusCardDraft | null>(null);
  const [isArchiving, setIsArchiving] = useState(false);

  const cardScale = useRef(new Animated.Value(1)).current;
  const cardTranslateY = useRef(new Animated.Value(0)).current;
  const cardRotate = useRef(new Animated.Value(-1.4)).current;
  const cardOpacity = useRef(new Animated.Value(1)).current;
  const stampScale = useRef(new Animated.Value(0.65)).current;
  const stampOpacity = useRef(new Animated.Value(0)).current;
  const archivePillOpacity = useRef(new Animated.Value(0)).current;
  const archivePillTranslateY = useRef(new Animated.Value(14)).current;
  const navTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const activeDraft = archivedDraft ?? draft;
  const isGuest = shouldShowGuestDisclaimer(tier);
  const isPaired = tier === 'paired';

  useEffect(() => {
    if (!activeDraft && !isArchiving) {
      router.replace('/emotion/card' as never);
    }
  }, [activeDraft, isArchiving, router]);

  useEffect(() => {
    return () => {
      if (navTimerRef.current) {
        clearTimeout(navTimerRef.current);
      }
    };
  }, []);

  if (!activeDraft) {
    return null;
  }

  const emotionTint = EMOTION_TINTS[activeDraft.emotion];
  const authorLabel = isGuest ? '我' : getProfileDisplayName(user);
  const authorGlyph = isGuest ? '☺' : getProfileAvatarLetter(user);

  const cardSurfaceBg = isDark ? '#2B2017' : '#FCF9F2';
  const cardBorder = isDark ? 'rgba(243,211,156,0.18)' : 'rgba(138,94,52,0.10)';
  const photoSlotBg = isDark ? '#382A1E' : '#F4ECE3';
  const tapeBg = isDark ? 'rgba(244,196,130,0.34)' : 'rgba(229,184,136,0.68)';
  const backBtnBg = isDark ? 'rgba(46,34,24,0.88)' : 'rgba(255,252,246,0.92)';
  const secondaryBtnBg = isDark ? 'rgba(46,34,24,0.88)' : 'rgba(255,252,246,0.96)';
  const borderSubtle = isDark ? 'rgba(243,211,156,0.16)' : 'rgba(138,94,52,0.12)';
  const pillTagBg = isDark ? 'rgba(255,244,224,0.10)' : '#F2ECE4';
  const primaryInk = isDark ? '#FFF9EE' : '#2E1E12';
  const mutedInk = isDark ? 'rgba(228,212,199,0.72)' : '#6E5B4C';

  const cardRotateInterpolate = cardRotate.interpolate({
    inputRange: [-10, 10],
    outputRange: ['-10deg', '10deg'],
  });

  const handlePublish = () => {
    if (isArchiving) return;
    setIsArchiving(true);
    setArchivedDraft(activeDraft);
    publishCard(activeDraft);

    // Beat 1: stamp & settle card upright; Beat 2: tuck/fold card smoothly down into home archive.
    Animated.sequence([
      Animated.parallel([
        Animated.spring(stampScale, {
          toValue: 1,
          useNativeDriver: true,
          damping: 12,
          stiffness: 200,
        }),
        Animated.timing(stampOpacity, {
          toValue: 1,
          duration: 150,
          useNativeDriver: true,
        }),
        Animated.timing(cardRotate, {
          toValue: 0,
          duration: 150,
          easing: Easing.out(Easing.quad),
          useNativeDriver: true,
        }),
        Animated.timing(cardScale, {
          toValue: 0.96,
          duration: 150,
          easing: Easing.out(Easing.quad),
          useNativeDriver: true,
        }),
      ]),
      Animated.parallel([
        Animated.timing(cardScale, {
          toValue: 0.16,
          duration: 420,
          easing: Easing.in(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.timing(cardTranslateY, {
          toValue: 260,
          duration: 420,
          easing: Easing.in(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.timing(cardRotate, {
          toValue: 5,
          duration: 420,
          easing: Easing.in(Easing.quad),
          useNativeDriver: true,
        }),
        Animated.timing(cardOpacity, {
          toValue: 0,
          duration: 340,
          delay: 80,
          easing: Easing.in(Easing.quad),
          useNativeDriver: true,
        }),
        Animated.timing(archivePillOpacity, {
          toValue: 1,
          duration: 240,
          delay: 120,
          useNativeDriver: true,
        }),
        Animated.timing(archivePillTranslateY, {
          toValue: 0,
          duration: 280,
          delay: 120,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
      ]),
    ]).start();

    navTimerRef.current = setTimeout(() => {
      setDraft(null);
      router.replace('/(tabs)' as never);
    }, ARCHIVE_DURATION_MS);
  };

  const publishLabel = isArchiving
    ? isPaired
      ? '正在发布...'
      : '正在存档...'
    : isPaired
      ? '发布状态卡片'
      : '保存到本地预览';

  return (
    <Screen safeAreaBottom>
      <View style={styles.container}>
        {/* Header Bar */}
        <View style={styles.header}>
          <Pressable
            onPress={() => router.back()}
            disabled={isArchiving}
            accessibilityRole="button"
            accessibilityLabel="返回"
            style={[
              styles.backBtn,
              { backgroundColor: backBtnBg, borderColor: borderSubtle },
            ]}
          >
            <Text style={[styles.backChevron, { color: primaryInk }]}>‹</Text>
          </Pressable>
          <View style={styles.headerCenter}>
            <Text style={[styles.headerTitle, { color: primaryInk }]}>预览状态</Text>
            {isGuest ? (
              <Text style={[styles.headerSub, { color: mutedInk }]}>
                本地预览，不会同步给 TA；配对后才能发布给对方
              </Text>
            ) : null}
          </View>
          <View style={styles.headerSpacer} />
        </View>

        {/* Animated Taped Polaroid Card */}
        <View style={styles.polaroidStage}>
          <Animated.View
            style={[
              styles.polaroidAnimatedWrap,
              {
                opacity: cardOpacity,
                transform: [
                  { translateY: cardTranslateY },
                  { scale: cardScale },
                  { rotate: cardRotateInterpolate },
                ],
              },
            ]}
          >
            <View
              pointerEvents="none"
              style={[styles.tape, { backgroundColor: tapeBg }]}
            />
            <View
              style={[
                styles.polaroidShadow,
                { shadowColor: tokens.shadowColor },
              ]}
            >
              <View
                style={[
                  styles.polaroidCard,
                  { backgroundColor: cardSurfaceBg, borderColor: cardBorder },
                ]}
              >
                {/* Photo / Mood Showcase Area */}
                <View style={[styles.photoSlot, { backgroundColor: photoSlotBg }]}>
                  {activeDraft.photoUrl ? (
                    <Image
                      source={{ uri: activeDraft.photoUrl }}
                      style={styles.photoPreview}
                    />
                  ) : (
                    <View style={styles.moodShowcase}>
                      <View
                        style={[
                          styles.moodHalo,
                          { backgroundColor: isDark ? emotionTint.darkBg : emotionTint.lightBg },
                        ]}
                      >
                        <Image
                          source={EMOTION_ASSETS[activeDraft.emotion]}
                          style={styles.moodIcon}
                        />
                      </View>
                      <Text style={[styles.moodTitle, { color: primaryInk }]}>
                        {EMOTION_LABELS[activeDraft.emotion]}
                      </Text>
                    </View>
                  )}
                </View>

                {/* Emotion Pill Tag */}
                <View style={[styles.emotionTagPill, { backgroundColor: pillTagBg }]}>
                  <Image
                    source={EMOTION_ASSETS[activeDraft.emotion]}
                    style={styles.emotionTagIcon}
                  />
                  <Text style={[styles.emotionTagLabel, { color: primaryInk }]}>
                    {EMOTION_LABELS[activeDraft.emotion]}
                  </Text>
                </View>

                {/* Note Text */}
                <Text style={[styles.noteText, { color: primaryInk }]}>
                  {activeDraft.note}
                </Text>

                {/* Bottom Signature Row */}
                <View style={styles.authorRow}>
                  <View
                    style={[
                      styles.authorBadge,
                      { backgroundColor: isDark ? '#F3D39C' : '#261C14' },
                    ]}
                  >
                    <Text
                      style={[
                        styles.authorGlyph,
                        { color: isDark ? '#261C14' : '#F3D39C' },
                      ]}
                    >
                      {authorGlyph}
                    </Text>
                  </View>
                  <Text style={[styles.authorText, { color: mutedInk }]}>
                    来自 {authorLabel}
                  </Text>
                </View>

                {/* Archive Stamp Badge */}
                <Animated.View
                  pointerEvents="none"
                  style={[
                    styles.stampBadge,
                    {
                      borderColor: tokens.textAccent,
                      backgroundColor: isDark
                        ? 'rgba(35,25,16,0.9)'
                        : 'rgba(252,249,242,0.94)',
                      opacity: stampOpacity,
                      transform: [{ scale: stampScale }, { rotate: '-8deg' }],
                    },
                  ]}
                >
                  <Text style={[styles.stampText, { color: tokens.textAccent }]}>
                    {isPaired ? '已发布' : '已存档'}
                  </Text>
                </Animated.View>
              </View>
            </View>
          </Animated.View>

          {/* Archive Confirmation Cue shown while card tucks away */}
          <Animated.View
            pointerEvents="none"
            style={[
              styles.archiveToast,
              {
                backgroundColor: isDark ? '#2B2017' : '#FFF8EE',
                borderColor: tokens.textAccent,
                opacity: archivePillOpacity,
                transform: [{ translateY: archivePillTranslateY }],
              },
            ]}
          >
            <Text style={[styles.archiveToastText, { color: primaryInk }]}>
              {isPaired ? '已收进首页 · 48h 彼此可见' : '已收进首页本地预览'}
            </Text>
          </Animated.View>
        </View>

        {/* Side-by-Side Action Buttons */}
        <View style={styles.actionsRow}>
          <Pressable
            onPress={() => router.back()}
            disabled={isArchiving}
            accessibilityRole="button"
            accessibilityLabel="返回修改"
            style={({ pressed }) => [
              styles.secondaryBtn,
              { backgroundColor: secondaryBtnBg, borderColor: borderSubtle },
              (pressed || isArchiving) && styles.btnDimmed,
            ]}
          >
            <Text style={[styles.secondaryIcon, { color: tokens.textAccent }]}>✎</Text>
            <Text style={[styles.secondaryText, { color: primaryInk }]}>返回修改</Text>
          </Pressable>

          <Pressable
            onPress={handlePublish}
            disabled={isArchiving}
            accessibilityRole="button"
            accessibilityLabel={publishLabel}
            style={({ pressed }) => [
              styles.primaryWrap,
              (pressed || isArchiving) && styles.btnDimmed,
            ]}
          >
            <LinearGradient
              colors={tokens.ctaGradient}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 0.9 }}
              style={styles.primaryBtn}
            >
              <Text style={styles.primaryIcon}>↑</Text>
              <Text style={styles.primaryText}>{publishLabel}</Text>
            </LinearGradient>
          </Pressable>
        </View>

        {/* Guest-only Footer Disclaimer (`spec.md` §2.3.5) */}
        {isGuest ? (
          <Text style={[styles.footerDisclaimer, { color: mutedInk }]}>
            本地预览只存在这台设备上，重启后消失{'\n'}登录并配对后才能同步给 TA
          </Text>
        ) : (
          <Text style={[styles.footerDisclaimer, { color: mutedInk }]}>
            发布后 48 小时内彼此可见，到期自动留存在共同回忆中
          </Text>
        )}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    paddingHorizontal: 18,
    paddingTop: 10,
    paddingBottom: 24,
    gap: 16,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 8,
  },
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  backChevron: {
    fontSize: 24,
    lineHeight: 26,
    fontWeight: '400',
    marginTop: -2,
    marginLeft: -1,
  },
  headerCenter: {
    flex: 1,
    alignItems: 'center',
    gap: 4,
  },
  headerTitle: {
    fontSize: 19,
    fontWeight: '700',
    letterSpacing: 0.3,
  },
  headerSub: {
    fontSize: 12,
    lineHeight: 17,
    textAlign: 'center',
    paddingHorizontal: 4,
  },
  headerSpacer: {
    width: 38,
    height: 38,
  },
  polaroidStage: {
    paddingTop: 12,
    alignItems: 'stretch',
    justifyContent: 'center',
  },
  polaroidAnimatedWrap: {
    alignItems: 'stretch',
  },
  tape: {
    position: 'absolute',
    top: -10,
    alignSelf: 'center',
    width: 82,
    height: 22,
    borderRadius: 3,
    zIndex: 10,
    transform: [{ rotate: '2deg' }],
  },
  polaroidShadow: {
    shadowOpacity: 0.14,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 10 },
    elevation: 8,
  },
  polaroidCard: {
    borderRadius: 24,
    borderWidth: 1,
    padding: 14,
    paddingBottom: 18,
    gap: 14,
  },
  photoSlot: {
    height: 224,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  photoPreview: {
    width: '100%',
    height: '100%',
  },
  moodShowcase: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  moodHalo: {
    width: 96,
    height: 96,
    borderRadius: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  moodIcon: {
    width: 60,
    height: 60,
  },
  moodTitle: {
    fontSize: 19,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  emotionTagPill: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
  },
  emotionTagIcon: {
    width: 18,
    height: 18,
  },
  emotionTagLabel: {
    fontSize: 13,
    fontWeight: '600',
  },
  noteText: {
    fontSize: 18,
    lineHeight: 26,
    fontWeight: '600',
    paddingHorizontal: 2,
  },
  authorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 2,
    paddingTop: 2,
  },
  authorBadge: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  authorGlyph: {
    fontSize: 12,
    fontWeight: '700',
    lineHeight: 14,
  },
  authorText: {
    fontSize: 13,
    fontWeight: '500',
  },
  stampBadge: {
    position: 'absolute',
    top: 22,
    right: 22,
    borderWidth: 2,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 5,
  },
  stampText: {
    fontSize: 14,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  archiveToast: {
    position: 'absolute',
    alignSelf: 'center',
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 18,
    paddingVertical: 10,
    shadowOpacity: 0.14,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 6,
  },
  archiveToastText: {
    fontSize: 14,
    fontWeight: '600',
  },
  actionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginTop: 4,
  },
  secondaryBtn: {
    flex: 1,
    height: 50,
    borderRadius: 25,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  secondaryIcon: {
    fontSize: 15,
    fontWeight: '600',
  },
  secondaryText: {
    fontSize: 15,
    fontWeight: '600',
  },
  primaryWrap: {
    flex: 1.2,
    height: 50,
    borderRadius: 25,
    overflow: 'hidden',
  },
  primaryBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 12,
  },
  primaryIcon: {
    color: '#260F00',
    fontSize: 15,
    fontWeight: '700',
  },
  primaryText: {
    color: '#260F00',
    fontSize: 15,
    fontWeight: '700',
  },
  btnDimmed: {
    opacity: 0.72,
  },
  footerDisclaimer: {
    fontSize: 12,
    lineHeight: 18,
    textAlign: 'center',
    marginTop: 2,
  },
});
