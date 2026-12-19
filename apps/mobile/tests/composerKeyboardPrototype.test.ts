/**
 * PROTOTYPE (#7) pure-logic tests: holdSlot height math, imeProgress dispatch
 * gate, persisted keyboard-height validation, and 3-zone / 2-zone voice
 * gesture classification. Throwaway branch only — FE-06 should re-derive
 * these seams in production code, not import the prototype module.
 */
import {
  PROTOTYPE_PARAMS,
  classifyVoiceGesture,
  finalizeVoiceGesture,
  panelHeightFor,
  parsePersistedKeyboardHeight,
  shouldDispatchKeyboardShow,
  shouldPersistKeyboardHeight,
  slotHeightFor,
} from '../src/prototype/composerKeyboard';
import {
  INITIAL_COMPOSER_STATE,
  reduceComposerState,
  type ComposerEvent,
  type ComposerState,
} from '../src/state/composer';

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

describe('阶段0 自查边界', () => {
  it('holdSlot 不变量: ime+slot>=panel 且 slot>=0（含异常 imeHeight）', () => {
    const handoff = state({ mode: 'keyboard', holdSlot: 'emoji', instantSwap: true });
    for (const ime of [-50, 0, 1, 179, 300, 312, 480, 999]) {
      const slot = slotHeightFor(handoff, 312, ime);
      expect(slot).toBeGreaterThanOrEqual(0);
      expect(Math.max(0, ime) + slot).toBeGreaterThanOrEqual(312);
    }
    // NaN 读数不得让 slot 变 NaN（布局塌陷）
    expect(slotHeightFor(handoff, 312, Number.NaN)).toBe(312);
  });

  it('shouldDispatchKeyboardShow 严格三条件', () => {
    const modes: ComposerState[] = [
      state({ mode: 'none', holdSlot: 'emoji' }),
      state({ mode: 'emoji', holdSlot: 'emoji' }),
      state({ mode: 'toolbar', holdSlot: 'toolbar' }),
      state({ mode: 'voice', holdSlot: 'emoji' }),
      state({ mode: 'keyboard', holdSlot: null }),
    ];
    for (const s of modes) expect(shouldDispatchKeyboardShow(s, 1)).toBe(false);
    const handoff = state({ mode: 'keyboard', holdSlot: 'emoji' });
    expect(shouldDispatchKeyboardShow(handoff, Number.NaN)).toBe(false);
    expect(shouldDispatchKeyboardShow(handoff, 0.99)).toBe(true);
  });

  it('parse 过滤无效字符与区间外高度', () => {
    for (const raw of ['312abc', 'abc312', '0x12c', '3.12e2', '+312', '-312', '31 2', 'NaN', 'Infinity']) {
      expect(parsePersistedKeyboardHeight(raw)).toBeNull();
    }
    expect(parsePersistedKeyboardHeight('180')).toBe(180);
    expect(parsePersistedKeyboardHeight('480')).toBe(480);
    expect(parsePersistedKeyboardHeight('179')).toBeNull();
    expect(parsePersistedKeyboardHeight('481')).toBeNull();
  });

  it('shouldPersist 过滤 NaN/Infinity/区间外/无变化帧', () => {
    expect(shouldPersistKeyboardHeight(Number.NaN, 1, null)).toBe(false);
    expect(shouldPersistKeyboardHeight(Number.POSITIVE_INFINITY, 1, null)).toBe(false);
    expect(shouldPersistKeyboardHeight(312, Number.NaN, null)).toBe(false);
    expect(shouldPersistKeyboardHeight(179, 1, null)).toBe(false);
    expect(shouldPersistKeyboardHeight(481, 1, null)).toBe(false);
    expect(shouldPersistKeyboardHeight(312.4, 1, 312)).toBe(false);
    expect(shouldPersistKeyboardHeight(180, 0.99, null)).toBe(true);
    expect(shouldPersistKeyboardHeight(480, 0.99, null)).toBe(true);
  });

  it('emoji↔toolbar↔keyboard 快速连切不残留 holdSlot', () => {
    const run = (events: ComposerEvent[]) =>
      events.reduce(
        (s, e) => reduceComposerState(s, e, 'full').state,
        INITIAL_COMPOSER_STATE,
      );
    // emoji -> toolbar -> 输入框(handoff) -> SHOW 清 holdSlot
    expect(
      run([
        { type: 'PRESS_EMOJI_TOGGLE' },
        { type: 'PRESS_TOOLBAR_TOGGLE' },
        { type: 'PRESS_INPUT' },
        { type: 'KEYBOARD_SHOW' },
      ]),
    ).toEqual({ mode: 'keyboard', holdSlot: null, instantSwap: true });
    // handoff 中途切回 emoji: 迟到的 SHOW/HIDE 不得改状态
    const backToEmoji = run([
      { type: 'PRESS_EMOJI_TOGGLE' },
      { type: 'PRESS_INPUT' },
      { type: 'PRESS_EMOJI_TOGGLE' },
      { type: 'KEYBOARD_SHOW' },
      { type: 'KEYBOARD_HIDE' },
    ]);
    expect(backToEmoji).toEqual({ mode: 'emoji', holdSlot: null, instantSwap: true });
    // handoff 中 DISMISS_ALL 后迟到事件不复活
    expect(
      run([
        { type: 'PRESS_TOOLBAR_TOGGLE' },
        { type: 'PRESS_INPUT' },
        { type: 'DISMISS_ALL' },
        { type: 'KEYBOARD_SHOW' },
        { type: 'KEYBOARD_HIDE' },
      ]),
    ).toEqual({ mode: 'none', holdSlot: null, instantSwap: false });
    // 连点 emoji 5 次: keyboard/emoji 交替, 最终 handoff 一致
    const five = run(Array.from({ length: 5 }, () => ({ type: 'PRESS_EMOJI_TOGGLE' }) as ComposerEvent));
    expect(five.mode).toBe('emoji');
    expect(five.holdSlot).toBeNull();
  });

  it('3区以 absoluteX 半区为准, dx 方向不改变分区', () => {
    const base = { variant: 'full' as const, screenWidth: 400, durationMs: 1200, dy: -80 };
    // 向右滑但手指仍在左半屏 -> cancel
    expect(classifyVoiceGesture({ ...base, dx: 90, absoluteX: 150 })).toBe('cancel');
    // 向左滑但手指仍在右半屏 -> transcribe
    expect(classifyVoiceGesture({ ...base, dx: -90, absoluteX: 250 })).toBe('transcribe');
    // 未上滑够阈值: dx 再大也只是松手发送
    expect(classifyVoiceGesture({ ...base, dy: -55, dx: 200, absoluteX: 390 })).toBe('send_voice');
  });

  it('agent too_short 与异常读数不误发', () => {
    const base = { variant: 'agent' as const, screenWidth: 400, dx: 0, dy: 0, absoluteX: 200 };
    expect(classifyVoiceGesture({ ...base, durationMs: 299 })).toBe('too_short');
    expect(classifyVoiceGesture({ ...base, durationMs: 300 })).toBe('transcribe');
    expect(classifyVoiceGesture({ ...base, durationMs: Number.NaN })).toBe('too_short');
    expect(
      classifyVoiceGesture({ variant: 'full', screenWidth: 400, dx: 0, dy: Number.NaN, absoluteX: 200, durationMs: 1200 }),
    ).toBe('cancel');
  });

  it('手势被中断(success=false)一律 cancel, 不残留发送', () => {
    const full = { variant: 'full' as const, screenWidth: 400, dx: 0, dy: 0, absoluteX: 200, durationMs: 1200 };
    const agent = { ...full, variant: 'agent' as const };
    expect(finalizeVoiceGesture(full, false)).toBe('cancel');
    expect(finalizeVoiceGesture(agent, false)).toBe('cancel');
    expect(finalizeVoiceGesture(full, true)).toBe('send_voice');
    expect(finalizeVoiceGesture(agent, true)).toBe('transcribe');
  });
});
