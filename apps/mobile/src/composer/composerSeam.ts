import type { ComposerState, ComposerVariant } from '../state/composer';

/**
 * Production seam for the composer keyboard/voice behaviour validated in
 * PROTO-01 (#7). Pure logic only — no React, no native modules — so every
 * boundary is unit-testable. Parameters are the stage-0 conclusions; the
 * physical-device spot check is deferred to INT-M1-02.
 */
export const COMPOSER_PARAMS = {
  /** Dispatch KEYBOARD_SHOW (clear holdSlot) once the IME is this far open. */
  imeShowProgressThreshold: 0.99,
  /** Panel height before a real keyboard height has been persisted. */
  fallbackPanelHeight: 300,
  /** Plausible keyboard-height window; outside values are never persisted. */
  minKeyboardHeight: 180,
  maxKeyboardHeight: 480,
  /** Upward slide (dp) that moves a voice gesture into a cancel/transcribe zone. */
  voiceSlideUpThreshold: 56,
  /** Presses shorter than this are accidental taps, never sent. */
  voiceMinDurationMs: 300,
  /** Hard recording cap; reaching it auto-finalizes safely. */
  voiceMaxDurationMs: 60_000,
  /** Panel slot expand/collapse duration when not an instant swap (#66). */
  panelExpandMs: 250,
  /** Panel content fade-in duration on open / emoji↔toolbar swap (#66). */
  panelContentFadeMs: 180,
} as const;

const finiteOr = (value: number, fallback: number): number =>
  Number.isFinite(value) ? value : fallback;

/**
 * Height of the panel/hold/IME spacer slot below the composer row.
 *
 * `react-native-keyboard-controller`'s `useReanimatedKeyboardAnimation()`
 * switches Android into edge-to-edge / adjustNothing animation mode so it can
 * drive `imeHeight` smoothly on the UI thread across Android 10–16 and iOS.
 * Therefore this slot MUST track `effectiveIme = max(0, imeHeight - bottomInset)`
 * in `keyboard` mode (and during dismissal animations) instead of returning 0,
 * otherwise the soft keyboard rises right on top of the composer bar.
 */
export function slotHeightFor(
  state: ComposerState,
  panelHeight: number,
  imeHeight: number,
  bottomInset: number = 0,
): number {
  'worklet';
  const panel = Number.isFinite(panelHeight) && panelHeight > 0
    ? panelHeight
    : COMPOSER_PARAMS.fallbackPanelHeight;
  const rawIme = Number.isFinite(imeHeight) ? Math.max(0, imeHeight) : 0;
  const inset = Number.isFinite(bottomInset) ? Math.max(0, bottomInset) : 0;
  const effectiveIme = Math.max(0, rawIme - inset);

  if (state.mode === 'emoji' || state.mode === 'toolbar') {
    return Math.max(panel, effectiveIme);
  }
  if (state.mode === 'keyboard' && state.holdSlot !== null) {
    return Math.max(panel, effectiveIme);
  }
  return effectiveIme;
}

/** True exactly when the holdSlot handoff may complete. */
export function shouldDispatchKeyboardShow(state: ComposerState, imeProgress: number): boolean {
  return (
    state.mode === 'keyboard' &&
    state.holdSlot !== null &&
    Number.isFinite(imeProgress) &&
    imeProgress >= COMPOSER_PARAMS.imeShowProgressThreshold
  );
}

/** True when the user dismissed the IME themselves (no panel handoff pending). */
export function shouldDispatchKeyboardHide(state: ComposerState, imeProgress: number): boolean {
  return (
    state.mode === 'keyboard' &&
    state.holdSlot === null &&
    Number.isFinite(imeProgress) &&
    imeProgress <= 0.01
  );
}

const DECIMAL_HEIGHT = /^\d+(\.\d+)?$/;

/** Parses a persisted keyboard height; anything implausible loads as null. */
export function parsePersistedKeyboardHeight(raw: string | null | undefined): number | null {
  if (raw == null) {
    return null;
  }
  const trimmed = raw.trim();
  if (!DECIMAL_HEIGHT.test(trimmed)) {
    return null;
  }
  const value = Number(trimmed);
  if (
    !Number.isFinite(value) ||
    value < COMPOSER_PARAMS.minKeyboardHeight ||
    value > COMPOSER_PARAMS.maxKeyboardHeight
  ) {
    return null;
  }
  return value;
}

/** Persist only a fully-open, in-range, changed keyboard height. */
export function shouldPersistKeyboardHeight(
  imeHeight: number,
  imeProgress: number,
  currentPersisted: number | null,
): boolean {
  return (
    Number.isFinite(imeHeight) &&
    imeHeight >= COMPOSER_PARAMS.minKeyboardHeight &&
    imeHeight <= COMPOSER_PARAMS.maxKeyboardHeight &&
    Number.isFinite(imeProgress) &&
    imeProgress >= COMPOSER_PARAMS.imeShowProgressThreshold &&
    imeHeight !== currentPersisted
  );
}

