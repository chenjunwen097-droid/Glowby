import { useCallback, useEffect, useRef, useState, type ComponentType, type ReactNode } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import {
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
} from 'expo-audio';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { KeyboardController, useReanimatedKeyboardAnimation } from 'react-native-keyboard-controller';
import Animated, { runOnJS, useAnimatedReaction, useAnimatedStyle } from 'react-native-reanimated';
import {
  COMPOSER_PARAMS,
  classifyVoiceGesture,
  finalizeVoiceGesture,
  micPermissionNotice,
  panelHeightFor,
  shouldAutoStopRecording,
  shouldDispatchKeyboardHide,
  shouldDispatchKeyboardShow,
  slotHeightFor,
  type VoiceGestureInput,
  type VoiceGestureOutcome,
} from '../../composer/composerSeam';
import { loadKeyboardHeight, persistKeyboardHeight } from '../../composer/keyboardHeightStorage';
import {
  INITIAL_COMPOSER_STATE,
  reduceComposerState,
  type ComposerEvent,
  type ComposerVariant,
} from '../../state/composer';
import { useThemeTokens } from '../../theme';

export type ComposerToolAction = 'album' | 'camera' | 'file' | 'mediation';

export interface ComposerVoiceResult {
  uri: string;
  durationMs: number;
}

export interface ComposerBaseProps {
  variant: ComposerVariant;
  value: string;
  onChangeText: (text: string) => void;
  onSendText: (text: string) => void;
  /** Full variant: release-in-place sends the original voice. */
  onSendVoice?: (voice: ComposerVoiceResult) => void;
  /** Slide-to-transcribe (full) / release-to-transcribe (agent). */
  onTranscribeVoice?: (voice: ComposerVoiceResult) => void;
  /** Full variant only: 2x2 tool panel actions. */
  onToolAction?: (action: ComposerToolAction) => void;
  placeholder?: string;
  disabled?: boolean;
}

// Reanimated 3.17's Animated.View JSX types recurse infinitely against
// RN 0.88 in this repo; bind the animated slot through a narrow props type.
const SlotView = (Animated as unknown as {
  createAnimatedComponent: (component: unknown) => unknown;
}).createAnimatedComponent(View) as ComponentType<{
  style?: unknown;
  children?: ReactNode;
}>;

const EMOJI_CHOICES = [
  '😊', '😂', '🥰', '😍', '😘', '🤗', '😴', '🥺',
  '😭', '😅', '🤔', '👍', '❤️', '🌙', '☀️', '🎂',
  '🍰', '☕', '🌸', '🐻', '✨', '💤', '🫂', '💌',
];

const TOOL_ACTIONS: { action: ComposerToolAction; label: string; glyph: string }[] = [
  { action: 'album', label: '相册', glyph: '🖼' },
  { action: 'camera', label: '拍照', glyph: '📷' },
  { action: 'file', label: '文件', glyph: '📁' },
  { action: 'mediation', label: '双边沟通', glyph: '💬' },
];

/**
 * Shared composer implementation behind MessageComposer (full) and
 * AgentComposer (agent). Keyboard handling is resize +
 * react-native-keyboard-controller only: no KeyboardAvoidingView, no manual
 * paddingBottom. Panel/hold-slot height comes from the PROTO-01 seam.
 */
