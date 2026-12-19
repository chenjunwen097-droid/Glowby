import { useEffect, useRef, useState } from 'react';
import { Animated, Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { EMOTION_ASSETS } from '../../src/assets/emotionAssets';
import { CapsuleAudioPlayer, GlassSurface, LocalDemoBanner, Screen } from '../../src/components';
import { useAuth, useCapsules } from '../../src/providers';
import { formatCapsuleScheduleLabel } from '../../src/state/capsule';
import { EMOTION_LABELS } from '../../src/state/statusCard';
import { useThemeTokens } from '../../src/theme';

export default function CapsuleResultScreen() {
  const tokens = useThemeTokens();
  const router = useRouter();
  const { tier, requestAccess } = useAuth();
  const { draft, sendDraft } = useCapsules();

  const [isUnsealedPreview, setIsUnsealedPreview] = useState(false);
  const [sending, setSending] = useState(false);
  const flipScale = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    if (!draft) {
      router.replace('/emotion/capsule' as never);
    }
  }, [draft, router]);

  if (!draft) {
    return null;
  }

  const toggleFlip = (nextOpen: boolean) => {
    Animated.timing(flipScale, {
      toValue: 0.08,
      duration: 140,
      useNativeDriver: true,
    }).start(() => {
      setIsUnsealedPreview(nextOpen);
      Animated.spring(flipScale, {
        toValue: 1,
        useNativeDriver: true,
        damping: 14,
        stiffness: 180,
      }).start();
    });
  };

  const handleSend = () => {
    if (sending) return;
    if (tier === 'guest') {
      requestAccess('capsule_send', '/emotion/capsule');
      return;
    }
    setSending(true);
    const created = sendDraft(draft);
    setSending(false);
    if (created) {
      router.replace('/emotion/capsule' as never);
    }
  };

  return (
    <Screen safeAreaBottom>
      <ScrollView contentContainerStyle={styles.scroll}>
        <Pressable onPress={() => router.back()} style={styles.backRow}>
          <Text style={[styles.backText, { color: tokens.textAccent }]}>‹ 返回修改</Text>
        </Pressable>

        <Text style={[styles.heading, { color: tokens.textPrimary }]}>预览与试拆封</Text>
        <LocalDemoBanner subject="情感胶囊" />
        <Text style={[styles.subheading, { color: tokens.textSecondary }]}>
          {draft.scheduleMode === 'scheduled' && draft.scheduledDeliverAt
            ? `定时寄出 · ${formatCapsuleScheduleLabel(draft.scheduledDeliverAt)}`
            : '立即寄出 · 拆封前对收件人严格脱敏'}
        </Text>

        <Animated.View style={{ transform: [{ scaleX: flipScale }] }}>
          <GlassSurface level="L2" contentStyle={styles.previewCard}>
            <View style={styles.moodRow}>
              {draft.emotion ? (
                <Image source={EMOTION_ASSETS[draft.emotion]} style={styles.emotionIcon} />
              ) : null}
              <Text style={[styles.moodLabel, { color: tokens.textAccent }]}>
                {draft.emotion ? EMOTION_LABELS[draft.emotion] : '情感胶囊'}
              </Text>
            </View>

            {!isUnsealedPreview ? (
              <Pressable onPress={() => toggleFlip(true)} style={styles.sealedWrap}>
                <View
                  style={[
                    styles.waxSeal,
                    { borderColor: tokens.textAccent, backgroundColor: tokens.tabBarActiveBg },
                  ]}
                >
                  <Text style={[styles.waxText, { color: tokens.textAccent }]}>封</Text>
                </View>
                <Text style={[styles.sealedTitle, { color: tokens.textPrimary }]}>轻点试拆封</Text>
                <Text style={[styles.sealedSub, { color: tokens.textSecondary }]}>
                  确认封蜡后的展示效果，发送前收件人不会看到任何内容
                </Text>
              </Pressable>
            ) : (
              <View style={styles.openWrap}>
                {draft.content.trim().length > 0 ? (
                  <Text style={[styles.contentText, { color: tokens.textPrimary }]}>
                    {draft.content.trim()}
                  </Text>
                ) : null}
                {draft.audioUrl ? (
                  <CapsuleAudioPlayer
                    uri={draft.audioUrl}
                    durationSec={draft.audioDurationSec}
                    label="试听封存的原声"
                  />
                ) : null}
                {draft.transcript ? (
                  <View style={[styles.transcriptBox, { borderColor: tokens.l1Border }]}>
                    <Text style={[styles.transcriptHint, { color: tokens.textSecondary }]}>
                      {draft.transcript}
                    </Text>
                  </View>
                ) : null}
                <Pressable
                  onPress={() => toggleFlip(false)}
                  style={[styles.resealBtn, { borderColor: tokens.l1Border }]}
                >
                  <Text style={[styles.resealText, { color: tokens.textAccent }]}>重新合上封蜡</Text>
                </Pressable>
              </View>
            )}
          </GlassSurface>
        </Animated.View>

        <Text style={[styles.simNote, { color: tokens.textSecondary }]}>
          {tier === 'unpaired'
            ? '当前未配对，寄出后仅在本机模拟保存，不会同步给 TA。'
            : '本机演示：寄出后仅在本机模拟保存，不会同步给 TA。'}
        </Text>

        <View style={styles.actionRow}>
          <Pressable
            onPress={() => router.back()}
            style={[styles.secondaryBtn, { borderColor: tokens.l1Border }]}
          >
            <Text style={[styles.secondaryText, { color: tokens.textSecondary }]}>返回修改</Text>
          </Pressable>
          <Pressable onPress={handleSend} disabled={sending} style={styles.ctaWrap}>
            <LinearGradient
              colors={tokens.ctaGradient}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={styles.ctaBtn}
            >
              <Text style={styles.ctaText}>
                {sending ? '寄出中...' : '本机模拟寄出'}
              </Text>
            </LinearGradient>
          </Pressable>
        </View>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  scroll: { paddingHorizontal: 18, paddingTop: 14, paddingBottom: 40, gap: 16 },
  backRow: { alignSelf: 'flex-start', paddingVertical: 6 },
  backText: { fontSize: 15, fontWeight: '600' },
  heading: { fontSize: 24, fontWeight: '700' },
  subheading: { fontSize: 13 },
  previewCard: { padding: 22, gap: 16 },
  moodRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  emotionIcon: { width: 32, height: 32 },
  moodLabel: { fontSize: 15, fontWeight: '700' },
  sealedWrap: { alignItems: 'center', paddingVertical: 28, gap: 12 },
  waxSeal: {
    width: 76,
    height: 76,
    borderRadius: 38,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  waxText: { fontSize: 28, fontWeight: '800' },
  sealedTitle: { fontSize: 17, fontWeight: '700' },
  sealedSub: { fontSize: 13, textAlign: 'center', lineHeight: 19 },
  openWrap: { gap: 14 },
  contentText: { fontSize: 15, lineHeight: 24 },
  transcriptBox: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 10,
  },
  transcriptHint: { fontSize: 12, lineHeight: 18 },
  resealBtn: {
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  resealText: { fontSize: 13, fontWeight: '600' },
  simNote: { fontSize: 12, textAlign: 'center' },
  actionRow: { flexDirection: 'row', gap: 12 },
  secondaryBtn: {
    flex: 1,
    height: 48,
    borderRadius: 24,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryText: { fontSize: 14, fontWeight: '600' },
  ctaWrap: { flex: 1, height: 48, borderRadius: 24, overflow: 'hidden' },
  ctaBtn: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  ctaText: { color: '#260F00', fontSize: 15, fontWeight: '700' },
});