/**
 * Panel height = persisted keyboard height (else fallback), capped to 45% of
 * screen height on compact phones / split-screen while respecting minKeyboardHeight.
 */
export function panelHeightFor(
  persistedKeyboardHeight: number | null,
  screenHeight?: number,
): number {
  const base =
    persistedKeyboardHeight != null && Number.isFinite(persistedKeyboardHeight)
      ? persistedKeyboardHeight
      : COMPOSER_PARAMS.fallbackPanelHeight;
  if (screenHeight == null || !Number.isFinite(screenHeight) || screenHeight <= 0) {
    return base;
  }
  const responsiveCap = Math.max(
    COMPOSER_PARAMS.minKeyboardHeight,
    Math.min(COMPOSER_PARAMS.maxKeyboardHeight, Math.floor(screenHeight * 0.45)),
  );
  return Math.min(base, responsiveCap);
}

export type VoiceGestureOutcome = 'send_voice' | 'transcribe' | 'cancel' | 'too_short';

export interface VoiceGestureInput {
  variant: ComposerVariant;
  /** Vertical translation in dp; negative = slid up. */
  dy: number;
  /** Absolute touch X in dp; the 3-zone split is the screen half. */
  absoluteX: number;
  screenWidth: number;
  durationMs: number;
}

/**
 * 3-zone (full): release sends original voice, slide-up on the left half
 * cancels, slide-up on the right half transcribes.
 * 2-zone (agent): release transcribes, any slide-up cancels.
 */
export function classifyVoiceGesture(input: VoiceGestureInput): VoiceGestureOutcome {
  const durationMs = finiteOr(input.durationMs, 0);
  if (durationMs < COMPOSER_PARAMS.voiceMinDurationMs) {
    return 'too_short';
  }
  const dy = finiteOr(input.dy, 0);
  const slidUp = dy <= -COMPOSER_PARAMS.voiceSlideUpThreshold;
  if (!slidUp) {
    return input.variant === 'agent' ? 'transcribe' : 'send_voice';
  }
  if (input.variant === 'agent') {
    return 'cancel';
  }
  const half = finiteOr(input.screenWidth, 0) / 2;
  const x = finiteOr(input.absoluteX, 0);
  return x < half ? 'cancel' : 'transcribe';
}

/**
 * Finalizes a voice gesture. An interrupted gesture (second finger, system
 * takeover, backgrounding — gesture-handler reports `success === false`)
 * always cancels and never sends.
 */
export function finalizeVoiceGesture(
  input: VoiceGestureInput,
  success: boolean,
): VoiceGestureOutcome {
  if (!success) {
    return 'cancel';
  }
  return classifyVoiceGesture(input);
}

/** True once a recording reaches the 60s cap and must auto-finalize. */
export function shouldAutoStopRecording(elapsedMs: number): boolean {
  return Number.isFinite(elapsedMs) && elapsedMs >= COMPOSER_PARAMS.voiceMaxDurationMs;
}

export interface MicPermissionState {
  granted: boolean;
  canAskAgain: boolean;
}

/** Friendly notice for a denied microphone permission; null when granted. */
export function micPermissionNotice(permission: MicPermissionState): string | null {
  if (permission.granted) {
    return null;
  }
  return permission.canAskAgain
    ? '需要麦克风权限才能录制语音，点按住说话时请允许授权。'
    : '麦克风权限已被关闭，请到系统设置里为 TimeMate 打开麦克风权限后再试。';
}

export interface TextSelectionRange {
  start: number;
  end: number;
}

/**
 * Inserts `insertion` (an emoji) at the cursor / over the selected range
 * instead of appending at the tail (#66, old `insertEmoji`). A null or
 * non-finite selection appends at the end; out-of-range and reversed
 * selections are clamped so text is never corrupted. The returned
 * selection is the collapsed cursor right after the inserted text.
 */
export function insertAtSelection(
  value: string,
  insertion: string,
  selection: TextSelectionRange | null | undefined,
): { text: string; selection: TextSelectionRange } {
  const clamp = (n: number): number =>
    Number.isFinite(n) ? Math.max(0, Math.min(value.length, Math.floor(n))) : value.length;
  const rawStart = selection ? clamp(selection.start) : value.length;
  const rawEnd = selection ? clamp(selection.end) : value.length;
  const start = Math.min(rawStart, rawEnd);
  const end = Math.max(rawStart, rawEnd);
  const cursor = start + insertion.length;
  return {
    text: value.slice(0, start) + insertion + value.slice(end),
    selection: { start: cursor, end: cursor },
  };
}

/**
 * Normalizes recorder metering (dB, roughly -60..0) to a 0.08..1 level,
 * matching the old overlay. Missing/NaN metering rests at the floor so
 * the waveform never collapses or jumps on platforms without metering.
 */
