/**
 * PROTOTYPE (#7 PROTO-01) — throwaway route, never merge into main.
 *
 * Questions under validation (Android device/emulator, spec.md §2.5):
 *  1. Panel -> keyboard: does holdSlot + imeProgress >= 0.99 dispatching
 *     KEYBOARD_SHOW eliminate the collapse-then-rise flicker?
 *  2. Does SecureStore-persisted real keyboard height make emoji/toolbar
 *     panels pixel-equal to the soft keyboard?
 *  3. Do 3-zone (full) / 2-zone (agent) hold-to-talk gestures track the
 *     finger under native gesture conflicts?
 * Boundary: no backend, no business persistence (only the prototype
 * keyboard-height key in SecureStore), recording is simulated — only the
 * gesture state machine is real. Providers are mounted inside this route
 * only, so root layout (FE-01/FE-02 territory) is untouched.
 */
import { useCallback, useEffect, useRef, useState, type ElementRef } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import { GestureDetector, GestureHandlerRootView, usePanGesture } from 'react-native-gesture-handler';
import { KeyboardController, KeyboardProvider, useReanimatedKeyboardAnimation } from 'react-native-keyboard-controller';
import Animated, { useAnimatedReaction, useAnimatedStyle } from 'react-native-reanimated';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { runOnJS } from 'react-native-worklets';
import * as SecureStore from 'expo-secure-store';

import {
  INITIAL_COMPOSER_STATE,
  reduceComposerState,
  type ComposerEvent,
  type ComposerState,
  type ComposerVariant,
} from '../../src/state/composer';
import {
  KEYBOARD_HEIGHT_STORAGE_KEY,
  PROTOTYPE_PARAMS,
  classifyVoiceGesture,
  finalizeVoiceGesture,
  panelHeightFor,
  parsePersistedKeyboardHeight,
  shouldDispatchKeyboardShow,
  shouldPersistKeyboardHeight,
  slotHeightFor,
  type VoiceGestureOutcome,
} from '../../src/prototype/composerKeyboard';
import { THEME_TOKENS } from '../../src/theme/tokens';

const T = THEME_TOKENS.dark;
const EMOJIS = ['😊', '🥰', '😂', '🥺', '😴', '🌙', '☕', '🍰', '🐻', '💛', '✨', '🌧️'];
const TOOLBAR_ITEMS = ['相册', '拍照', '文件', '双边沟通'];

interface VoiceState {
  active: boolean;
  dx: number;
  dy: number;
  absoluteX: number;
  lastOutcome: VoiceGestureOutcome | null;
}

