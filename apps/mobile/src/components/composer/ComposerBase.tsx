import { useCallback, useEffect, useRef, useState, type ComponentType, type ReactNode } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
} from 'expo-audio';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { KeyboardController, useReanimatedKeyboardAnimation } from 'react-native-keyboard-controller';
import Animated, {
  Easing,
  cancelAnimation,
  runOnJS,
  useAnimatedReaction,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { LinearGradient } from 'expo-linear-gradient';
import {
  Camera,
  CircleX,
  Folder,
  Image as ImageIcon,
  Keyboard as KeyboardIcon,
  MessagesSquare,
  Mic,
  Plus,
  Smile,
  Type,
  X,
  type LucideIcon,
} from 'lucide-react-native';
import {
  COMPOSER_PARAMS,
  VOICE_TOO_SHORT_NOTICE,
  classifyVoiceGesture,
  finalizeVoiceGesture,
  formatRecordingSeconds,
  insertAtSelection,
  micPermissionNotice,
  normalizeMeteringLevel,
  panelHeightFor,
  shouldAutoStopRecording,
  shouldDispatchKeyboardHide,
  shouldDispatchKeyboardShow,
  slotHeightFor,
  voicePreparationReleaseNotice,
  voiceZonePresentation,
  waveformBarHeights,
  type TextSelectionRange,
  type VoiceGestureInput,
  type VoiceGestureOutcome,
  type VoiceRecordingPhase,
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
  /**
   * Subtract `insets.bottom` from keyboard height when mounted inside
   * `<Screen safeAreaBottom>` (default true) so gesture-bar / 3-button nav
   * phones do not get a double gap above the keyboard.
   */
  respectSafeAreaBottom?: boolean;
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
  pointerEvents?: 'auto' | 'none' | 'box-none' | 'box-only';
}>;

const EMOJI_CHOICES = [
  // Smileys & reactions
  '😊', '😄', '😁', '😆', '😂', '🤣', '🥹', '😅',
  '😉', '😌', '😍', '🥰', '😘', '😗', '😙', '😚',
  '🤗', '🤩', '🥳', '😎', '🤔', '🤭', '🫣', '🤫',
  '😴', '🤤', '😪', '🥱', '😮', '😲', '😳', '🥺',
  '😢', '😭', '😤', '😠', '😔', '😞', '😕', '🙃',
  '😬', '🫠', '😵', '🤧', '🤒', '🤕', '😇', '🤠',
  // Love, gestures & companionship
  '❤️', '🧡', '💛', '💚', '💙', '💜', '🤍', '💗',
  '💖', '💕', '💞', '💓', '💘', '💝', '💌', '🫂',
  '👍', '👎', '👌', '✌️', '🤞', '🤟', '🫶', '🙏',
  '👏', '🤝', '💪', '👋', '✨', '🎉', '🎊', '🔥',
  // Daily life, food, weather & cute animals
  '🌙', '☀️', '⭐', '🌈', '☁️', '🌧️', '❄️', '🌸',
  '🌹', '🌻', '🍀', '☕', '🍵', '🧋', '🍰', '🎂',
  '🍜', '🍲', '🍓', '🍑', '🐱', '🐶', '🐻', '🐰',
];

const TOOL_ACTIONS: { action: ComposerToolAction; label: string; Icon: LucideIcon }[] = [
  { action: 'album', label: '相册', Icon: ImageIcon },
  { action: 'camera', label: '拍照', Icon: Camera },
  { action: 'file', label: '文件', Icon: Folder },
  { action: 'mediation', label: '双边沟通', Icon: MessagesSquare },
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
  respectSafeAreaBottom = true,
  placeholder = '说点什么…',
  disabled = false,
}: ComposerBaseProps) {
  const tokens = useThemeTokens();
  const insets = useSafeAreaInsets();
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();
  const bottomInset = respectSafeAreaBottom ? insets.bottom : 0;
  const [state, setState] = useState(INITIAL_COMPOSER_STATE);
  const stateRef = useRef(state);
  stateRef.current = state;
  const inputRef = useRef<{ focus: () => void } | null>(null);
  // Cursor tracking for emoji insertion at the cursor (#66). The controlled
  // selection is only applied right after an emoji insert (and only while
  // the value still matches), mirroring the old controller, so normal
  // typing/selection on Android is never fought by a controlled prop.
  const selectionRef = useRef<TextSelectionRange>({ start: value.length, end: value.length });
  const [emojiSelection, setEmojiSelection] = useState<{
    value: string;
    range: TextSelectionRange;
  } | null>(null);
  const valueRef = useRef(value);
  valueRef.current = value;
  const lastInternalValueRef = useRef(value);
  useEffect(() => {
    if (value === '') {
      selectionRef.current = { start: 0, end: 0 };
    } else if (value !== lastInternalValueRef.current) {
      // External change (prefill/draft restore): cursor to the end.
      selectionRef.current = { start: value.length, end: value.length };
    } else if (selectionRef.current.start > value.length || selectionRef.current.end > value.length) {
      selectionRef.current = {
        start: Math.min(selectionRef.current.start, value.length),
        end: Math.min(selectionRef.current.end, value.length),
      };
    }
    lastInternalValueRef.current = value;
  }, [value]);
  const [persistedHeight, setPersistedHeight] = useState<number | null>(null);
  const persistedRef = useRef<number | null>(null);
  const panelHeight = panelHeightFor(persistedHeight, screenHeight);

  const dispatch = useCallback(
    (event: ComposerEvent) => {
      const { state: next, effect } = reduceComposerState(stateRef.current, event, variant);
      stateRef.current = next;
      setState(next);
      if (next.mode !== 'keyboard') {
        seenImeOpenRef.current = false;
      }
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
      const effectiveHeight = Math.max(0, height - bottomInset);
      if (
        progress >= COMPOSER_PARAMS.imeShowProgressThreshold &&
        effectiveHeight !== persistAttemptRef.current
      ) {
        persistAttemptRef.current = effectiveHeight;
        persistKeyboardHeight(effectiveHeight, progress, persistedRef.current).then((stored) => {
          if (stored != null) {
            persistedRef.current = stored;
            setPersistedHeight(stored);
          }
        });
      }
    },
    [bottomInset, dispatch],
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

  // Panel open/close animation (#66): 250ms slot expand/collapse + 180ms
  // content fade, matching the old composer. Instant swaps (keyboard↔panel
  // holdSlot handoff, emoji↔toolbar) stay unanimated so heights never jump;
  // the slot otherwise tracks the live IME height exactly as before.
  const panelAnimHeight = useSharedValue(0);
  const panelAnimActive = useSharedValue(0);
  const contentOpacity = useSharedValue(1);
  const contentTranslateY = useSharedValue(0);
  // Panel content stays mounted through the collapse animation, then unmounts.
  const [renderedPanel, setRenderedPanel] = useState<'emoji' | 'toolbar' | null>(null);
  const prevModeRef = useRef(state.mode);
  useEffect(() => {
    const prev = prevModeRef.current;
    prevModeRef.current = state.mode;
    if (prev === state.mode) {
      return;
    }
    const easing = Easing.out(Easing.cubic);
    const panelMode = state.mode === 'emoji' || state.mode === 'toolbar' ? state.mode : null;
    if (panelMode) {
      setRenderedPanel(panelMode);
      contentOpacity.value = 0.35;
      contentTranslateY.value = 8;
      contentOpacity.value = withTiming(1, {
        duration: COMPOSER_PARAMS.panelContentFadeMs,
        easing,
      });
      contentTranslateY.value = withTiming(0, {
        duration: COMPOSER_PARAMS.panelContentFadeMs,
        easing,
      });
      if (state.instantSwap) {
        cancelAnimation(panelAnimHeight);
        panelAnimActive.value = 0;
      } else {
        panelAnimActive.value = 1;
        panelAnimHeight.value = Math.max(0, Math.abs(imeHeight.value) - bottomInset);
        panelAnimHeight.value = withTiming(
          panelHeight,
          { duration: COMPOSER_PARAMS.panelExpandMs, easing },
          (finished) => {
            if (finished) {
              panelAnimActive.value = 0;
            }
          },
        );
      }
      return;
    }
    if ((prev === 'emoji' || prev === 'toolbar') && (state.mode === 'none' || state.mode === 'voice')) {
      panelAnimActive.value = 1;
      panelAnimHeight.value = Math.max(
        panelHeight,
        Math.max(0, Math.abs(imeHeight.value) - bottomInset),
      );
      panelAnimHeight.value = withTiming(
        Math.max(0, Math.abs(imeHeight.value) - bottomInset),
        { duration: COMPOSER_PARAMS.panelExpandMs, easing },
        (finished) => {
          if (finished) {
            panelAnimActive.value = 0;
          }
        },
      );
      const timer = setTimeout(() => setRenderedPanel(null), COMPOSER_PARAMS.panelExpandMs);
      return () => clearTimeout(timer);
    }
    cancelAnimation(panelAnimHeight);
    panelAnimActive.value = 0;
    setRenderedPanel(null);
  }, [
    bottomInset,
    contentOpacity,
    contentTranslateY,
    imeHeight,
    panelAnimActive,
    panelAnimHeight,
    panelHeight,
    state.instantSwap,
    state.mode,
  ]);

  const slotStyle = useAnimatedStyle(() => ({
    height:
      panelAnimActive.value === 1
        ? panelAnimHeight.value
        : slotHeightFor(state, panelHeight, Math.abs(imeHeight.value), bottomInset),
  }));

  const panelContentStyle = useAnimatedStyle(() => ({
    opacity: contentOpacity.value,
    transform: [{ translateY: contentTranslateY.value }],
  }));

  // --- Voice recording -----------------------------------------------------
  // Metering on (#66) so the overlay waveform follows the real input level.
  const recorder = useAudioRecorder({ ...RecordingPresets.HIGH_QUALITY, isMeteringEnabled: true });
  const [voiceZone, setVoiceZone] = useState<VoiceGestureOutcome | null>(null);
  const [voicePhase, setVoicePhase] = useState<VoiceRecordingPhase>('idle');
  const voicePhaseRef = useRef<VoiceRecordingPhase>('idle');
  const setPhase = useCallback((phase: VoiceRecordingPhase) => {
    voicePhaseRef.current = phase;
    setVoicePhase(phase);
  }, []);
  const [metering, setMetering] = useState<number | undefined>(undefined);
  const [recordingElapsedMs, setRecordingElapsedMs] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const recordingRef = useRef<{ startedAt: number; dy: number; absoluteX: number } | null>(null);
  const capTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pressActiveRef = useRef(false);
  const pressPositionRef = useRef({ dy: 0, absoluteX: 0 });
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
      setPhase('idle');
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
        setNotice(VOICE_TOO_SHORT_NOTICE);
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
    [onSendVoice, onTranscribeVoice, recorder, setPhase],
  );

  const beginRecording = useCallback(async () => {
    if (disabled || recordingRef.current || recordingBusyRef.current) {
      return;
    }
    recordingBusyRef.current = true;
    const gen = ++recordingGenRef.current;
    const stillCurrent = () => gen === recordingGenRef.current && pressActiveRef.current;
    setNotice(null);
    // Armed/preparing state (#66): overlay + hold bar show 准备录音… until
    // the recorder actually starts; releasing now gives too-short feedback.
    setPhase('preparing');
    setVoiceZone(variant === 'agent' ? 'transcribe' : 'send_voice');
    setMetering(undefined);
    setRecordingElapsedMs(0);
    try {
      const permission = await requestRecordingPermissionsAsync();
      const permissionNotice = micPermissionNotice(permission);
      if (permissionNotice) {
        if (stillCurrent()) {
          setNotice(permissionNotice);
        }
        recordingRef.current = null;
        setVoiceZone(null);
        setPhase('idle');
        return;
      }
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      if (!stillCurrent()) {
        // Released (or superseded) while permission/preparation was pending;
        // onFinalize already surfaced the too-short feedback (#66).
        return;
      }
      recorder.record();
    } catch {
      if (stillCurrent()) {
        setNotice('录音启动失败，请稍后再试。');
      }
      recordingRef.current = null;
      setVoiceZone(null);
      setPhase('idle');
      return;
    } finally {
      recordingBusyRef.current = false;
    }
    recordingRef.current = {
      startedAt: Date.now(),
      dy: pressPositionRef.current.dy,
      absoluteX: pressPositionRef.current.absoluteX || screenWidth / 2,
    };
    setPhase('recording');
    setVoiceZone(
      classifyVoiceGesture({
        variant,
        dy: recordingRef.current.dy,
        absoluteX: recordingRef.current.absoluteX,
        screenWidth,
        durationMs: COMPOSER_PARAMS.voiceMinDurationMs,
      }),
    );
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
  }, [disabled, finishRecording, recorder, screenWidth, setPhase, variant]);

  const voiceGesture = Gesture.Pan()
    .minDistance(0)
    .runOnJS(true)
    .onBegin((event) => {
      pressActiveRef.current = true;
      pressPositionRef.current = { dy: 0, absoluteX: event.absoluteX };
      void beginRecording();
    })
    .onUpdate((event) => {
      pressPositionRef.current = { dy: event.translationY, absoluteX: event.absoluteX };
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
        // Released while still preparing (permission/startup pending):
        // surface too-short feedback instead of silently aborting (#66).
        // If preparation already resolved to denied/failed, phase is idle
        // and that notice stands.
        if (voicePhaseRef.current === 'preparing') {
          const releaseNotice = voicePreparationReleaseNotice(success);
          if (releaseNotice) {
            setNotice(releaseNotice);
          }
          setPhase('idle');
        }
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

  // While recording, poll metering + elapsed for the overlay waveform/timer
  // (#66). Interval only runs in the recording phase, never at rest.
  useEffect(() => {
    if (voicePhase !== 'recording') {
      return;
    }
    const tick = () => {
      const active = recordingRef.current;
      if (active) {
        setRecordingElapsedMs(Date.now() - active.startedAt);
      }
      try {
        const status = recorder.getStatus();
        if (typeof status?.metering === 'number') {
          setMetering(status.metering);
        }
        if (typeof status?.durationMillis === 'number' && status.durationMillis > 0) {
          setRecordingElapsedMs(status.durationMillis);
        }
      } catch {
        // Metering unavailable on this platform: waveform rests at floor.
      }
    };
    tick();
    const timer = setInterval(tick, 100);
    return () => clearInterval(timer);
  }, [recorder, voicePhase]);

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

  const handleChangeText = (next: string) => {
    if (emojiSelection !== null) {
      setEmojiSelection(null);
    }
    lastInternalValueRef.current = next;
    onChangeText(next);
  };

  // Emoji inserts at the cursor / over the selection, not at the tail (#66).
  const handleInsertEmoji = (emoji: string) => {
    const result = insertAtSelection(valueRef.current, emoji, selectionRef.current);
    selectionRef.current = result.selection;
    setEmojiSelection({ value: result.text, range: result.selection });
    lastInternalValueRef.current = result.text;
    onChangeText(result.text);
  };

  const isFull = variant === 'full';
  const showPanel = isFull && (state.mode === 'emoji' || state.mode === 'toolbar');
  const panelToRender = isFull ? renderedPanel : null;
  const voice = voiceZonePresentation(voiceZone, variant, voicePhase);
  const voiceActive = voicePhase !== 'idle';
  const HoldIcon =
    voicePhase === 'recording' && voiceZone === 'cancel'
      ? CircleX
      : voicePhase === 'recording' && voiceZone === 'transcribe'
        ? Type
        : Mic;

  return (
    <View style={[styles.root, { backgroundColor: tokens.overlayOpaqueBg }]}>
      {notice ? (
        <Text style={[styles.notice, { color: tokens.textSecondary }]}>{notice}</Text>
      ) : null}

      {voiceActive ? (
        <View pointerEvents="none" accessibilityLabel="正在录音" style={styles.voiceOverlay}>
          <LinearGradient
            colors={voice.gradientColors}
            locations={[0, 0.54, 1]}
            start={{ x: 0.5, y: 0 }}
            end={{ x: 0.5, y: 1 }}
            style={StyleSheet.absoluteFill}
          />
          <View
            style={[
              styles.recordingBubble,
              {
                backgroundColor:
                  voiceZone === 'cancel' || voiceZone === 'transcribe'
                    ? voice.accentColor
                    : tokens.surfaceL1Bg,
                borderColor:
                  voiceZone === 'cancel' || voiceZone === 'transcribe'
                    ? voice.accentColor
                    : tokens.l1Border,
              },
            ]}
          >
            <View style={styles.waveform}>
              {waveformBarHeights(normalizeMeteringLevel(metering)).map((height, index) => (
                <View
                  key={index}
                  style={[
                    styles.waveBar,
                    {
                      height,
                      backgroundColor:
                        voiceZone === 'cancel' || voiceZone === 'transcribe'
                          ? voice.onAccentColor
                          : tokens.textAccent,
                    },
                  ]}
                />
              ))}
            </View>
            <Text
              style={[
                styles.recordingDuration,
                {
                  color:
                    voiceZone === 'cancel' || voiceZone === 'transcribe'
                      ? voice.onAccentColor
                      : tokens.textPrimary,
                },
              ]}
            >
              {formatRecordingSeconds(recordingElapsedMs)}
            </Text>
          </View>
          <Text style={[styles.recordingHint, { color: tokens.textPrimary }]}>
            {voice.overlayHint}
          </Text>
          <View style={styles.recordingTargets}>
            <View
              accessibilityLabel={isFull ? '左半屏取消区' : '上滑取消区'}
              style={[
                styles.recordingTarget,
                {
                  backgroundColor:
                    voiceZone === 'cancel' ? voice.accentColor : tokens.surfaceL1Bg,
                  borderColor: voiceZone === 'cancel' ? voice.accentColor : tokens.l1Border,
                },
              ]}
            >
              <X
                size={18}
                color={voiceZone === 'cancel' ? voice.onAccentColor : tokens.textPrimary}
              />
              <Text
                style={[
                  styles.targetText,
                  { color: voiceZone === 'cancel' ? voice.onAccentColor : tokens.textPrimary },
                ]}
              >
                {isFull ? '左半屏上滑取消' : '上滑取消录音'}
              </Text>
            </View>
            {isFull ? (
              <View
                accessibilityLabel="右半屏转文字区"
                style={[
                  styles.recordingTarget,
                  {
                    backgroundColor:
                      voiceZone === 'transcribe' ? voice.accentColor : tokens.surfaceL1Bg,
                    borderColor:
                      voiceZone === 'transcribe' ? voice.accentColor : tokens.l1Border,
                  },
                ]}
              >
                <Type
                  size={18}
                  color={voiceZone === 'transcribe' ? voice.onAccentColor : tokens.textPrimary}
                />
                <Text
                  style={[
                    styles.targetText,
                    {
                      color:
                        voiceZone === 'transcribe' ? voice.onAccentColor : tokens.textPrimary,
                    },
                  ]}
                >
                  右半屏上滑转文字
                </Text>
              </View>
            ) : null}
          </View>
        </View>
      ) : null}

      <View style={styles.row}>
        <Pressable
          accessibilityLabel={state.mode === 'voice' ? '切换到键盘输入' : '切换到语音输入'}
          disabled={disabled}
          onPress={() => dispatch({ type: 'PRESS_VOICE_TOGGLE' })}
          style={[styles.iconButton, { backgroundColor: tokens.tabBarActiveBg }]}
        >
          {state.mode === 'voice' ? (
            <KeyboardIcon size={20} color={tokens.textAccent} strokeWidth={1.8} />
          ) : (
            <Mic size={20} color={tokens.textAccent} strokeWidth={1.8} />
          )}
        </Pressable>

        {state.mode === 'voice' ? (
          <GestureDetector gesture={voiceGesture}>
            <View
              accessibilityLabel="按住说话"
              accessibilityRole="button"
              style={[
                styles.holdButton,
                voiceActive
                  ? { backgroundColor: voice.accentColor, borderColor: voice.accentColor }
                  : { backgroundColor: tokens.tabBarActiveBg, borderColor: tokens.l1Border },
              ]}
            >
              <HoldIcon
                size={18}
                color={voiceActive ? voice.onAccentColor : tokens.textAccent}
                strokeWidth={1.8}
              />
              <Text
                style={[
                  styles.holdLabel,
                  { color: voiceActive ? voice.onAccentColor : tokens.textPrimary },
                ]}
              >
                {voice.holdLabel}
              </Text>
            </View>
          </GestureDetector>
        ) : (
          <TextInput
            ref={(node) => {
              inputRef.current = node as { focus: () => void } | null;
            }}
            value={value}
            selection={
              emojiSelection && emojiSelection.value === value ? emojiSelection.range : undefined
            }
            onChangeText={handleChangeText}
            onSelectionChange={(event) => {
              selectionRef.current = event.nativeEvent.selection;
            }}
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
              {state.mode === 'emoji' ? (
                <KeyboardIcon size={20} color={tokens.textAccent} strokeWidth={1.8} />
              ) : (
                <Smile size={20} color={tokens.textAccent} strokeWidth={1.8} />
              )}
            </Pressable>
            <Pressable
              accessibilityLabel="工具面板"
              disabled={disabled}
              onPress={() => dispatch({ type: 'PRESS_TOOLBAR_TOGGLE' })}
              style={[styles.iconButton, { backgroundColor: tokens.tabBarActiveBg }]}
            >
              <Plus size={20} color={tokens.textAccent} strokeWidth={1.8} />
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
        {panelToRender ? (
          <SlotView
            style={[panelContentStyle, { height: panelHeight }]}
            pointerEvents={showPanel ? 'auto' : 'none'}
          >
            {panelToRender === 'emoji' ? (
              <ScrollView
                style={styles.panelScroll}
                nestedScrollEnabled
                showsVerticalScrollIndicator={false}
                contentContainerStyle={styles.emojiGrid}
              >
                {EMOJI_CHOICES.map((emoji) => (
                  <Pressable
                    key={emoji}
                    accessibilityLabel={`插入表情 ${emoji}`}
                    onPress={() => handleInsertEmoji(emoji)}
                    style={styles.emojiCell}
                  >
                    <Text style={styles.emojiGlyph}>{emoji}</Text>
                  </Pressable>
                ))}
              </ScrollView>
            ) : (
              <View style={styles.toolGrid}>
                {TOOL_ACTIONS.map(({ action, label, Icon }) => (
                  <Pressable
                    key={action}
                    accessibilityLabel={label}
                    onPress={() => {
                      onToolAction?.(action);
                      dispatch({ type: 'DISMISS_ALL' });
                    }}
                    style={[
                      styles.toolCell,
                      { backgroundColor: tokens.surfaceL1Bg, borderColor: tokens.l1Border },
                    ]}
                  >
                    <Icon size={26} color={tokens.textAccent} strokeWidth={1.8} />
                    <Text style={[styles.toolLabel, { color: tokens.textPrimary }]}>{label}</Text>
                  </Pressable>
                ))}
              </View>
            )}
          </SlotView>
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
  // Full-bleed bottom-glow overlay above the composer row (#66), mirroring
  // the old recording area: gradient, waveform bubble, hint, zone targets.
  voiceOverlay: {
    position: 'absolute',
    left: -12,
    right: -12,
    bottom: '100%',
    minHeight: 228,
    paddingHorizontal: 20,
    paddingTop: 20,
    paddingBottom: 16,
    justifyContent: 'flex-end',
    gap: 12,
    overflow: 'hidden',
    zIndex: 10,
  },
  recordingBubble: {
    alignSelf: 'center',
    minWidth: 250,
    minHeight: 74,
    borderRadius: 24,
    paddingHorizontal: 20,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
  },
  waveform: {
    flex: 1,
    height: 40,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  waveBar: {
    width: 4,
    borderRadius: 2,
  },
  recordingDuration: {
    minWidth: 42,
    fontSize: 16,
    fontWeight: '700',
    textAlign: 'right',
  },
  recordingHint: {
    fontSize: 12,
    fontWeight: '700',
    textAlign: 'center',
  },
  recordingTargets: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 12,
  },
  recordingTarget: {
    flex: 1,
    minHeight: 48,
    borderRadius: 16,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  targetText: {
    fontSize: 10,
    fontWeight: '700',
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
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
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
  panelScroll: {
    flex: 1,
  },
  emojiGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingTop: 10,
    paddingBottom: 16,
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
  toolLabel: {
    fontSize: 14,
    fontWeight: '600',
  },
});