export function normalizeMeteringLevel(metering: number | null | undefined): number {
  if (metering == null || !Number.isFinite(metering)) {
    return 0.08;
  }
  return Math.max(0.08, Math.min(1, (metering + 60) / 60));
}

const WAVEFORM_BAR_FACTORS = [0.58, 0.82, 1, 0.7, 0.9, 0.64, 0.84, 0.52, 0.76, 0.95, 0.62, 0.8];

/** 12 waveform bar heights (dp) for a normalized metering level (#66). */
export function waveformBarHeights(level: number): number[] {
  const normalized = Number.isFinite(level) ? Math.max(0, Math.min(1, level)) : 0.08;
  return WAVEFORM_BAR_FACTORS.map((factor) => 8 + 28 * factor * normalized);
}

/** Whole-second recording timer label, e.g. `3″` (#66). */
export function formatRecordingSeconds(durationMs: number): string {
  const seconds = Number.isFinite(durationMs) ? Math.max(0, Math.round(durationMs / 1000)) : 0;
  return `${seconds}″`;
}

export type VoiceRecordingPhase = 'idle' | 'preparing' | 'recording';

/** Notice shown when a press ends before the minimum recording length. */
export const VOICE_TOO_SHORT_NOTICE = '说话时间太短啦，按住久一点再松手。';

/**
 * Releasing the hold bar while permission/recorder preparation is still
 * pending used to abort silently (#66); it now gives the same too-short
 * feedback as a sub-300ms recording. An interrupted gesture (system
 * takeover) still cancels silently.
 */
export function voicePreparationReleaseNotice(gestureSucceeded: boolean): string | null {
  return gestureSucceeded ? VOICE_TOO_SHORT_NOTICE : null;
}

export interface VoiceZonePresentation {
  /** Hold-bar label for the current phase/zone. */
  holdLabel: string;
  /** Overlay hint line for the current phase/zone. */
  overlayHint: string;
  /** Bottom-glow gradient stops (transparent → zone colour), old overlay. */
  gradientColors: readonly [string, string, string];
  /** Solid zone colour for the hold bar / bubble / active target. */
  accentColor: string;
  /** Text/icon colour on top of `accentColor`. */
  onAccentColor: string;
}

const VOICE_ZONE_COLORS: Record<
  Exclude<VoiceGestureOutcome, 'too_short'>,
  Pick<VoiceZonePresentation, 'gradientColors' | 'accentColor' | 'onAccentColor'>
> = {
  // Send: warm orange.
  send_voice: {
    gradientColors: ['rgba(221,161,94,0)', 'rgba(221,161,94,0.22)', 'rgba(148,96,46,0.92)'],
    accentColor: '#DDA15E',
    onAccentColor: '#3A2410',
  },
  // Cancel: red.
  cancel: {
    gradientColors: ['rgba(224,122,122,0)', 'rgba(224,122,122,0.24)', 'rgba(163,66,85,0.92)'],
    accentColor: '#C65B6B',
    onAccentColor: '#FFFFFF',
  },
  // Transcribe: blue.
  transcribe: {
    gradientColors: ['rgba(124,147,176,0)', 'rgba(124,147,176,0.24)', 'rgba(72,96,128,0.92)'],
    accentColor: '#5B7CA6',
    onAccentColor: '#FFFFFF',
  },
};

/**
 * Hold-bar + overlay wording/colours for a voice gesture zone (#66).
 * `zone === null` / phase `idle` is the resting hold bar. Wording follows
 * the old overlay: 松开 取消 / 松开 转文字 / 松开 结束 / 准备录音…;
 * agent variant releases into transcription instead of sending voice.
 */
export function voiceZonePresentation(
  zone: VoiceGestureOutcome | null,
  variant: ComposerVariant,
  phase: VoiceRecordingPhase,
): VoiceZonePresentation {
  const effectiveZone: Exclude<VoiceGestureOutcome, 'too_short'> =
    zone === 'cancel' || zone === 'transcribe'
      ? zone
      : variant === 'agent'
        ? 'transcribe'
        : 'send_voice';
  const colors = VOICE_ZONE_COLORS[effectiveZone];
  if (phase === 'idle' || zone === null) {
    return { holdLabel: '按住说话', overlayHint: '', ...colors };
  }
  if (phase === 'preparing') {
    return { holdLabel: '准备录音…', overlayHint: '继续按住录音', ...colors };
  }
  switch (effectiveZone) {
    case 'cancel':
      return { holdLabel: '松开 取消', overlayHint: '松开取消', ...colors };
    case 'transcribe':
      return {
        holdLabel: '松开 转文字',
        overlayHint: variant === 'agent' ? '松手转文字' : '松开转文字',
        ...colors,
      };
    default:
      return { holdLabel: '松开 结束', overlayHint: '松手发送原声', ...colors };
  }
}
