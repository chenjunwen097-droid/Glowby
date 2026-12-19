import type { MaMaiStructuredBlock } from './structuredBlocks';

export type MaMaiConversationItem =
  | { kind: 'divider'; id: string; label: string }
  | { kind: 'user'; id: string; text: string }
  | {
      kind: 'assistant';
      id: string;
      text: string;
      streaming: boolean;
      structuredBlocks: MaMaiStructuredBlock[];
      safetyCard: boolean;
    };

export interface MaMaiConversationState {
  items: MaMaiConversationItem[];
  conversationId: string | null;
  showIcebreakers: boolean;
  nextId: number;
}

export function initialMaMaiConversation(): MaMaiConversationState {
  return { items: [], conversationId: null, showIcebreakers: true, nextId: 1 };
}

export function appendUserMessage(
  state: MaMaiConversationState,
  text: string,
): MaMaiConversationState {
  return {
    ...state,
    showIcebreakers: false,
    nextId: state.nextId + 1,
    items: [...state.items, { kind: 'user', id: `item-${state.nextId}`, text }],
  };
}

export function appendAssistantDelta(
  state: MaMaiConversationState,
  delta: string,
): MaMaiConversationState {
  const last = state.items[state.items.length - 1];
  if (last?.kind === 'assistant' && last.streaming) {
    return {
      ...state,
      items: [...state.items.slice(0, -1), { ...last, text: last.text + delta }],
    };
  }
  return {
    ...state,
    nextId: state.nextId + 1,
    items: [
      ...state.items,
      {
        kind: 'assistant',
        id: `item-${state.nextId}`,
        text: delta,
        streaming: true,
        structuredBlocks: [],
        safetyCard: false,
      },
    ],
  };
}

export function finalizeAssistantMessage(
  state: MaMaiConversationState,
  result: {
    text: string;
    structuredBlocks: MaMaiStructuredBlock[];
    safetyCard: boolean;
    conversationId?: string | null;
  },
): MaMaiConversationState {
  const last = state.items[state.items.length - 1];
  const isStreamingLast = last?.kind === 'assistant' && last.streaming;
  const finalized: MaMaiConversationItem = {
    kind: 'assistant',
    id: isStreamingLast ? last.id : `item-${state.nextId}`,
    // Authoritative final text replaces streamed partials (replay-safe).
    text: result.text,
    streaming: false,
    structuredBlocks: result.structuredBlocks,
    safetyCard: result.safetyCard,
  };
  return {
    ...state,
    conversationId: result.conversationId ?? state.conversationId,
    nextId: isStreamingLast ? state.nextId : state.nextId + 1,
    items: isStreamingLast
      ? [...state.items.slice(0, -1), finalized]
      : [...state.items, finalized],
  };
}

/** Clears an incomplete trailing streaming assistant bubble after a failed turn. */
export function clearStreamingAssistant(state: MaMaiConversationState): MaMaiConversationState {
  const last = state.items[state.items.length - 1];
  if (last?.kind === 'assistant' && last.streaming) {
    return { ...state, items: state.items.slice(0, -1) };
  }
  return state;
}

/** New topic: divider + fresh conversation context + icebreakers (spec.md §2.3.9). */
export function startNewTopic(state: MaMaiConversationState): MaMaiConversationState {
  return {
    ...state,
    conversationId: null,
    showIcebreakers: true,
    nextId: state.nextId + 1,
    items: [...state.items, { kind: 'divider', id: `item-${state.nextId}`, label: '开始新话题' }],
  };
}
