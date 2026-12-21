import type { ChatMessage } from './partnerChat';

/**
 * Bilateral mediation room domain rules (`spec.md` §2.3.8, ADR-0002, ADR-0005).
 *
 * Strictly enforces:
 * - No turn-taking lock (`canCompose` is always available).
 * - Zero partner-facing typing / polishing state.
 * - Rewrite drafts come from the backend MaMai relay (real model rewrite of
 *   the user's own words); choices stay private until explicit `CONFIRM_SEND`.
 * - Confirmed messages write directly into the shared partner main chat stream
 *   with `source: 'mediation'` and identical 2m recall / 15m edit rules.
 * - `valence` is strictly internal (never rendered as a numeric score or partner emotion tag).
 */

export type MediationMode = 'solo' | 'bilateral';
export type MediationValence = 'warm_or_neutral' | 'tense_or_hurt' | 'harsh_or_blaming';
export type MediationOptionId = 'gentle' | 'empathy' | 'original';

export interface MediationDraftOption {
  id: MediationOptionId;
  label: string;
  text: string;
}

export interface MediationRelayResult {
  valence: MediationValence;
  gentleDraft: string;
  empathyDraft: string;
  originalText: string;
  /** Sender-only emotion reading from the relay; null when unavailable. */
  emotionDetected?: string | null;
  gentleLabel?: string | null;
  empathyLabel?: string | null;
  canSendOriginalDirectly?: boolean;
}

export interface MediationSessionState {
  mode: MediationMode;
  sessionId: string;
  phase: 'composing' | 'requesting' | 'choosing';
  draft: string;
  selectedOptionId: MediationOptionId | null;
  options: MediationDraftOption[] | null;
  emotionDetected: string | null;
  canSendOriginalDirectly: boolean;
  error: string | null;
}

export type MediationAction =
  | { type: 'SET_DRAFT'; text: string }
  | { type: 'REQUEST_POLISH' }
  | { type: 'RELAY_READY'; relay: MediationRelayResult }
  | { type: 'RELAY_FAILED'; error: string }
  | { type: 'SELECT_OPTION'; optionId: MediationOptionId }
  | { type: 'UPDATE_OPTION_TEXT'; optionId: MediationOptionId; text: string }
  | { type: 'CANCEL_CHOICE' }
  | { type: 'SEND_FAILED'; error: string }
  | { type: 'CONFIRM_SEND' };

export interface MediationSendEffect {
  content: string;
  source: 'mediation';
  mediationSessionId: string;
}

export interface MediationTransition {
  state: MediationSessionState;
  sendEffect: MediationSendEffect | null;
}

export function initialMediationState(
  mode: MediationMode,
  sessionId: string,
): MediationSessionState {
  return {
    mode,
    sessionId,
    phase: 'composing',
    draft: '',
    selectedOptionId: null,
    options: null,
    emotionDetected: null,
    canSendOriginalDirectly: false,
    error: null,
  };
}

export function mediationSubtitle(mode: MediationMode): string {
  return mode === 'solo'
    ? '自己先用 · 发送前只你可见'
    : '双边同屏 · 帮把刺去掉、留住真实心意';
}

export function reduceMediation(
  state: MediationSessionState,
  action: MediationAction,
): MediationTransition {
  switch (action.type) {
    case 'SET_DRAFT':
      // Ignore post-send clears emitted by ComposerBase while user is choosing/editing options.
      if (state.phase !== 'composing') {
        return { state, sendEffect: null };
      }
      return {
        state: { ...state, draft: action.text, error: null },
        sendEffect: null,
      };
    case 'REQUEST_POLISH': {
      const trimmed = state.draft.trim();
      if (!trimmed) {
        return {
          state: { ...state, error: '先写下或说出你想表达的话' },
          sendEffect: null,
        };
      }
      return {
        state: { ...state, draft: trimmed, phase: 'requesting', error: null },
        sendEffect: null,
      };
    }
    case 'RELAY_READY': {
      const options: MediationDraftOption[] = [
        {
          id: 'gentle',
          label: action.relay.gentleLabel ?? '温和改写 A',
          text: action.relay.gentleDraft,
        },
        {
          id: 'empathy',
          label: action.relay.empathyLabel ?? '共情改写 B',
          text: action.relay.empathyDraft,
        },
        { id: 'original', label: '坚持发原话', text: action.relay.originalText },
      ];
      return {
        state: {
          ...state,
          phase: 'choosing',
          selectedOptionId: 'gentle',
          options,
          emotionDetected: action.relay.emotionDetected ?? null,
          canSendOriginalDirectly: action.relay.canSendOriginalDirectly ?? false,
          error: null,
        },
        sendEffect: null,
      };
    }
    case 'RELAY_FAILED':
      return {
        state: { ...state, phase: 'composing', error: action.error },
        sendEffect: null,
      };
    case 'SELECT_OPTION':
      if (state.phase !== 'choosing' || !state.options) {
        return { state, sendEffect: null };
      }
      return {
        state: { ...state, selectedOptionId: action.optionId, error: null },
        sendEffect: null,
      };
    case 'UPDATE_OPTION_TEXT':
      if (state.phase !== 'choosing' || !state.options) {
        return { state, sendEffect: null };
      }
      return {
        state: {
          ...state,
          selectedOptionId: action.optionId,
          options: state.options.map((o) =>
            o.id === action.optionId ? { ...o, text: action.text } : o,
          ),
          error: null,
        },
        sendEffect: null,
      };
    case 'CANCEL_CHOICE':
      return {
        state: {
          ...state,
          phase: 'composing',
          selectedOptionId: null,
          options: null,
          emotionDetected: null,
          canSendOriginalDirectly: false,
          error: null,
        },
        sendEffect: null,
      };
    case 'SEND_FAILED':
      // The server never confirmed the send: keep the private choice panel
      // and every edit intact so the user can retry, and say so honestly.
      if (state.phase !== 'choosing') {
        return { state, sendEffect: null };
      }
      return {
        state: { ...state, error: action.error },
        sendEffect: null,
      };
    case 'CONFIRM_SEND': {
      if (state.phase !== 'choosing' || !state.options || !state.selectedOptionId) {
        return { state, sendEffect: null };
      }
      const selected = state.options.find((o) => o.id === state.selectedOptionId);
      const content = selected?.text.trim() ?? '';
      if (!content) {
        return {
          state: { ...state, error: '内容不能为空' },
          sendEffect: null,
        };
      }
      return {
        state: {
          ...state,
          phase: 'composing',
          draft: '',
          selectedOptionId: null,
          options: null,
          emotionDetected: null,
          canSendOriginalDirectly: false,
          error: null,
        },
        sendEffect: {
          content,
          source: 'mediation',
          mediationSessionId: state.sessionId,
        },
      };
    }
  }
}

export function createConfirmedMediationMessage(input: {
  id: string;
  coupleId: string;
  senderId: string;
  content: string;
  mediationSessionId: string;
  nowMs?: number;
}): ChatMessage {
  return {
    id: input.id,
    coupleId: input.coupleId,
    senderId: input.senderId,
    messageType: 'text',
    content: input.content.trim(),
    mediaUrl: null,
    source: 'mediation',
    mediationSessionId: input.mediationSessionId,
    replyToId: null,
    createdAt: new Date(input.nowMs ?? Date.now()).toISOString(),
    editedAt: null,
    recalledAt: null,
    favoriteAt: null,
    capsule: null,
  };
}