export function ComposerBase({
  variant,
  value,
  onChangeText,
  onSendText,
  onSendVoice,
  onTranscribeVoice,
  onToolAction,
  placeholder = '说点什么…',
  disabled = false,
}: ComposerBaseProps) {
  const tokens = useThemeTokens();
  const { width: screenWidth } = useWindowDimensions();
  const [state, setState] = useState(INITIAL_COMPOSER_STATE);
  const stateRef = useRef(state);
  stateRef.current = state;
  const inputRef = useRef<{ focus: () => void } | null>(null);
  const [persistedHeight, setPersistedHeight] = useState<number | null>(null);
  const persistedRef = useRef<number | null>(null);
  const panelHeight = panelHeightFor(persistedHeight);

  const dispatch = useCallback(
    (event: ComposerEvent) => {
      const { state: next, effect } = reduceComposerState(stateRef.current, event, variant);
      stateRef.current = next;
      setState(next);
      if (effect === 'focus_input') {
        inputRef.current?.focus();
      } else if (effect === 'dismiss_keyboard') {
        KeyboardController.dismiss();
      }
    },
    [variant],
  );

  useEffect(() => {
    if (state.mode === 'keyboard') {
      inputRef.current?.focus();
    }
  }, [state.mode]);

  // holdSlot handoff timeout: if the IME never reaches the show threshold
  // (floating keyboard, split screen, focus stolen), clear the slot instead
  // of leaving a blank panel-height gap under the composer.
  useEffect(() => {
    if (state.mode !== 'keyboard' || state.holdSlot === null) {
      return;
    }
    const timer = setTimeout(() => dispatch({ type: 'KEYBOARD_SHOW' }), 800);
    return () => clearTimeout(timer);
  }, [dispatch, state.holdSlot, state.mode]);

  useEffect(() => {
    let alive = true;
    loadKeyboardHeight().then((height) => {
      if (alive && height != null) {
        persistedRef.current = height;
        setPersistedHeight(height);
      }
    });
    return () => {
      alive = false;
    };
  }, []);

  const { height: imeHeight, progress: imeProgress } = useReanimatedKeyboardAnimation();

  const seenImeOpenRef = useRef(false);
  const persistAttemptRef = useRef<number | null>(null);
  const onImeProgress = useCallback(
    (progress: number, height: number) => {
      if (progress > 0.5) {
        seenImeOpenRef.current = true;
      }
      const current = stateRef.current;
      if (shouldDispatchKeyboardShow(current, progress)) {
        dispatch({ type: 'KEYBOARD_SHOW' });
      } else if (seenImeOpenRef.current && shouldDispatchKeyboardHide(current, progress)) {
        // Hysteresis: only treat progress~0 as a dismissal after the IME was
        // actually seen open, never during the opening animation's first frames.
        seenImeOpenRef.current = false;
        dispatch({ type: 'KEYBOARD_HIDE' });
      }
      if (
        progress >= COMPOSER_PARAMS.imeShowProgressThreshold &&
        height !== persistAttemptRef.current
      ) {
        persistAttemptRef.current = height;
        persistKeyboardHeight(height, progress, persistedRef.current).then((stored) => {
          if (stored != null) {
            persistedRef.current = stored;
            setPersistedHeight(stored);
          }
        });
      }
    },
    [dispatch],
  );

  useAnimatedReaction(
    () => ({ progress: imeProgress.value, height: Math.abs(imeHeight.value) }),
    (current, previous) => {
      if (
        !previous ||
        current.progress !== previous.progress ||
        (current.progress >= 0.99 && current.height !== previous.height)
      ) {
        runOnJS(onImeProgress)(current.progress, current.height);
      }
    },
    [onImeProgress],
  );

  const slotStyle = useAnimatedStyle(() => ({
    height: slotHeightFor(state, panelHeight, Math.abs(imeHeight.value)),
  }));

  // --- Voice recording -----------------------------------------------------
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const [voiceZone, setVoiceZone] = useState<VoiceGestureOutcome | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const recordingRef = useRef<{ startedAt: number; dy: number; absoluteX: number } | null>(null);
  const capTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pressActiveRef = useRef(false);
  const recordingGenRef = useRef(0);
  const recordingBusyRef = useRef(false);

  const finishRecording = useCallback(
    async (outcome: VoiceGestureOutcome, durationMs: number) => {
      if (capTimerRef.current) {
        clearTimeout(capTimerRef.current);
        capTimerRef.current = null;
      }
      recordingRef.current = null;
      setVoiceZone(null);
      recordingBusyRef.current = true;
      const gen = recordingGenRef.current;
      let uri: string | null = null;
      try {
        await recorder.stop();
        uri = recorder.uri;
      } catch {
        uri = null;
      } finally {
        recordingBusyRef.current = false;
        void setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(
          () => {},
        );
      }
      if (gen !== recordingGenRef.current) {
        return; // unmounted or superseded while stopping: never send
      }
      if (outcome === 'too_short') {
        setNotice('说话时间太短啦，按住久一点再松手。');
        return;
      }
      if (outcome === 'cancel' || !uri) {
        return;
      }
      const voice = { uri, durationMs: Math.min(durationMs, COMPOSER_PARAMS.voiceMaxDurationMs) };
      if (outcome === 'send_voice') {
        onSendVoice?.(voice);
      } else {
        onTranscribeVoice?.(voice);
      }
    },
    [onSendVoice, onTranscribeVoice, recorder],
  );

  const beginRecording = useCallback(async () => {
    if (disabled || recordingRef.current || recordingBusyRef.current) {
      return;
    }
    recordingBusyRef.current = true;
    const gen = ++recordingGenRef.current;
    const stillCurrent = () => gen === recordingGenRef.current && pressActiveRef.current;
    setNotice(null);
    try {
      const permission = await requestRecordingPermissionsAsync();
      const permissionNotice = micPermissionNotice(permission);
      if (permissionNotice) {
        if (stillCurrent()) {
          setNotice(permissionNotice);
        }
        recordingRef.current = null;
        setVoiceZone(null);
        return;
      }
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      if (!stillCurrent()) {
        // Released (or superseded) while permission/preparation was pending.
        return;
      }
      recorder.record();
    } catch {
      if (stillCurrent()) {
        setNotice('录音启动失败，请稍后再试。');
      }
      recordingRef.current = null;
      setVoiceZone(null);
      return;
    } finally {
      recordingBusyRef.current = false;
    }
    recordingRef.current = { startedAt: Date.now(), dy: 0, absoluteX: screenWidth / 2 };
    setVoiceZone(variant === 'agent' ? 'transcribe' : 'send_voice');
    capTimerRef.current = setTimeout(() => {
      const active = recordingRef.current;
      if (active && shouldAutoStopRecording(Date.now() - active.startedAt)) {
        const input: VoiceGestureInput = {
          variant,
          dy: active.dy,
          absoluteX: active.absoluteX,
          screenWidth,
          durationMs: COMPOSER_PARAMS.voiceMaxDurationMs,
        };
        setNotice('已达 60 秒上限，语音已自动收尾。');
        void finishRecording(classifyVoiceGesture(input), COMPOSER_PARAMS.voiceMaxDurationMs);
      }
    }, COMPOSER_PARAMS.voiceMaxDurationMs);
  }, [disabled, finishRecording, recorder, screenWidth, variant]);

  const voiceGesture = Gesture.Pan()
    .minDistance(0)
    .runOnJS(true)
    .onBegin(() => {
      pressActiveRef.current = true;
      void beginRecording();
    })
    .onUpdate((event) => {
      const active = recordingRef.current;
      if (!active) {
        return;
      }
      active.dy = event.translationY;
      active.absoluteX = event.absoluteX;
      setVoiceZone(
        classifyVoiceGesture({
          variant,
          dy: event.translationY,
          absoluteX: event.absoluteX,
          screenWidth,
          durationMs: Math.max(Date.now() - active.startedAt, COMPOSER_PARAMS.voiceMinDurationMs),
        }),
      );
    })
    .onFinalize((event, success) => {
      pressActiveRef.current = false;
      const active = recordingRef.current;
      if (!active) {
        setVoiceZone(null);
        return;
      }
      const durationMs = Date.now() - active.startedAt;
      const outcome = finalizeVoiceGesture(
        {
          variant,
          dy: event.translationY,
          absoluteX: event.absoluteX,
          screenWidth,
          durationMs,
        },
        success,
      );
      void finishRecording(outcome, durationMs);
    });

  // Unmount (or leaving the page mid-recording) must stop the microphone,
  // clear the cap timer and void any pending send callback.
  useEffect(
    () => () => {
      recordingGenRef.current += 1;
      pressActiveRef.current = false;
      if (capTimerRef.current) {
        clearTimeout(capTimerRef.current);
        capTimerRef.current = null;
      }
      if (recordingRef.current) {
        recordingRef.current = null;
        recorder.stop().catch(() => {});
        void setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(
          () => {},
        );
      }
    },
    [recorder],
  );

  const handleSend = () => {
    const text = value.trim();
    if (!text || disabled) {
      return;
    }
    onSendText(text);
    onChangeText('');
  };

  const isFull = variant === 'full';
  const showPanel = isFull && (state.mode === 'emoji' || state.mode === 'toolbar');

  return (
    <View style={[styles.root, { backgroundColor: tokens.overlayOpaqueBg }]}>
      {notice ? (
        <Text style={[styles.notice, { color: tokens.textSecondary }]}>{notice}</Text>
      ) : null}

      {voiceZone ? (
        <View
          pointerEvents="none"
          style={[styles.voiceOverlay, { backgroundColor: tokens.overlayOpaqueBg, borderColor: tokens.l1Border }]}
        >
          {isFull ? (
            <>
              <Text style={[styles.zoneLabel, { color: voiceZone === 'cancel' ? tokens.textAccent : tokens.textSecondary }]}>
                左上滑取消
              </Text>
              <Text style={[styles.zoneLabel, { color: voiceZone === 'send_voice' ? tokens.textAccent : tokens.textSecondary }]}>
                松手发送原声
              </Text>
              <Text style={[styles.zoneLabel, { color: voiceZone === 'transcribe' ? tokens.textAccent : tokens.textSecondary }]}>
                右上滑转文字
              </Text>
            </>
          ) : (
            <>
              <Text style={[styles.zoneLabel, { color: voiceZone === 'cancel' ? tokens.textAccent : tokens.textSecondary }]}>
                上滑取消
              </Text>
              <Text style={[styles.zoneLabel, { color: voiceZone === 'transcribe' ? tokens.textAccent : tokens.textSecondary }]}>
                松手转文字
              </Text>
            </>
          )}
        </View>
      ) : null}

      <View style={styles.row}>
        <Pressable
          accessibilityLabel={state.mode === 'voice' ? '切换到键盘输入' : '切换到语音输入'}
          disabled={disabled}
          onPress={() => dispatch({ type: 'PRESS_VOICE_TOGGLE' })}
          style={[styles.iconButton, { backgroundColor: tokens.tabBarActiveBg }]}
        >
          <Text style={[styles.iconGlyph, { color: tokens.textAccent }]}>
            {state.mode === 'voice' ? '⌨' : '🎤'}
          </Text>
        </Pressable>

        {state.mode === 'voice' ? (
          <GestureDetector gesture={voiceGesture}>
            <View
              accessibilityLabel="按住说话"
              style={[styles.holdButton, { backgroundColor: tokens.tabBarActiveBg, borderColor: tokens.l1Border }]}
            >
              <Text style={[styles.holdLabel, { color: tokens.textPrimary }]}>按住说话</Text>
            </View>
          </GestureDetector>
        ) : (
          <TextInput
            ref={(node) => {
              inputRef.current = node as { focus: () => void } | null;
            }}
            value={value}
            onChangeText={onChangeText}
            onFocus={() => dispatch({ type: 'PRESS_INPUT' })}
            placeholder={placeholder}
            placeholderTextColor={tokens.textSecondary}
            editable={!disabled}
            multiline
            style={[
              styles.input,
              {
                color: tokens.textPrimary,
                backgroundColor: tokens.surfaceL1Bg,
                borderColor: tokens.l1Border,
              },
            ]}
          />
        )}

        {isFull ? (
          <>
            <Pressable
              accessibilityLabel="表情面板"
              disabled={disabled}
              onPress={() => dispatch({ type: 'PRESS_EMOJI_TOGGLE' })}
              style={[styles.iconButton, { backgroundColor: tokens.tabBarActiveBg }]}
            >
              <Text style={[styles.iconGlyph, { color: tokens.textAccent }]}>😊</Text>
            </Pressable>
            <Pressable
              accessibilityLabel="工具面板"
              disabled={disabled}
              onPress={() => dispatch({ type: 'PRESS_TOOLBAR_TOGGLE' })}
              style={[styles.iconButton, { backgroundColor: tokens.tabBarActiveBg }]}
            >
              <Text style={[styles.iconGlyph, { color: tokens.textAccent }]}>＋</Text>
            </Pressable>
          </>
        ) : null}

        {value.trim() ? (
          <Pressable
            accessibilityLabel="发送"
            disabled={disabled}
            onPress={handleSend}
            style={[styles.sendButton, { backgroundColor: tokens.tabBarActiveBg }]}
          >
            <Text style={[styles.sendLabel, { color: tokens.textAccent }]}>发送</Text>
          </Pressable>
        ) : null}
      </View>

      <SlotView style={[slotStyle, { overflow: 'hidden' }]}>
        {showPanel && state.mode === 'emoji' ? (
          <View style={styles.emojiGrid}>
            {EMOJI_CHOICES.map((emoji) => (
              <Pressable
                key={emoji}
                accessibilityLabel={`插入表情 ${emoji}`}
                onPress={() => onChangeText(value + emoji)}
                style={styles.emojiCell}
              >
                <Text style={styles.emojiGlyph}>{emoji}</Text>
              </Pressable>
            ))}
          </View>
        ) : null}
        {showPanel && state.mode === 'toolbar' ? (
          <View style={styles.toolGrid}>
            {TOOL_ACTIONS.map(({ action, label, glyph }) => (
              <Pressable
                key={action}
                accessibilityLabel={label}
                onPress={() => {
                  onToolAction?.(action);
                  dispatch({ type: 'DISMISS_ALL' });
                }}
                style={[styles.toolCell, { backgroundColor: tokens.surfaceL1Bg, borderColor: tokens.l1Border }]}
              >
                <Text style={styles.toolGlyph}>{glyph}</Text>
                <Text style={[styles.toolLabel, { color: tokens.textPrimary }]}>{label}</Text>
              </Pressable>
            ))}
          </View>
        ) : null}
      </SlotView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    paddingHorizontal: 12,
    paddingTop: 8,
    paddingBottom: 8,
  },
  notice: {
    fontSize: 12,
    paddingBottom: 6,
    textAlign: 'center',
  },
  voiceOverlay: {
    position: 'absolute',
    left: 12,
    right: 12,
    bottom: '100%',
    marginBottom: 12,
    borderWidth: 1,
    borderRadius: 20,
    paddingVertical: 18,
    paddingHorizontal: 16,
    flexDirection: 'row',
    justifyContent: 'space-between',
    zIndex: 10,
  },
  zoneLabel: {
    fontSize: 13,
    fontWeight: '600',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
  },
  iconButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconGlyph: {
    fontSize: 17,
  },
  input: {
    flex: 1,
    minHeight: 40,
    maxHeight: 120,
    borderWidth: 1,
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 10,
    fontSize: 15,
  },
  holdButton: {
    flex: 1,
    height: 40,
    borderWidth: 1,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  holdLabel: {
    fontSize: 15,
    fontWeight: '600',
  },
  sendButton: {
    height: 40,
    borderRadius: 20,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendLabel: {
    fontSize: 14,
    fontWeight: '700',
  },
  emojiGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingTop: 12,
  },
  emojiCell: {
    width: '12.5%',
    aspectRatio: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emojiGlyph: {
    fontSize: 24,
  },
  toolGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    paddingTop: 16,
  },
  toolCell: {
    width: '47%',
    borderWidth: 1,
    borderRadius: 18,
    paddingVertical: 20,
    alignItems: 'center',
    gap: 8,
  },
  toolGlyph: {
    fontSize: 26,
  },
  toolLabel: {
    fontSize: 14,
    fontWeight: '600',
  },
});
