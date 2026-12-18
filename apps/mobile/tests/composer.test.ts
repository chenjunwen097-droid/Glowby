/**
 * Baseline fix on prototype/composer-keyboard (#7): previously node:test +
 * '.ts' import extension broke typecheck (TS5097) and Jest on main@594453a.
 * Converted to Jest style, assertions unchanged; FE-01 to confirm/adopt.
 */
import { INITIAL_COMPOSER_STATE, reduceComposerState } from '../src/state/composer';

test('keyboard to emoji uses instantSwap without collapse', () => {
  const step1 = reduceComposerState(INITIAL_COMPOSER_STATE, { type: 'PRESS_INPUT' }, 'full');
  expect(step1.state.mode).toBe('keyboard');
  expect(step1.effect).toBe('focus_input');

  const step2 = reduceComposerState(step1.state, { type: 'PRESS_EMOJI_TOGGLE' }, 'full');
  expect(step2.state).toEqual({ mode: 'emoji', holdSlot: null, instantSwap: true });
  expect(step2.effect).toBe('dismiss_keyboard');
});

test('emoji to keyboard holds slot until KEYBOARD_SHOW clears it', () => {
  const emojiState = { mode: 'emoji' as const, holdSlot: null, instantSwap: false };
  const step1 = reduceComposerState(emojiState, { type: 'PRESS_INPUT' }, 'full');
  expect(step1.state).toEqual({ mode: 'keyboard', holdSlot: 'emoji', instantSwap: true });
  expect(step1.effect).toBe('focus_input');

  const step2 = reduceComposerState(step1.state, { type: 'KEYBOARD_SHOW' }, 'full');
  expect(step2.state).toEqual({ mode: 'keyboard', holdSlot: null, instantSwap: true });
  expect(step2.effect).toBe('none');
});

test('agent variant ignores emoji and toolbar toggles', () => {
  const step1 = reduceComposerState(INITIAL_COMPOSER_STATE, { type: 'PRESS_EMOJI_TOGGLE' }, 'agent');
  expect(step1.state).toEqual(INITIAL_COMPOSER_STATE);
  expect(step1.effect).toBe('none');

  const step2 = reduceComposerState(INITIAL_COMPOSER_STATE, { type: 'PRESS_TOOLBAR_TOGGLE' }, 'agent');
  expect(step2.state).toEqual(INITIAL_COMPOSER_STATE);
  expect(step2.effect).toBe('none');

  const voice = reduceComposerState(INITIAL_COMPOSER_STATE, { type: 'PRESS_VOICE_TOGGLE' }, 'agent');
  expect(voice.state.mode).toBe('voice');
});