export default function ComposerKeyboardPrototypeRoute() {
  return (
    <GestureHandlerRootView style={styles.root}>
      <SafeAreaProvider>
        <KeyboardProvider>
          <PrototypeScreen />
        </KeyboardProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

function PrototypeScreen() {
  const insets = useSafeAreaInsets();
  const { width: screenWidth } = useWindowDimensions();
  const { height: imeHeightShared, progress: imeProgressShared } = useReanimatedKeyboardAnimation();

  const [variant, setVariant] = useState<ComposerVariant>('full');
  const [composer, setComposer] = useState<ComposerState>(INITIAL_COMPOSER_STATE);
  const [persistedHeight, setPersistedHeight] = useState<number | null>(null);
  const [ime, setIme] = useState({ height: 0, progress: 0 });
  const [text, setText] = useState('');
  const [log, setLog] = useState<string[]>([]);
  const [voice, setVoice] = useState<VoiceState>({
    active: false,
    dx: 0,
    dy: 0,
    absoluteX: 0,
    lastOutcome: null,
  });

  const inputRef = useRef<ElementRef<typeof TextInput>>(null);
  const composerRef = useRef(composer);
  const variantRef = useRef(variant);
  const persistedRef = useRef<number | null>(null);
  const voiceStartRef = useRef(0);
  const voicePosRef = useRef({ dx: 0, dy: 0, absoluteX: 0 });

  const pushLog = useCallback((line: string) => {
    const time = new Date().toLocaleTimeString('zh-CN', { hour12: false });
    setLog((prev) => [`${time} ${line}`, ...prev].slice(0, 8));
  }, []);

  const dispatch = useCallback(
    (event: ComposerEvent) => {
      const transition = reduceComposerState(composerRef.current, event, variantRef.current);
      composerRef.current = transition.state;
      setComposer(transition.state);
      pushLog(
        `${event.type} -> mode=${transition.state.mode} holdSlot=${transition.state.holdSlot ?? 'null'} ` +
          `instantSwap=${transition.state.instantSwap} effect=${transition.effect}`,
      );
      if (transition.effect === 'focus_input') {
        inputRef.current?.focus();
      } else if (transition.effect === 'dismiss_keyboard') {
        void KeyboardController.dismiss();
      }
    },
    [pushLog],
  );

  // Load persisted real keyboard height (prototype key only).
  useEffect(() => {
    let cancelled = false;
    SecureStore.getItemAsync(KEYBOARD_HEIGHT_STORAGE_KEY)
      .then((raw) => {
        if (cancelled) return;
        const parsed = parsePersistedKeyboardHeight(raw);
        persistedRef.current = parsed;
        setPersistedHeight(parsed);
        pushLog(`SecureStore load: raw=${raw ?? 'null'} parsed=${parsed ?? 'null'}`);
      })
      .catch((error: unknown) => pushLog(`SecureStore load failed: ${String(error)}`));
    return () => {
      cancelled = true;
    };
  }, [pushLog]);

  const onImeSettled = useCallback(
    (imeHeight: number, imeProgress: number) => {
      if (shouldDispatchKeyboardShow(composerRef.current, imeProgress)) {
        dispatch({ type: 'KEYBOARD_SHOW' });
      }
      if (shouldPersistKeyboardHeight(imeHeight, imeProgress, persistedRef.current)) {
        const rounded = Math.round(imeHeight);
        persistedRef.current = rounded;
        setPersistedHeight(rounded);
        SecureStore.setItemAsync(KEYBOARD_HEIGHT_STORAGE_KEY, String(rounded))
          .then(() => pushLog(`SecureStore persist keyboardHeight=${rounded}`))
          .catch((error: unknown) => pushLog(`SecureStore persist failed: ${String(error)}`));
      }
    },
    [dispatch, pushLog],
  );

  const onImeReadout = useCallback(
    (imeHeight: number, imeProgress: number) => {
      setIme({ height: imeHeight, progress: imeProgress });
      if (
        imeProgress <= 0.01 &&
        composerRef.current.mode === 'keyboard' &&
        composerRef.current.holdSlot === null
      ) {
        dispatch({ type: 'KEYBOARD_HIDE' });
      }
    },
    [dispatch],
  );

  // UI-thread ime tracking: readout (rounded, change-only) + settled gate.
  useAnimatedReaction(
    () => ({
      h: Math.round(Math.abs(imeHeightShared.value)),
      p100: Math.round(imeProgressShared.value * 100),
    }),
    (current, previous) => {
      if (previous && current.h === previous.h && current.p100 === previous.p100) return;
      runOnJS(onImeReadout)(current.h, current.p100 / 100);
      if (current.p100 >= PROTOTYPE_PARAMS.imeShowProgressThreshold * 100) {
        runOnJS(onImeSettled)(current.h, current.p100 / 100);
      }
    },
    [onImeReadout, onImeSettled],
  );

  const panelHeight = panelHeightFor(persistedHeight);
  const slotHeight = slotHeightFor(composer, persistedHeight, ime.height);

  // Animated slot: same math as slotHeightFor, driven on the UI thread.
  const mode = composer.mode;
  const holdSlot = composer.holdSlot;
  const slotStyle = useAnimatedStyle(() => {
    const imeH = Math.abs(imeHeightShared.value);
    let h = 0;
    if (mode === 'emoji' || mode === 'toolbar') {
      h = panelHeight;
    } else if (mode === 'keyboard' && holdSlot !== null) {
      h = Math.max(0, panelHeight - imeH);
    }
    return { height: h };
  }, [mode, holdSlot, panelHeight]);

  const switchVariant = (next: ComposerVariant) => {
    dispatch({ type: 'DISMISS_ALL' });
    variantRef.current = next;
    setVariant(next);
    pushLog(`variant -> ${next} (${next === 'full' ? '3 区' : '2 区'})`);
  };

  const clearPersisted = () => {
    persistedRef.current = null;
    setPersistedHeight(null);
    SecureStore.deleteItemAsync(KEYBOARD_HEIGHT_STORAGE_KEY)
      .then(() => pushLog('SecureStore cleared (fallback panel height applies)'))
      .catch((error: unknown) => pushLog(`SecureStore clear failed: ${String(error)}`));
  };

  // Simulation only (Web / no IME): feeds the same settled gate, not device evidence.
  const simulateIme = (progress: number) => {
    const height = Math.round(panelHeight * progress);
    onImeReadout(height, progress);
    onImeSettled(height, progress);
    pushLog(`SIMULATE imeProgress=${progress} imeHeight=${height} (not device evidence)`);
  };

  const voiceGesture = usePanGesture({
    runOnJS: true,
    minDistance: 0,
    onBegin: (event) => {
      voiceStartRef.current = Date.now();
      voicePosRef.current = { dx: 0, dy: 0, absoluteX: event.absoluteX };
      setVoice({ active: true, dx: 0, dy: 0, absoluteX: event.absoluteX, lastOutcome: null });
      pushLog(`voice begin absoluteX=${Math.round(event.absoluteX)}`);
    },
    onUpdate: (event) => {
      voicePosRef.current = {
        dx: event.translationX,
        dy: event.translationY,
        absoluteX: event.absoluteX,
      };
      setVoice((prev) => ({
        ...prev,
        active: true,
        dx: event.translationX,
        dy: event.translationY,
        absoluteX: event.absoluteX,
      }));
    },
    onFinalize: (event) => {
      const success = !event.canceled;
      const durationMs = Date.now() - voiceStartRef.current;
      const pos = voicePosRef.current;
      const outcome = finalizeVoiceGesture(
        {
          variant: variantRef.current,
          ...pos,
          screenWidth,
          durationMs,
        },
        success,
      );
      voiceStartRef.current = 0;
      voicePosRef.current = { dx: 0, dy: 0, absoluteX: 0 };
      setVoice((prev) => ({ ...prev, active: false, lastOutcome: outcome }));
      pushLog(
        `voice end outcome=${outcome} success=${String(success)} durationMs=${durationMs} ` +
          `dx=${Math.round(pos.dx)} dy=${Math.round(pos.dy)} ` +
          `absoluteX=${Math.round(pos.absoluteX)}`,
      );
    },
  });

  const liveZone: VoiceGestureOutcome | null = voice.active
    ? classifyVoiceGesture({
        variant,
        dx: voice.dx,
        dy: voice.dy,
        absoluteX: voice.absoluteX,
        screenWidth,
        durationMs: PROTOTYPE_PARAMS.voiceMinDurationMs,
      })
    : null;

  const bottomInset = composer.mode === 'none' || composer.mode === 'voice' ? insets.bottom : 0;

  return (
    <View style={[styles.root, { paddingTop: insets.top, paddingBottom: bottomInset }]}>
      <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent}>
        <Text style={styles.banner}>PROTOTYPE #7 · 抛弃式验证路由 · 不合入 main</Text>
        <Text style={styles.question}>
          验证：① holdSlot + imeProgress≥0.99 是否消除面板→键盘闪断；② SecureStore
          真实键盘高度是否让面板像素级等高；③ 3 区/2 区按住说话手势是否跟手。录音为模拟，不接后端。
        </Text>

        <View style={styles.row}>
          <Pressable
            style={[styles.chip, variant === 'full' && styles.chipActive]}
            onPress={() => switchVariant('full')}
          >
            <Text style={styles.chipText}>完整版 3 区</Text>
          </Pressable>
          <Pressable
            style={[styles.chip, variant === 'agent' && styles.chipActive]}
            onPress={() => switchVariant('agent')}
          >
            <Text style={styles.chipText}>简化版 2 区</Text>
          </Pressable>
          <Pressable style={styles.chip} onPress={clearPersisted}>
            <Text style={styles.chipText}>清持久化高度</Text>
          </Pressable>
        </View>

        <View style={styles.readout}>
          <Text style={styles.readoutText}>
            mode={composer.mode} holdSlot={composer.holdSlot ?? 'null'} instantSwap=
            {String(composer.instantSwap)}
          </Text>
          <Text style={styles.readoutText}>
            imeHeight={ime.height} imeProgress={ime.progress.toFixed(2)} persisted=
            {persistedHeight ?? 'null'} panelHeight={panelHeight} slotHeight={slotHeight}
          </Text>
          <Text style={styles.readoutText}>
            params: threshold={PROTOTYPE_PARAMS.imeShowProgressThreshold} fallback=
            {PROTOTYPE_PARAMS.fallbackPanelHeight} slideUp=
            {PROTOTYPE_PARAMS.voiceSlideUpThreshold}dp minVoice=
            {PROTOTYPE_PARAMS.voiceMinDurationMs}ms
          </Text>
          <Text style={styles.readoutText}>
            voice: active={String(voice.active)} zone={liveZone ?? '-'} last=
            {voice.lastOutcome ?? '-'} dx={Math.round(voice.dx)} dy={Math.round(voice.dy)}{' '}
            absoluteX={Math.round(voice.absoluteX)}/{Math.round(screenWidth)}
          </Text>
        </View>

        <View style={styles.row}>
          {[0, 0.5, 0.99, 1].map((p) => (
            <Pressable key={p} style={styles.chip} onPress={() => simulateIme(p)}>
              <Text style={styles.chipText}>模拟 {p}</Text>
            </Pressable>
          ))}
        </View>

        {log.map((line, index) => (
          <Text key={`${index}-${line}`} style={styles.logLine}>
            {line}
          </Text>
        ))}
      </ScrollView>

      {voice.active && (
        <View style={styles.voiceOverlay} pointerEvents="none">
          <Text style={styles.voiceOverlayTitle}>
            {variant === 'full' ? '3 区：松手发原声 · 左上滑取消 · 右上滑转文字' : '2 区：松手转文字 · 上滑取消'}
          </Text>
          <View style={styles.row}>
            <View style={[styles.zone, liveZone === 'cancel' && styles.zoneActive]}>
              <Text style={styles.zoneText}>取消</Text>
            </View>
            <View
              style={[
                styles.zone,
                (liveZone === 'send_voice' || (variant === 'agent' && liveZone === 'transcribe')) &&
                  styles.zoneActive,
              ]}
            >
              <Text style={styles.zoneText}>{variant === 'full' ? '发原声' : '转文字'}</Text>
            </View>
            {variant === 'full' && (
              <View style={[styles.zone, liveZone === 'transcribe' && styles.zoneActive]}>
                <Text style={styles.zoneText}>转文字</Text>
              </View>
            )}
          </View>
        </View>
      )}

      <View style={styles.composerBar}>
        <Pressable style={styles.barButton} onPress={() => dispatch({ type: 'PRESS_VOICE_TOGGLE' })}>
          <Text style={styles.barButtonText}>{composer.mode === 'voice' ? '键盘' : '语音'}</Text>
        </Pressable>
        {composer.mode === 'voice' ? (
          <GestureDetector gesture={voiceGesture}>
            <View style={[styles.holdBar, voice.active && styles.holdBarActive]}>
              <Text style={styles.holdBarText}>{voice.active ? '松手结束' : '按住说话'}</Text>
            </View>
          </GestureDetector>
        ) : (
          <TextInput
            ref={inputRef}
            style={styles.input}
            value={text}
            onChangeText={setText}
            placeholder="点这里升起键盘，再切 Emoji/工具面板"
            placeholderTextColor={T.textSecondary}
            onFocus={() => {
              if (composerRef.current.mode !== 'keyboard') dispatch({ type: 'PRESS_INPUT' });
            }}
          />
        )}
        {variant === 'full' && (
          <>
            <Pressable
              style={styles.barButton}
              onPress={() => dispatch({ type: 'PRESS_EMOJI_TOGGLE' })}
            >
              <Text style={styles.barButtonText}>Emoji</Text>
            </Pressable>
            <Pressable
              style={styles.barButton}
              onPress={() => dispatch({ type: 'PRESS_TOOLBAR_TOGGLE' })}
            >
              <Text style={styles.barButtonText}>工具</Text>
            </Pressable>
          </>
        )}
        <Pressable
          style={styles.barButton}
          onPress={() => {
            pushLog(`send (simulated): ${text || '(empty)'}`);
            setText('');
          }}
        >
          <Text style={styles.barButtonText}>发送</Text>
        </Pressable>
      </View>

      <Animated.View style={[styles.slot, slotStyle]}>
        {composer.mode === 'emoji' && (
          <View style={styles.panel}>
            {EMOJIS.map((emoji) => (
              <Pressable key={emoji} style={styles.emojiCell} onPress={() => setText((t) => t + emoji)}>
                <Text style={styles.emojiText}>{emoji}</Text>
              </Pressable>
            ))}
          </View>
        )}
        {composer.mode === 'toolbar' && (
          <View style={styles.panel}>
            {TOOLBAR_ITEMS.map((item) => (
              <Pressable
                key={item}
                style={styles.toolbarCell}
                onPress={() => pushLog(`toolbar tap (simulated): ${item}`)}
              >
                <Text style={styles.toolbarText}>{item}</Text>
              </Pressable>
            ))}
          </View>
        )}
        {composer.mode === 'keyboard' && composer.holdSlot !== null && (
          <View style={styles.holdSlotView}>
            <Text style={styles.holdSlotText}>holdSlot 占位（{composer.holdSlot}）</Text>
          </View>
        )}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: T.bgGradient[0] },
  scroll: { flex: 1 },
  scrollContent: { padding: 16, gap: 10 },
  banner: { color: T.textAccent, fontSize: 16, fontWeight: '700' },
  question: { color: T.textPrimary, fontSize: 13, lineHeight: 19 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    borderWidth: 1,
    borderColor: T.textAccent,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  chipActive: { backgroundColor: T.ctaGradient[1] },
  chipText: { color: T.textPrimary, fontSize: 13 },
  readout: { backgroundColor: T.surfaceL1Bg, borderRadius: 12, padding: 12, gap: 4 },
  readoutText: { color: T.textPrimary, fontSize: 12, fontFamily: 'monospace' },
  logLine: { color: T.textSecondary, fontSize: 11, fontFamily: 'monospace' },
  voiceOverlay: {
    position: 'absolute',
    left: 16,
    right: 16,
    bottom: 180,
    backgroundColor: '#241708',
    borderRadius: 16,
    padding: 16,
    gap: 12,
  },
  voiceOverlayTitle: { color: T.textPrimary, fontSize: 13, textAlign: 'center' },
  zone: {
    flexGrow: 1,
    borderWidth: 1,
    borderColor: T.textSecondary,
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
  },
  zoneActive: { backgroundColor: T.ctaGradient[1], borderColor: T.textAccent },
  zoneText: { color: T.textPrimary, fontSize: 14, fontWeight: '600' },
  composerBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: T.surfaceL1Bg,
  },
  barButton: { paddingHorizontal: 8, paddingVertical: 8 },
  barButtonText: { color: T.textAccent, fontSize: 14, fontWeight: '600' },
  input: {
    flexGrow: 1,
    flexShrink: 1,
    color: T.textPrimary,
    backgroundColor: 'rgba(255,249,238,0.08)',
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 15,
  },
  holdBar: {
    flexGrow: 1,
    flexShrink: 1,
    alignItems: 'center',
    backgroundColor: 'rgba(255,249,238,0.08)',
    borderRadius: 20,
    paddingVertical: 12,
  },
  holdBarActive: { backgroundColor: T.ctaGradient[1] },
  holdBarText: { color: T.textPrimary, fontSize: 15, fontWeight: '600' },
  slot: { overflow: 'hidden', backgroundColor: T.surfaceL1Bg },
  panel: { flexDirection: 'row', flexWrap: 'wrap', padding: 12, gap: 8 },
  emojiCell: { width: 52, height: 52, alignItems: 'center', justifyContent: 'center' },
  emojiText: { fontSize: 28 },
  toolbarCell: {
    width: '46%',
    paddingVertical: 22,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: T.textSecondary,
    borderRadius: 12,
  },
  toolbarText: { color: T.textPrimary, fontSize: 15 },
  holdSlotView: { flexGrow: 1, alignItems: 'center', justifyContent: 'center' },
  holdSlotText: { color: T.textSecondary, fontSize: 13 },
});
