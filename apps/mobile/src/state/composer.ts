export type ComposerVariant = 'full' | 'agent';

export type ComposerMode = 'none' | 'keyboard' | 'emoji' | 'toolbar' | 'voice';

export type HoldSlot = null | 'emoji' | 'toolbar';

export type ComposerSideEffect = 'none' | 'focus_input' | 'dismiss_keyboard';

export interface ComposerState {
  mode: ComposerMode;
  holdSlot: HoldSlot;
  instantSwap: boolean;
}

export type ComposerEvent =
  | { type: 'PRESS_INPUT' }
  | { type: 'REQUEST_FOCUS' }
  | { type: 'PRESS_VOICE_TOGGLE' }
  | { type: 'PRESS_EMOJI_TOGGLE' }
  | { type: 'PRESS_TOOLBAR_TOGGLE' }
  | { type: 'KEYBOARD_SHOW' }
  | { type: 'KEYBOARD_HIDE' }
  | { type: 'DISMISS_ALL' };

export interface ComposerTransition {
  state: ComposerState;
  effect: ComposerSideEffect;
}

export const INITIAL_COMPOSER_STATE: ComposerState = {
  mode: 'none',
  holdSlot: null,
  instantSwap: false,
};

/**
 * Pure state machine shared by full Partner Chat (`variant='full'`) and
 * simplified MaMai / Bilateral Mediation (`variant='agent'`, no emoji/toolbar).
 */
export function reduceComposerState(
  state: ComposerState,
  event: ComposerEvent,
  variant: ComposerVariant = 'full',
): ComposerTransition {
  const { mode, holdSlot } = state;

  if (variant === 'agent' && (event.type === 'PRESS_EMOJI_TOGGLE' || event.type === 'PRESS_TOOLBAR_TOGGLE')) {
    return { state, effect: 'none' };
  }

  switch (event.type) {
    case 'PRESS_INPUT':
    case 'REQUEST_FOCUS': {
      if (mode === 'emoji' || mode === 'toolbar') {
        return {
          state: { mode: 'keyboard', holdSlot: mode, instantSwap: true },
          effect: 'focus_input',
        };
      }
      if (mode === 'keyboard') {
        return { state, effect: 'none' };
      }
      return {
        state: { mode: 'keyboard', holdSlot: null, instantSwap: false },
        effect: 'focus_input',
      };
    }

    case 'PRESS_VOICE_TOGGLE': {
      if (mode === 'voice') {
        return {
          state: { mode: 'keyboard', holdSlot: null, instantSwap: false },
          effect: 'focus_input',
        };
      }
      return {
        state: { mode: 'voice', holdSlot: null, instantSwap: false },
        effect: mode === 'keyboard' ? 'dismiss_keyboard' : 'none',
      };
    }

    case 'PRESS_EMOJI_TOGGLE':
    case 'PRESS_TOOLBAR_TOGGLE': {
      const target: 'emoji' | 'toolbar' =
        event.type === 'PRESS_EMOJI_TOGGLE' ? 'emoji' : 'toolbar';
      if (mode === target) {
        return {
          state: { mode: 'keyboard', holdSlot: target, instantSwap: true },
          effect: 'focus_input',
        };
      }
      if (mode === 'keyboard') {
        return {
          state: { mode: target, holdSlot: null, instantSwap: true },
          effect: 'dismiss_keyboard',
        };
      }
      if (mode === 'emoji' || mode === 'toolbar') {
        return {
          state: { mode: target, holdSlot: null, instantSwap: true },
          effect: 'none',
        };
      }
      return {
        state: { mode: target, holdSlot: null, instantSwap: false },
        effect: 'none',
      };
    }

    case 'KEYBOARD_SHOW': {
      if (mode === 'keyboard' && holdSlot !== null) {
        return {
          state: { mode: 'keyboard', holdSlot: null, instantSwap: true },
          effect: 'none',
        };
      }
      return { state, effect: 'none' };
    }

    case 'KEYBOARD_HIDE': {
      if (mode === 'keyboard' && holdSlot === null) {
        return {
          state: { mode: 'none', holdSlot: null, instantSwap: false },
          effect: 'none',
        };
      }
      return { state, effect: 'none' };
    }

    case 'DISMISS_ALL': {
      if (mode === 'none') {
        return { state, effect: 'none' };
      }
      return {
        state: { mode: 'none', holdSlot: null, instantSwap: false },
        effect: mode === 'keyboard' ? 'dismiss_keyboard' : 'none',
      };
    }
  }
}
