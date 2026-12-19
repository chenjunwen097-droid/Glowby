import { describe, expect, test } from '@jest/globals';
import { parseStructuredBlocks } from '../src/mamai/structuredBlocks';
import {
  appendAssistantDelta,
  appendUserMessage,
  clearStreamingAssistant,
  finalizeAssistantMessage,
  initialMaMaiConversation,
  startNewTopic,
} from '../src/mamai/mamaiConversation';

describe('structured blocks', () => {
  test('parses comparison table, iceberg choice and draft card; drops invalid', () => {
    const blocks = parseStructuredBlocks([
      { type: 'comparison_table', title: '两种说法', columns: ['原话', '温和版'], rows: [['你总是…', '我感到…']] },
      { type: 'iceberg_choice', prompt: '冰山下更接近哪一种？', options: [{ id: 'a', label: '怕被忽略' }, { id: 'b', label: '累了想被抱抱', hint: '需要安抚' }] },
      { type: 'draft_card', title: '可以这样说', text: '今晚能陪我聊十分钟吗？' },
      { type: 'comparison_table', columns: 'nope', rows: [] },
      { type: 'unknown_block', text: 'x' },
      null,
      'junk',
    ]);
    expect(blocks.map((b) => b.type)).toEqual(['comparison_table', 'iceberg_choice', 'draft_card']);
  });

  test('non-array input yields no blocks', () => {
    expect(parseStructuredBlocks(undefined)).toEqual([]);
    expect(parseStructuredBlocks({})).toEqual([]);
  });
});

describe('conversation state', () => {
  test('new topic inserts divider, clears conversation id, shows icebreakers', () => {
    let state = initialMaMaiConversation();
    state = appendUserMessage(state, '第一句');
    state = { ...state, conversationId: 'c1' };
    state = startNewTopic(state);
    expect(state.conversationId).toBeNull();
    expect(state.showIcebreakers).toBe(true);
    expect(state.items[state.items.length - 1]).toMatchObject({ kind: 'divider', label: '开始新话题' });
  });

  test('streaming deltas accumulate into one assistant item; finalize attaches blocks', () => {
    let state = initialMaMaiConversation();
    state = appendUserMessage(state, 'hi');
    state = appendAssistantDelta(state, '你');
    state = appendAssistantDelta(state, '好');
    const assistant = state.items.filter((i) => i.kind === 'assistant');
    expect(assistant).toHaveLength(1);
    expect(assistant[0]).toMatchObject({ text: '你好', streaming: true });

    state = finalizeAssistantMessage(state, {
      text: '你好，我在。',
      structuredBlocks: [{ type: 'draft_card', text: '草稿' }],
      safetyCard: false,
    });
    const done = state.items.filter((i) => i.kind === 'assistant');
    expect(done[0]).toMatchObject({ text: '你好，我在。', streaming: false });
    if (done[0].kind === 'assistant') {
      expect(done[0].structuredBlocks).toHaveLength(1);
    }
  });

  test('consecutive finalized assistant messages get unique ids and failed streams clear cleanly', () => {
    let state = initialMaMaiConversation();
    state = finalizeAssistantMessage(state, { text: '一', structuredBlocks: [], safetyCard: false });
    state = finalizeAssistantMessage(state, { text: '二', structuredBlocks: [], safetyCard: false });
    const ids = state.items.map((i) => i.id);
    expect(new Set(ids).size).toBe(2);

    state = appendAssistantDelta(state, '半截…');
    expect(state.items).toHaveLength(3);
    state = clearStreamingAssistant(state);
    expect(state.items).toHaveLength(2);
    expect(state.items.every((i) => i.kind === 'assistant' && !i.streaming)).toBe(true);
  });
});
