/**
 * PROTOTYPE (#7) pure-logic tests: holdSlot height math, imeProgress dispatch
 * gate, persisted keyboard-height validation, and 3-zone / 2-zone voice
 * gesture classification. Throwaway branch only — FE-06 should re-derive
 * these seams in production code, not import the prototype module.
 */
import {
  PROTOTYPE_PARAMS,
  classifyVoiceGesture,
  panelHeightFor,
  parsePersistedKeyboardHeight,
  shouldDispatchKeyboardShow,
  shouldPersistKeyboardHeight,
  slotHeightFor,
} from '../src/prototype/composerKeyboard';
import type { ComposerState } from '../src/state/composer';

const state = (partial: Partial<ComposerState>): ComposerState => ({
  mode: 'none',
  holdSlot: null,
  instantSwap: false,
  ...partial,
});

describe('panelHeightFor / slotHeightFor (holdSlot 防闪断)', () => {
  it('uses persisted keyboard height for emoji/toolbar panels', () => {
    expect(panelHeightFor(312)).toBe(312);
    expect(slotHeightFor(state({ mode: 'emoji' }), 312, 0)).toBe(312);
    expect(slotHeightFor(state({ mode: 'toolbar' }), 312, 0)).toBe(312);
  });

  it('falls back before any real keyboard height is persisted', () => {
    expect(panelHeightFor(null)).toBe(PROTOTYPE_PARAMS.fallbackPanelHeight);
    expect(slotHeightFor(state({ mode: 'emoji' }), null, 0)).toBe(
      PROTOTYPE_PARAMS.fallbackPanelHeight,
    );
  });

  it('shrinks holdSlot as ime rises so ime + slot stays constant', () => {
    const handoff = state({ mode: 'keyboard', holdSlot: 'emoji', instantSwap: true });
    expect(slotHeightFor(handoff, 312, 0)).toBe(312);
    expect(slotHeightFor(handoff, 312, 120)).toBe(192);
    expect(slotHeightFor(handoff, 312, 312)).toBe(0);
    // Keyboard taller than panel: slot fully absorbed, never negative.
    expect(slotHeightFor(handoff, 312, 400)).toBe(0);
  });

  it('has no slot in none/voice/plain-keyboard modes', () => {
    expect(slotHeightFor(state({ mode: 'none' }), 312, 0)).toBe(0);
    expect(slotHeightFor(state({ mode: 'voice' }), 312, 0)).toBe(0);
    expect(slotHeightFor(state({ mode: 'keyboard' }), 312, 312)).toBe(0);
  });
});

describe('shouldDispatchKeyboardShow (imeProgress >= 0.99)', () => {
  const handoff = state({ mode: 'keyboard', holdSlot: 'toolbar', instantSwap: true });

  it('dispatches only at/above the 0.99 threshold during handoff', () => {
    expect(shouldDispatchKeyboardShow(handoff, 0.5)).toBe(false);
    expect(shouldDispatchKeyboardShow(handoff, 0.989)).toBe(false);
    expect(shouldDispatchKeyboardShow(handoff, 0.99)).toBe(true);
    expect(shouldDispatchKeyboardShow(handoff, 1)).toBe(true);
  });

  it('never dispatches without a holdSlot', () => {
    expect(shouldDispatchKeyboardShow(state({ mode: 'keyboard' }), 1)).toBe(false);
    expect(shouldDispatchKeyboardShow(state({ mode: 'emoji' }), 1)).toBe(false);
  });
});

describe('persisted keyboard height (SecureStore)', () => {
  it('parses a plausible stored height, rejects junk/out-of-range', () => {
    expect(parsePersistedKeyboardHeight('312')).toBe(312);
    expect(parsePersistedKeyboardHeight('312.6')).toBe(313);
    expect(parsePersistedKeyboardHeight(null)).toBeNull();
    expect(parsePersistedKeyboardHeight('')).toBeNull();
    expect(parsePersistedKeyboardHeight('abc')).toBeNull();
    expect(parsePersistedKeyboardHeight('40')).toBeNull();
    expect(parsePersistedKeyboardHeight('900')).toBeNull();
  });

  it('persists only settled, plausible, changed heights', () => {
    expect(shouldPersistKeyboardHeight(312, 1, null)).toBe(true);
    expect(shouldPersistKeyboardHeight(312, 0.5, null)).toBe(false);
    expect(shouldPersistKeyboardHeight(0, 1, null)).toBe(false);
    expect(shouldPersistKeyboardHeight(40, 1, null)).toBe(false);
    expect(shouldPersistKeyboardHeight(312, 1, 312)).toBe(false);
    expect(shouldPersistKeyboardHeight(313, 1, 312)).toBe(true);
  });
});

describe('classifyVoiceGesture 3 区 (full)', () => {
  const base = { variant: 'full' as const, screenWidth: 400, durationMs: 1200 };

  it('release in place sends original voice', () => {
    expect(classifyVoiceGesture({ ...base, dx: 0, dy: 0, absoluteX: 200 })).toBe('send_voice');
    expect(classifyVoiceGesture({ ...base, dx: 10, dy: -20, absoluteX: 200 })).toBe('send_voice');
  });

  it('slide up on left half cancels, right half transcribes', () => {
    const up = PROTOTYPE_PARAMS.voiceSlideUpThreshold + 10;
    expect(classifyVoiceGesture({ ...base, dx: -60, dy: -up, absoluteX: 80 })).toBe('cancel');
    expect(classifyVoiceGesture({ ...base, dx: 60, dy: -up, absoluteX: 320 })).toBe('transcribe');
  });

  it('exactly at threshold counts as slid up; half-screen boundary goes right', () => {
    const up = PROTOTYPE_PARAMS.voiceSlideUpThreshold;
    expect(classifyVoiceGesture({ ...base, dx: 0, dy: -up, absoluteX: 199 })).toBe('cancel');
    expect(classifyVoiceGesture({ ...base, dx: 0, dy: -up, absoluteX: 200 })).toBe('transcribe');
  });

  it('too-short press is discarded regardless of zone', () => {
    expect(
      classifyVoiceGesture({ ...base, durationMs: 100, dx: 0, dy: 0, absoluteX: 200 }),
    ).toBe('too_short');
  });
});

describe('classifyVoiceGesture 2 区 (agent)', () => {
  const base = { variant: 'agent' as const, screenWidth: 400, durationMs: 1200 };

  it('release transcribes, slide up anywhere cancels', () => {
    expect(classifyVoiceGesture({ ...base, dx: 0, dy: 0, absoluteX: 200 })).toBe('transcribe');
    const up = PROTOTYPE_PARAMS.voiceSlideUpThreshold + 10;
    expect(classifyVoiceGesture({ ...base, dx: -60, dy: -up, absoluteX: 80 })).toBe('cancel');
    expect(classifyVoiceGesture({ ...base, dx: 60, dy: -up, absoluteX: 320 })).toBe('cancel');
  });
});
