/**
 * PROTOTYPE (#7 PROTO-01) — throwaway, do not merge into main, do not import
 * from production code. Pure seams under validation:
 *  1. holdSlot placeholder height while the IME rises (panel -> keyboard);
 *  2. imeProgress >= 0.99 gate for dispatching KEYBOARD_SHOW;
 *  3. persisted real keyboard height (SecureStore) for pixel-equal panels;
 *  4. 3-zone (full) / 2-zone (agent) hold-to-talk gesture classification.
 * Spec: spec.md §2.5. State machine: src/state/composer.ts (reduceComposerState).
 */
import type { ComposerState, ComposerVariant } from '../state/composer';

/** Tunable prototype parameters — record device findings against these. */
export const PROTOTYPE_PARAMS = {
  /** spec.md §2.5: dispatch KEYBOARD_SHOW once imeProgress reaches this. */
  imeShowProgressThreshold: 0.99,
  /** Panel height before any real keyboard height has been persisted (dp). */
  fallbackPanelHeight: 300,
  /** Plausible soft-keyboard height window; outside = junk, never persist. */
  minKeyboardHeight: 180,
  maxKeyboardHeight: 480,
  /** Slide-up distance (dp) that arms cancel/transcribe zones. */
  voiceSlideUpThreshold: 56,
  /** Presses shorter than this (ms) are discarded as accidental taps. */
  voiceMinDurationMs: 300,
  /** spec.md §2.5 panel open/swap animation references (ms). */
  panelExpandMs: 250,
  panelCrossfadeMs: 180,
} as const;

/** SecureStore key for the persisted real keyboard height (prototype only). */
export const KEYBOARD_HEIGHT_STORAGE_KEY = 'prototype.composer.keyboardHeight';

/** Panel height = persisted real keyboard height, else fallback. */
export function panelHeightFor(persistedKeyboardHeight: number | null): number {
  return persistedKeyboardHeight ?? PROTOTYPE_PARAMS.fallbackPanelHeight;
}

/**
 * Height of the slot rendered below the composer bar.
 * - emoji/toolbar open: full panel height (keyboard dismissed).
 * - keyboard + holdSlot (panel -> keyboard handoff): panelHeight - imeHeight,
 *   clamped at 0, so (imeHeight + slot) stays constant while the IME rises
 *   and the composer bar does not collapse-then-jump.
 * - otherwise 0 (resize mode lets the IME itself occupy the bottom).
 */
export function slotHeightFor(
  state: ComposerState,
  persistedKeyboardHeight: number | null,
  imeHeight: number,
): number {
  const panelHeight = panelHeightFor(persistedKeyboardHeight);
  if (state.mode === 'emoji' || state.mode === 'toolbar') {
    return panelHeight;
  }
  if (state.mode === 'keyboard' && state.holdSlot !== null) {
    const safeIme = Number.isFinite(imeHeight) ? Math.max(0, imeHeight) : 0;
    return Math.max(0, panelHeight - safeIme);
  }
  return 0;
}

/** True exactly when the handoff may clear holdSlot via KEYBOARD_SHOW. */
export function shouldDispatchKeyboardShow(state: ComposerState, imeProgress: number): boolean {
  return (
    state.mode === 'keyboard' &&
    state.holdSlot !== null &&
    imeProgress >= PROTOTYPE_PARAMS.imeShowProgressThreshold
  );
}

/** Parse a SecureStore value into a plausible keyboard height, else null. */
export function parsePersistedKeyboardHeight(raw: string | null): number | null {
  if (raw === null || !/^\d+(\.\d+)?$/.test(raw.trim())) return null;
  const value = Number(raw.trim());
  if (!Number.isFinite(value)) return null;
  const rounded = Math.round(value);
  if (rounded < PROTOTYPE_PARAMS.minKeyboardHeight || rounded > PROTOTYPE_PARAMS.maxKeyboardHeight) {
    return null;
  }
  return rounded;
}

/**
 * Persist only a settled (progress >= threshold), plausible height that
 * actually changed — avoids SecureStore writes on every animation frame.
 */
export function shouldPersistKeyboardHeight(
  imeHeight: number,
  imeProgress: number,
  persistedKeyboardHeight: number | null,
): boolean {
  if (!Number.isFinite(imeHeight) || !Number.isFinite(imeProgress)) return false;
  if (imeProgress < PROTOTYPE_PARAMS.imeShowProgressThreshold) return false;
  const rounded = Math.round(imeHeight);
  if (rounded < PROTOTYPE_PARAMS.minKeyboardHeight || rounded > PROTOTYPE_PARAMS.maxKeyboardHeight) {
    return false;
  }
  return rounded !== persistedKeyboardHeight;
}

export type VoiceGestureOutcome = 'send_voice' | 'transcribe' | 'cancel' | 'too_short';

export interface VoiceGestureInput {
  variant: ComposerVariant;
  /** Finger translation from press point (dp); dy < 0 means slid up. */
  dx: number;
  dy: number;
  /** Finger absolute X (dp) — spec.md §2.5 splits cancel/transcribe by screen half. */
  absoluteX: number;
  screenWidth: number;
  durationMs: number;
}

/**
 * 3-zone (full / MessageComposer): release = send original voice,
 * slide up + left half = cancel, slide up + right half = transcribe.
 * 2-zone (agent / AgentComposer): release = transcribe, slide up = cancel.
 * Note issue #7 phrasing "左上滑/右上滑" vs spec "左半屏/右半屏": this
 * prototype follows the spec (absolute half) and surfaces dx/absoluteX in
 * the debug readout so device testing can settle which seam feels right.
 */
export function classifyVoiceGesture(input: VoiceGestureInput): VoiceGestureOutcome {
  if (!Number.isFinite(input.durationMs) || input.durationMs < PROTOTYPE_PARAMS.voiceMinDurationMs) {
    return 'too_short';
  }
  if (
    !Number.isFinite(input.dx) ||
    !Number.isFinite(input.dy) ||
    !Number.isFinite(input.absoluteX) ||
    !Number.isFinite(input.screenWidth) ||
    input.screenWidth <= 0
  ) {
    return 'cancel';
  }
  const slidUp = input.dy <= -PROTOTYPE_PARAMS.voiceSlideUpThreshold;
  if (!slidUp) {
    return input.variant === 'full' ? 'send_voice' : 'transcribe';
  }
  if (input.variant === 'agent') {
    return 'cancel';
  }
  return input.absoluteX < input.screenWidth / 2 ? 'cancel' : 'transcribe';
}

/**
 * Gesture finalize seam: an interrupted gesture (second finger, system
 * takeover, backgrounding — gesture-handler reports success=false) must
 * cancel, never send/transcribe as if the finger had released in place.
 */
export function finalizeVoiceGesture(
  input: VoiceGestureInput,
  success: boolean,
): VoiceGestureOutcome {
  if (!success) return 'cancel';
  return classifyVoiceGesture(input);
}
