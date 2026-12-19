import { useEffect, useRef, useState } from 'react';
import { Animated, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { useRouter } from 'expo-router';
import {
  BackButton,
  CapsuleArt,
  CapsuleAudioPlayer,
  GlassSurface,
  LocalDemoBanner,
  PrimaryButton,
  Screen,
  SecondaryButton,
} from '../../src/components';
import { useAuth, useCapsules } from '../../src/providers';
import { formatCapsuleScheduleLabel } from '../../src/state/capsule';
import { useThemeTokens } from '../../src/theme';

export default function CapsuleResultScreen() {
  const tokens = useThemeTokens();
  const router = useRouter();
  const { tier, requestAccess } = useAuth();
  const { draft, sendDraft } = useCapsules();

  const [isUnsealedPreview, setIsUnsealedPreview] = useState(false);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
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
    setSendError(null);
    void sendDraft(draft).then((created) => {
      setSending(false);
      if (created) {
        router.replace('/emotion/capsule' as never);
      } else {
        setSendError('寄出失败，请检查网络后重试，草稿还在。');
      }
    });
  };

  return (
    <Screen safeAreaBottom>
      <ScrollView contentContainerStyle={styles.scroll}>
        <BackButton label="返回修改" onPress={() => router.back()} />

        <Text style={[styles.heading, { color: tokens.textPrimary }]}>预览与试拆封</Text>
        <LocalDemoBanner subject="情感胶囊" />
        <Text style={[styles.subheading, { color: tokens.textSecondary }]}>
          {draft.scheduleMode === 'scheduled' && draft.scheduledDeliverAt
            ? `定时寄出 · ${formatCapsuleScheduleLabel(draft.scheduledDeliverAt)}`
            : '立即寄出 · 拆封前对收件人严格脱敏'}
        </Text>

        <Animated.View style={{ transform: [{ scaleX: flipScale }] }}>
          <GlassSurface level="L2" contentStyle={styles.previewCard}>
            {!isUnsealedPreview ? (
              <Pressable onPress={() => toggleFlip(true)} style={styles.sealedWrap}>
                {/* 中央 160dp 发光胶囊 + 呼吸（旧版预览形态），轻点试拆封保留 */}
                <CapsuleArt size={160} glowing />
                <Text style={[styles.sealedTitle, { color: tokens.textPrimary }]}>轻点试拆封</Text>
                <Text style={[styles.sealedSub, { color: tokens.textSecondary }]}>
                  确认封存后的展示效果，发送前收件人不会看到任何内容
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
                <SecondaryButton
                  compact
                  label="重新合上"
                  onPress={() => toggleFlip(false)}
                />
              </View>
            )}
          </GlassSurface>
        </Animated.View>

        <Text style={[styles.simNote, { color: tokens.textSecondary }]}>
          {tier === 'paired'
            ? '寄出后封存送达 TA，拆封前内容严格脱敏。'
            : '当前未配对，寄出后仅在本机模拟保存，不会同步给 TA。'}
        </Text>
        {sendError ? (
          <Text style={[styles.simNote, { color: tokens.textAccent }]}>
            {sendError}
          </Text>
        ) : null}

        <View style={styles.actionRow}>
          <SecondaryButton flex label="返回修改" onPress={() => router.back()} />
          <PrimaryButton
            flex
            label={sending ? '寄出中...' : tier === 'paired' ? '寄出胶囊' : '本机模拟寄出'}
            onPress={handleSend}
            disabled={sending}
          />
        </View>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  scroll: { paddingHorizontal: 18, paddingTop: 14, paddingBottom: 40, gap: 16 },
  heading: { fontSize: 24, fontWeight: '700' },
  subheading: { fontSize: 13 },
  previewCard: { padding: 22, gap: 16 },
  sealedWrap: { alignItems: 'center', paddingVertical: 16, gap: 12 },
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
  simNote: { fontSize: 12, textAlign: 'center' },
  actionRow: { flexDirection: 'row', gap: 12 },
});
