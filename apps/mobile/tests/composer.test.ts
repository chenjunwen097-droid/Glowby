import assert from 'node:assert/strict';
import test from 'node:test';
import { INITIAL_COMPOSER_STATE, reduceComposerState } from '../src/state/composer.ts';

test('keyboard to emoji uses instantSwap without collapse', () => {
  const step1 = reduceComposerState(INITIAL_COMPOSER_STATE, { type: 'PRESS_INPUT' }, 'full');
  assert.equal(step1.state.mode, 'keyboard');
  assert.equal(step1.effect, 'focus_input');

  const step2 = reduceComposerState(step1.state, { type: 'PRESS_EMOJI_TOGGLE' }, 'full');
  assert.deepEqual(step2.state, { mode: 'emoji', holdSlot: null, instantSwap: true });
  assert.equal(step2.effect, 'dismiss_keyboard');
});

test('emoji to keyboard holds slot until KEYBOARD_SHOW clears it', () => {
  const emojiState = { mode: 'emoji' as const, holdSlot: null, instantSwap: false };
  const step1 = reduceComposerState(emojiState, { type: 'PRESS_INPUT' }, 'full');
  assert.deepEqual(step1.state, { mode: 'keyboard', holdSlot: 'emoji', instantSwap: true });
  assert.equal(step1.effect, 'focus_input');

  const step2 = reduceComposerState(step1.state, { type: 'KEYBOARD_SHOW' }, 'full');
  assert.deepEqual(step2.state, { mode: 'keyboard', holdSlot: null, instantSwap: true });
  assert.equal(step2.effect, 'none');
});

test('agent variant ignores emoji and toolbar toggles', () => {
  const step1 = reduceComposerState(INITIAL_COMPOSER_STATE, { type: 'PRESS_EMOJI_TOGGLE' }, 'agent');
  assert.deepEqual(step1.state, INITIAL_COMPOSER_STATE);
  assert.equal(step1.effect, 'none');

  const step2 = reduceComposerState(INITIAL_COMPOSER_STATE, { type: 'PRESS_TOOLBAR_TOGGLE' }, 'agent');
  assert.deepEqual(step2.state, INITIAL_COMPOSER_STATE);
  assert.equal(step2.effect, 'none');

  const voice = reduceComposerState(INITIAL_COMPOSER_STATE, { type: 'PRESS_VOICE_TOGGLE' }, 'agent');
  assert.equal(voice.state.mode, 'voice');
});
