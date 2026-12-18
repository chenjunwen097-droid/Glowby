import { useEffect, useRef, useState } from 'react';
import { Animated, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { EMOTION_ASSETS } from '../../src/assets/emotionAssets';
import { GlassSurface, Screen } from '../../src/components';
import { useStatusCards } from '../../src/providers';
import { EMOTION_LABELS } from '../../src/state/statusCard';
import { useThemeTokens } from '../../src/theme';

export default function StatusCardPreviewScreen() {
  const tokens = useThemeTokens();
  const router = useRouter();
  const { draft, setDraft, publishCard } = useStatusCards();

  const stampScale = useRef(new Animated.Value(0.6)).current;
  const stampOpacity = useRef(new Animated.Value(0)).current;
  const [stamped, setStamped] = useState(false);
  const navTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!draft) {
      router.replace('/emotion/card' as never);
    }
  }, [draft, router]);

  useEffect(() => {
    return () => {
      if (navTimerRef.current) {
        clearTimeout(navTimerRef.current);
      }
    };
  }, []);

  if (!draft) {
    return null;
  }

  const handlePublish = () => {
    if (stamped) return;
    setStamped(true);
    publishCard(draft);
    setDraft(null);

    Animated.parallel([
      Animated.spring(stampScale, {
        toValue: 1,
        useNativeDriver: true,
        damping: 12,
        stiffness: 180,
      }),
      Animated.timing(stampOpacity, {
        toValue: 1,
        duration: 180,
        useNativeDriver: true,
      }),
    ]).start();

    navTimerRef.current = setTimeout(() => {
      router.replace('/(tabs)' as never);
    }, 420);
  };

  return (
    <Screen safeAreaBottom>
      <View style={styles.container}>
        <Pressable onPress={() => router.back()} style={styles.backRow}>
          <Text style={[styles.backText, { color: tokens.textAccent }]}>‹ 返回修改</Text>
        </Pressable>

        <Text style={[styles.heading, { color: tokens.textPrimary }]}>状态卡片预览</Text>

        <GlassSurface level="L2" contentStyle={styles.polaroid}>
          {draft.photoUrl ? (
            <Image source={{ uri: draft.photoUrl }} style={styles.photo} />
          ) : null}

          <View style={styles.emotionRow}>
            <Image source={EMOTION_ASSETS[draft.emotion]} style={styles.emotionIcon} />
            <Text style={[styles.emotionTitle, { color: tokens.textAccent }]}>
              {EMOTION_LABELS[draft.emotion]}
            </Text>
          </View>

          <Text style={[styles.noteText, { color: tokens.textPrimary }]}>{draft.note}</Text>
          <Text style={[styles.meta, { color: tokens.textSecondary }]}>
            发布后 48 小时内彼此可见，到期自动流转至共同回忆
          </Text>

          <Animated.View
            pointerEvents="none"
            style={[
              styles.stampBadge,
              {
                borderColor: tokens.textAccent,
                opacity: stampOpacity,
                transform: [{ scale: stampScale }, { rotate: '-10deg' }],
              },
            ]}
          >
            <Text style={[styles.stampText, { color: tokens.textAccent }]}>已盖章</Text>
          </Animated.View>
        </GlassSurface>

        <Pressable onPress={handlePublish} disabled={stamped} style={styles.ctaWrap}>
          <LinearGradient
            colors={tokens.ctaGradient}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.ctaBtn}
          >
            <Text style={styles.ctaText}>
              {stamped ? '正在发布...' : '盖章发布（48h 有效）'}
            </Text>
          </LinearGradient>
        </Pressable>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, paddingHorizontal: 20, paddingTop: 14, gap: 16 },
  backRow: { alignSelf: 'flex-start', paddingVertical: 6 },
  backText: { fontSize: 15, fontWeight: '600' },
  heading: { fontSize: 24, fontWeight: '700' },
  polaroid: { padding: 20, gap: 14 },
  photo: { width: '100%', height: 180, borderRadius: 14 },
  emotionRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  emotionIcon: { width: 36, height: 36 },
  emotionTitle: { fontSize: 16, fontWeight: '700' },
  noteText: { fontSize: 16, lineHeight: 24 },
  meta: { fontSize: 12 },
  stampBadge: {
    position: 'absolute',
    top: 18,
    right: 18,
    borderWidth: 2,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  stampText: { fontSize: 13, fontWeight: '800' },
  ctaWrap: { height: 48, borderRadius: 24, overflow: 'hidden', marginTop: 8 },
  ctaBtn: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  ctaText: { color: '#260F00', fontSize: 15, fontWeight: '700' },
});
