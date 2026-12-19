import { describe, expect, test } from '@jest/globals';
import {
  INITIAL_COMPOSER_STATE,
  reduceComposerState,
  type ComposerEvent,
  type ComposerState,
  type ComposerVariant,
} from '../src/state/composer';

const run = (events: ComposerEvent[], variant: ComposerVariant = 'full', from = INITIAL_COMPOSER_STATE) =>
  events.reduce((state, event) => reduceComposerState(state, event, variant).state, from);

const at = (mode: ComposerState['mode'], holdSlot: ComposerState['holdSlot'] = null): ComposerState => ({
  mode,
  holdSlot,
  instantSwap: false,
});

describe('reduceComposerState full variant paths', () => {
  test('none -> keyboard -> emoji -> keyboard(holdSlot) -> keyboard', () => {
    const end = run([
      { type: 'PRESS_INPUT' },
      { type: 'PRESS_EMOJI_TOGGLE' },
      { type: 'PRESS_INPUT' },
      { type: 'KEYBOARD_SHOW' },
    ]);
    expect(end).toEqual({ mode: 'keyboard', holdSlot: null, instantSwap: true });
  });

  test('emoji <-> toolbar swap keeps total height (instantSwap, no holdSlot)', () => {
    expect(run([{ type: 'PRESS_TOOLBAR_TOGGLE' }], 'full', at('emoji'))).toEqual({
      mode: 'toolbar',
      holdSlot: null,
      instantSwap: true,
    });
    expect(run([{ type: 'PRESS_EMOJI_TOGGLE' }], 'full', at('toolbar'))).toEqual({
      mode: 'emoji',
      holdSlot: null,
      instantSwap: true,
    });
  });

  test('re-pressing the active panel button returns to keyboard with holdSlot', () => {
    expect(run([{ type: 'PRESS_EMOJI_TOGGLE' }], 'full', at('emoji'))).toEqual({
      mode: 'keyboard',
      holdSlot: 'emoji',
      instantSwap: true,
    });
  });

  test('voice toggle enters/exits voice mode', () => {
    const into = reduceComposerState(at('keyboard'), { type: 'PRESS_VOICE_TOGGLE' }, 'full');
    expect(into.state.mode).toBe('voice');
    expect(into.effect).toBe('dismiss_keyboard');
    const back = reduceComposerState(into.state, { type: 'PRESS_VOICE_TOGGLE' }, 'full');
    expect(back.state.mode).toBe('keyboard');
    expect(back.effect).toBe('focus_input');
  });

  test('rapid emoji/toolbar/keyboard switching leaves no stale holdSlot', () => {
    const end = run([
      { type: 'PRESS_EMOJI_TOGGLE' },
      { type: 'PRESS_TOOLBAR_TOGGLE' },
      { type: 'PRESS_INPUT' },
      { type: 'PRESS_EMOJI_TOGGLE' },
      { type: 'PRESS_INPUT' },
      { type: 'KEYBOARD_SHOW' },
      { type: 'KEYBOARD_HIDE' },
    ]);
    expect(end).toEqual({ mode: 'none', holdSlot: null, instantSwap: false });
  });

  test('late KEYBOARD_SHOW/HIDE outside keyboard mode are no-ops', () => {
    expect(run([{ type: 'KEYBOARD_SHOW' }], 'full', at('emoji'))).toEqual(at('emoji'));
    expect(run([{ type: 'KEYBOARD_HIDE' }], 'full', at('keyboard', 'emoji'))).toEqual(at('keyboard', 'emoji'));
  });

  test('DISMISS_ALL collapses every mode to none', () => {
    for (const mode of ['keyboard', 'emoji', 'toolbar', 'voice'] as const) {
      expect(run([{ type: 'DISMISS_ALL' }], 'full', at(mode))).toEqual({
        mode: 'none',
        holdSlot: null,
        instantSwap: false,
      });
    }
  });
});

describe("variant='agent' isolation", () => {
  test('emoji/toolbar toggles are ignored from every reachable mode', () => {
    for (const mode of ['none', 'keyboard', 'voice'] as const) {
      for (const type of ['PRESS_EMOJI_TOGGLE', 'PRESS_TOOLBAR_TOGGLE'] as const) {
        const result = reduceComposerState(at(mode), { type }, 'agent');
        expect(result.state).toEqual(at(mode));
        expect(result.effect).toBe('none');
      }
    }
  });

  test('agent only ever reaches none/keyboard/voice', () => {
    const end = run(
      [
        { type: 'PRESS_EMOJI_TOGGLE' },
        { type: 'PRESS_INPUT' },
        { type: 'PRESS_TOOLBAR_TOGGLE' },
        { type: 'PRESS_VOICE_TOGGLE' },
        { type: 'PRESS_EMOJI_TOGGLE' },
        { type: 'PRESS_VOICE_TOGGLE' },
        { type: 'KEYBOARD_HIDE' },
      ],
      'agent',
    );
    expect(end.mode).toBe('none');
    expect(end.holdSlot).toBeNull();
  });
});
