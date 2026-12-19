import { useEffect, useRef, useState } from 'react';
import {
  Image,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import {
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
} from 'expo-audio';
import { LinearGradient } from 'expo-linear-gradient';
import { EMOTION_ASSETS } from '../assets/emotionAssets';
import { EMOTION_KEYS, type EmotionKey } from '../assets/placeholderSpec';
import {
  CAPSULE_MAX_AUDIO_SECONDS,
  CAPSULE_MAX_SCHEDULE_MS,
  canProceedToPreview,
  clampScheduleMs,
  createEmptyCapsuleDraft,
  floorToMinuteMs,
  formatCapsuleScheduleLabel,
  validateCapsuleSchedule,
  type CapsuleDraft,
} from '../state/capsule';
import { EMOTION_LABELS } from '../state/statusCard';
import { useThemeTokens } from '../theme';
import { GlassSurface } from './GlassSurface';

export interface CapsuleSealSheetProps {
  visible: boolean;
  initialDraft?: CapsuleDraft | null;
  onClose: () => void;
  onPreview: (draft: CapsuleDraft) => void;
}

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

const QUICK_OFFSETS = [
  { label: '+15分', deltaMs: 15 * MINUTE_MS },
  { label: '+1小时', deltaMs: HOUR_MS },
  { label: '+1天', deltaMs: DAY_MS },
  { label: '+3天', deltaMs: CAPSULE_MAX_SCHEDULE_MS },
] as const;

/**
 * Opaque capsule sealing drawer (`spec.md` §2.3.10 & §6.2):
 * - Text-only OR voice-only supported (recording is strictly optional).
 * - Schedule clamped to `[now (minute), now + 72h]`.
 */
export function CapsuleSealSheet({
  visible,
  initialDraft,
  onClose,
  onPreview,
}: CapsuleSealSheetProps) {
  const tokens = useThemeTokens();
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);

  const [emotion, setEmotion] = useState<EmotionKey | null>('missing');
  const [content, setContent] = useState('');
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [audioDurationSec, setAudioDurationSec] = useState<number | null>(null);
  const [transcript, setTranscript] = useState<string | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [recordElapsedSec, setRecordElapsedSec] = useState(0);
  const [scheduleMode, setScheduleMode] = useState<'immediate' | 'scheduled'>('immediate');
  const [scheduleBaseMs, setScheduleBaseMs] = useState(() => floorToMinuteMs(Date.now()));
  const [scheduledMs, setScheduledMs] = useState(() =>
    clampScheduleMs(Date.now() + HOUR_MS, Date.now()),
  );
  const [error, setError] = useState<string | null>(null);

  const tickTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const recordStartRef = useRef<number>(0);

  const clearTick = () => {
    if (tickTimerRef.current) {
      clearInterval(tickTimerRef.current);
      tickTimerRef.current = null;
    }
  };

  useEffect(() => {
    if (!visible) {
      clearTick();
      return;
    }
    const seed = initialDraft ?? createEmptyCapsuleDraft();
    const nowMin = floorToMinuteMs(Date.now());
    setEmotion(seed.emotion ?? 'missing');
    setContent(seed.content);
    setAudioUrl(seed.audioUrl);
    setAudioDurationSec(seed.audioDurationSec);
    setTranscript(seed.transcript);
    setScheduleMode(seed.scheduleMode);
    setScheduleBaseMs(nowMin);
    setScheduledMs(
      seed.scheduledDeliverAt
        ? clampScheduleMs(Date.parse(seed.scheduledDeliverAt), nowMin)
        : clampScheduleMs(nowMin + HOUR_MS, nowMin),
    );
    setIsRecording(false);
    setRecordElapsedSec(0);
    setError(null);
  }, [visible, initialDraft]);

  useEffect(() => {
    return () => {
      clearTick();
    };
  }, []);

  const stopRecording = async () => {
    clearTick();
    try {
      await recorder.stop();
      const elapsed = Math.min(
        CAPSULE_MAX_AUDIO_SECONDS,
        Math.max(1, Math.round((Date.now() - recordStartRef.current) / 1000)),
      );
      setIsRecording(false);
      setAudioUrl(recorder.uri ?? null);
      setAudioDurationSec(elapsed);
      setRecordElapsedSec(elapsed);
    } catch {
      setIsRecording(false);
      setError('结束录音失败，请重试');
    }
  };

  const handleToggleRecording = async () => {
    if (isRecording) {
      await stopRecording();
      return;
    }
    setError(null);
    try {
      const perm = await requestRecordingPermissionsAsync();
      if (!perm.granted) {
        setError('需要麦克风权限才能录制可选原声，你也可以直接写文字封存');
        return;
      }
      await setAudioModeAsync({
        allowsRecording: true,
        playsInSilentMode: true,
      });
      await recorder.prepareToRecordAsync();
      recordStartRef.current = Date.now();
      setRecordElapsedSec(0);
      setIsRecording(true);
      recorder.record();

      clearTick();
      tickTimerRef.current = setInterval(() => {
        const secs = Math.floor((Date.now() - recordStartRef.current) / 1000);
        if (secs >= CAPSULE_MAX_AUDIO_SECONDS) {
          void stopRecording();
          return;
        }
        setRecordElapsedSec(secs);
      }, 250);
    } catch {
      setIsRecording(false);
      setError('当前环境暂无法开启录音，仍可直接输入文字封存');
    }
  };

  const getFreshBaseMs = () => Math.max(scheduleBaseMs, floorToMinuteMs(Date.now()));

  const adjustSchedule = (deltaMs: number) => {
    const freshBase = getFreshBaseMs();
    setScheduleBaseMs(freshBase);
    setScheduledMs((prev) => clampScheduleMs(prev + deltaMs, freshBase));
    setError(null);
  };

  const handlePreview = () => {
    if (isRecording) {
      setError('请先结束当前录音再预览封存');
      return;
    }
    if (!canProceedToPreview({ content, audioUrl })) {
      setError('写一段话或录一段原声（二选一即可）后再封存');
      return;
    }
    const freshBase = getFreshBaseMs();
    setScheduleBaseMs(freshBase);
    const scheduledDeliverAt =
      scheduleMode === 'scheduled' ? new Date(scheduledMs).toISOString() : null;
    const scheduleCheck = validateCapsuleSchedule(scheduledDeliverAt, freshBase);
    if (!scheduleCheck.valid) {
      setError(scheduleCheck.error);
      return;
    }

    setError(null);
    onPreview({
      emotion,
      content,
      audioUrl,
      audioDurationSec,
      transcript,
      scheduleMode,
      scheduledDeliverAt,
    });
  };

  if (!visible) {
    return null;
  }

  return (
    <Modal transparent animationType="slide" visible onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <GlassSurface
          level="L2"
          opaque
          borderRadius={28}
          style={styles.sheetOuter}
          contentStyle={styles.sheetContent}
        >
          <View style={styles.header}>
            <Text style={[styles.title, { color: tokens.textPrimary }]}>封存一枚情感胶囊</Text>
            <Pressable onPress={onClose} hitSlop={8}>
              <Text style={[styles.closeText, { color: tokens.textSecondary }]}>✕</Text>
            </Pressable>
          </View>

          <KeyboardAwareScrollView
            style={styles.scroll}
            contentContainerStyle={styles.scrollContent}
            keyboardShouldPersistTaps="handled"
          >
            {/* Mood Stickers */}
            <Text style={[styles.label, { color: tokens.textSecondary }]}>心情贴纸（可选）</Text>
            <View style={styles.moodGrid}>
              {EMOTION_KEYS.map((key) => {
                const selected = key === emotion;
                return (
                  <Pressable
                    key={key}
                    onPress={() => setEmotion((prev) => (prev === key ? null : key))}
                    style={[
                      styles.moodCell,
                      selected && {
                        borderColor: tokens.textAccent,
                        backgroundColor: tokens.tabBarActiveBg,
                      },
                    ]}
                  >
                    <Image source={EMOTION_ASSETS[key]} style={styles.moodIcon} />
                    <Text
                      style={[
                        styles.moodLabel,
                        { color: selected ? tokens.textAccent : tokens.textSecondary },
                      ]}
                    >
                      {EMOTION_LABELS[key]}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {/* Letter Text (text-only supported) */}
            <Text style={[styles.label, { color: tokens.textSecondary }]}>信件正文</Text>
            <TextInput
              value={content}
              onChangeText={setContent}
              placeholder="写下想留给此刻或未来 TA 的话（不强制录音）"
              placeholderTextColor={tokens.textSecondary}
              multiline
              style={[styles.textInput, { color: tokens.textPrimary, borderColor: tokens.l1Border }]}
            />

            {/* Optional Voice Recording */}
            <Text style={[styles.label, { color: tokens.textSecondary }]}>
              封存原声（可选，最长 {CAPSULE_MAX_AUDIO_SECONDS} 秒）
            </Text>
            <View style={styles.voiceRow}>
              <Pressable
                onPress={() => void handleToggleRecording()}
                style={[
                  styles.voiceBtn,
                  {
                    borderColor: isRecording ? '#F28B82' : tokens.l1Border,
                    backgroundColor: tokens.surfaceL1Bg,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.voiceBtnText,
                    { color: isRecording ? '#F28B82' : tokens.textAccent },
                  ]}
                >
                  {isRecording
                    ? `结束录音（${recordElapsedSec}s）`
                    : audioUrl
                      ? `重新录制（已录 ${audioDurationSec ?? 0}s）`
                      : '录制一段原声'}
                </Text>
              </Pressable>
              {audioUrl && !isRecording ? (
                <Pressable
                  onPress={() => {
                    setAudioUrl(null);
                    setAudioDurationSec(null);
                    setTranscript(null);
                  }}
                  style={[styles.clearVoiceBtn, { borderColor: tokens.l1Border }]}
                >
                  <Text style={{ color: tokens.textSecondary, fontSize: 12 }}>移除</Text>
                </Pressable>
              ) : null}
            </View>
            {audioUrl ? (
              <Pressable
                onPress={() =>
                  setTranscript((prev) => (prev ? null : '（封存转写预览将在拆封后对收件人可见）'))
                }
              >
                <Text style={[styles.transcriptToggle, { color: tokens.textSecondary }]}>
                  {transcript ? '☑ 已附带转文字预览（拆封前全脱敏）' : '☐ 可选：封存时附带转文字预览'}
                </Text>
              </Pressable>
            ) : null}

            {/* Schedule Picker: Immediate to +3 days (72h) minute precision */}
            <Text style={[styles.label, { color: tokens.textSecondary }]}>寄出时间</Text>
            <View style={styles.modeRow}>
              <Pressable
                onPress={() => setScheduleMode('immediate')}
                style={[
                  styles.modeChip,
                  { borderColor: tokens.l1Border },
                  scheduleMode === 'immediate' && {
                    backgroundColor: tokens.tabBarActiveBg,
                    borderColor: tokens.textAccent,
                  },
                ]}
              >
                <Text
                  style={{
                    color: scheduleMode === 'immediate' ? tokens.textAccent : tokens.textSecondary,
                    fontWeight: '600',
                    fontSize: 13,
                  }}
                >
                  立即寄出
                </Text>
              </Pressable>
              <Pressable
                onPress={() => setScheduleMode('scheduled')}
                style={[
                  styles.modeChip,
                  { borderColor: tokens.l1Border },
                  scheduleMode === 'scheduled' && {
                    backgroundColor: tokens.tabBarActiveBg,
                    borderColor: tokens.textAccent,
                  },
                ]}
              >
                <Text
                  style={{
                    color: scheduleMode === 'scheduled' ? tokens.textAccent : tokens.textSecondary,
                    fontWeight: '600',
                    fontSize: 13,
                  }}
                >
                  定时寄出（3 天内）
                </Text>
              </Pressable>
            </View>

            {scheduleMode === 'scheduled' ? (
              <View style={[styles.scheduleBox, { borderColor: tokens.l1Border }]}>
                <Text style={[styles.scheduleValue, { color: tokens.textPrimary }]}>
                  {formatCapsuleScheduleLabel(new Date(scheduledMs).toISOString())}
                </Text>
                <View style={styles.quickRow}>
                  {QUICK_OFFSETS.map((item) => (
                    <Pressable
                      key={item.label}
                      onPress={() =>
                        setScheduledMs(clampScheduleMs(scheduleBaseMs + item.deltaMs, scheduleBaseMs))
                      }
                      style={[styles.stepChip, { borderColor: tokens.l1Border }]}
                    >
                      <Text style={[styles.stepChipText, { color: tokens.textAccent }]}>
                        {item.label}
                      </Text>
                    </Pressable>
                  ))}
                </View>
                <View style={styles.stepperRow}>
                  {[
                    { label: '-1小时', delta: -HOUR_MS },
                    { label: '-1分', delta: -MINUTE_MS },
                    { label: '+1分', delta: MINUTE_MS },
                    { label: '+1小时', delta: HOUR_MS },
                  ].map((btn) => (
                    <Pressable
                      key={btn.label}
                      onPress={() => adjustSchedule(btn.delta)}
                      style={[styles.stepChip, { borderColor: tokens.l1Border }]}
                    >
                      <Text style={[styles.stepChipText, { color: tokens.textSecondary }]}>
                        {btn.label}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </View>
            ) : null}

            {error ? <Text style={[styles.error, { color: tokens.danger }]}>{error}</Text> : null}

            <Pressable onPress={handlePreview} style={styles.ctaWrap}>
              <LinearGradient
                colors={tokens.ctaGradient}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={styles.ctaBtn}
              >
                <Text style={styles.ctaText}>预览并封存</Text>
              </LinearGradient>
            </Pressable>
          </KeyboardAwareScrollView>
        </GlassSurface>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(10,6,3,0.72)',
    justifyContent: 'flex-end',
  },
  sheetOuter: {
    width: '100%',
    maxHeight: '90%',
  },
  sheetContent: {
    paddingHorizontal: 18,
    paddingTop: 18,
    paddingBottom: 24,
    gap: 10,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  title: { fontSize: 18, fontWeight: '700' },
  closeText: { fontSize: 18, paddingHorizontal: 6 },
  scroll: { maxHeight: 540 },
  scrollContent: { gap: 10, paddingBottom: 12 },
  label: { fontSize: 12, fontWeight: '600', marginTop: 4 },
  moodGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  moodCell: {
    width: '15.2%',
    alignItems: 'center',
    paddingVertical: 5,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: 'transparent',
    gap: 2,
  },
  moodIcon: { width: 24, height: 24 },
  moodLabel: { fontSize: 10 },
  textInput: {
    minHeight: 84,
    borderRadius: 14,
    borderWidth: 1,
    padding: 12,
    fontSize: 14,
    textAlignVertical: 'top',
  },
  voiceRow: { flexDirection: 'row', gap: 8 },
  voiceBtn: {
    flex: 1,
    height: 42,
    borderRadius: 21,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  voiceBtnText: { fontSize: 13, fontWeight: '600' },
  clearVoiceBtn: {
    height: 42,
    paddingHorizontal: 14,
    borderRadius: 21,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  transcriptToggle: { fontSize: 12 },
  modeRow: { flexDirection: 'row', gap: 10 },
  modeChip: {
    flex: 1,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scheduleBox: {
    borderWidth: 1,
    borderRadius: 16,
    padding: 12,
    gap: 10,
  },
  scheduleValue: {
    fontSize: 16,
    fontWeight: '700',
    textAlign: 'center',
  },
  quickRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 6,
  },
  stepperRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 6,
  },
  stepChip: {
    flex: 1,
    height: 34,
    borderRadius: 17,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepChipText: { fontSize: 11, fontWeight: '600' },
  error: { fontSize: 12 },
  ctaWrap: { height: 48, borderRadius: 24, overflow: 'hidden', marginTop: 6 },
  ctaBtn: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  ctaText: { color: '#260F00', fontSize: 15, fontWeight: '700' },
});
