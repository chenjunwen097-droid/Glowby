import { useEffect, useRef, useState } from 'react';
import {
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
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
import {
  CAPSULE_MAX_AUDIO_SECONDS,
  CAPSULE_MAX_SCHEDULE_MS,
  canProceedToPreview,
  clampScheduleMs,
  createEmptyCapsuleDraft,
  floorToMinuteMs,
  formatCapsuleScheduleLabel,
  getCapsuleScheduleParts,
  stepCapsuleScheduleField,
  validateCapsuleSchedule,
  type CapsuleScheduleField,
  type CapsuleDraft,
} from '../state/capsule';
import { useThemeTokens } from '../theme';
import { GlassSurface } from './GlassSurface';

export interface CapsuleSealSheetProps {
  visible: boolean;
  initialDraft?: CapsuleDraft | null;
  onClose: () => void;
  onPreview: (draft: CapsuleDraft) => void;
}

const HOUR_MS = 60 * 60 * 1000;

const SCHEDULE_FIELDS: { field: CapsuleScheduleField; label: string }[] = [
  { field: 'year', label: '年' },
  { field: 'month', label: '月' },
  { field: 'day', label: '日' },
  { field: 'hour', label: '时' },
  { field: 'minute', label: '分' },
];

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
  const { height: windowHeight } = useWindowDimensions();
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);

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

  const stepSchedule = (field: CapsuleScheduleField, delta: 1 | -1) => {
    const freshBase = getFreshBaseMs();
    setScheduleBaseMs(freshBase);
    const result = stepCapsuleScheduleField(scheduledMs, field, delta, freshBase);
    setScheduledMs(result.ms);
    setError(result.error);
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
      // #69 去掉心情选择：draft emotion 恒为空（后端字段留空不回收）。
      emotion: null,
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
          style={[styles.sheetOuter, { maxHeight: Math.round(windowHeight * 0.92) }]}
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
                {/* 自绘年月日时分步进选择器（无 datetimepicker 依赖）：过去/超 72h 拦截不改值 */}
                <View style={styles.pickerRow}>
                  {SCHEDULE_FIELDS.map(({ field, label }) => {
                    const parts = getCapsuleScheduleParts(scheduledMs);
                    const value =
                      field === 'year'
                        ? String(parts.year)
                        : String(parts[field]).padStart(2, '0');
                    return (
                      <View key={field} style={styles.pickerCol}>
                        <Pressable
                          onPress={() => stepSchedule(field, 1)}
                          hitSlop={6}
                          accessibilityLabel={`${label}加一`}
                          style={[styles.pickerStep, { borderColor: tokens.l1Border }]}
                        >
                          <Text style={{ color: tokens.textAccent, fontSize: 13 }}>＋</Text>
                        </Pressable>
                        <Text style={[styles.pickerValue, { color: tokens.textPrimary }]}>
                          {value}
                          <Text style={{ color: tokens.textSecondary, fontSize: 11 }}>{label}</Text>
                        </Text>
                        <Pressable
                          onPress={() => stepSchedule(field, -1)}
                          hitSlop={6}
                          accessibilityLabel={`${label}减一`}
                          style={[styles.pickerStep, { borderColor: tokens.l1Border }]}
                        >
                          <Text style={{ color: tokens.textSecondary, fontSize: 13 }}>－</Text>
                        </Pressable>
                      </View>
                    );
                  })}
                </View>
                <Text style={[styles.scheduleHint, { color: tokens.textSecondary }]}>
                  可选未来 3 天（72 小时）内，精确到分钟
                </Text>
              </View>
            ) : null}

            {error ? <Text style={styles.error}>{error}</Text> : null}

          </KeyboardAwareScrollView>
          {/* CTA 在滚动区外：一屏内恒可见 */}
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
  },
  sheetContent: {
    flexShrink: 1,
    minHeight: 0,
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
  scroll: { flexShrink: 1 },
  scrollContent: { gap: 10, paddingBottom: 12 },
  label: { fontSize: 12, fontWeight: '600', marginTop: 4 },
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
  pickerRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 6 },
  pickerCol: { flex: 1, alignItems: 'center', gap: 4 },
  pickerStep: {
    width: '100%',
    height: 30,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pickerValue: { fontSize: 15, fontWeight: '700' },
  scheduleHint: { fontSize: 11, textAlign: 'center' },
  error: { color: '#F28B82', fontSize: 12 },
  ctaWrap: { height: 48, borderRadius: 24, overflow: 'hidden', marginTop: 6 },
  ctaBtn: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  ctaText: { color: '#260F00', fontSize: 15, fontWeight: '700' },
});
