import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from '@jest/globals';
import {
  createConfirmedMediationMessage,
  initialMediationState,
  reduceMediation,
} from '../src/state/mediation';
import { canEditMessage, canRecallMessage } from '../src/state/partnerChat';

describe('bilateral mediation state machine (ADR-0002)', () => {
  test('never emits a send effect while composing, requesting polish, editing drafts, or canceling', () => {
    let state = initialMediationState('solo', 'med-1');

    let step = reduceMediation(state, { type: 'SET_DRAFT', text: '你总是这么晚才回消息' });
    expect(step.sendEffect).toBeNull();
    state = step.state;

    step = reduceMediation(state, { type: 'REQUEST_POLISH' });
    expect(step.sendEffect).toBeNull();
    expect(step.state.phase).toBe('requesting');
    state = step.state;

    const relay = { valence: 'tense_or_hurt' as const, gentleDraft: '我想慢慢跟你说。', empathyDraft: '我知道你也不容易，我们慢慢聊。', originalText: state.draft };
    step = reduceMediation(state, { type: 'RELAY_READY', relay });
    expect(step.sendEffect).toBeNull();
    expect(step.state.phase).toBe('choosing');
    expect(step.state.options).toHaveLength(3);
    expect(step.state.options?.map((o) => o.id)).toEqual(['gentle', 'empathy', 'original']);
    state = step.state;

    // User can freely edit any option locally without sending
    step = reduceMediation(state, { type: 'SELECT_OPTION', optionId: 'gentle' });
    expect(step.sendEffect).toBeNull();
    state = step.state;

    step = reduceMediation(state, {
      type: 'UPDATE_OPTION_TEXT',
      optionId: 'gentle',
      text: '我其实有点担心你，下次晚了跟我说一声好吗？',
    });
    expect(step.sendEffect).toBeNull();
    state = step.state;

    // Post-send clear from ComposerBase while choosing must not wipe the saved draft
    step = reduceMediation(state, { type: 'SET_DRAFT', text: '' });
    expect(step.state.draft).toBe('你总是这么晚才回消息');
    state = step.state;

    // Canceling restores the draft locally and sends nothing
    step = reduceMediation(state, { type: 'CANCEL_CHOICE' });
    expect(step.sendEffect).toBeNull();
    expect(step.state.phase).toBe('composing');
    expect(step.state.options).toBeNull();
    expect(step.state.draft).toBe('你总是这么晚才回消息');
  });

  test('emits sendEffect only on explicit CONFIRM_SEND with non-empty text and clears local options', () => {
    let state = initialMediationState('bilateral', 'med-2');
    state = reduceMediation(state, { type: 'SET_DRAFT', text: '别每次都敷衍我' }).state;

    // Premature confirm before choosing emits nothing
    const premature = reduceMediation(state, { type: 'CONFIRM_SEND' });
    expect(premature.sendEffect).toBeNull();

    const relay = { valence: 'tense_or_hurt' as const, gentleDraft: '我想慢慢跟你说。', empathyDraft: '我知道你也不容易，我们慢慢聊。', originalText: state.draft };
    state = reduceMediation(state, { type: 'RELAY_READY', relay }).state;
    state = reduceMediation(state, { type: 'SELECT_OPTION', optionId: 'empathy' }).state;
    state = reduceMediation(state, {
      type: 'UPDATE_OPTION_TEXT',
      optionId: 'empathy',
      text: '我希望能被认真听完，再慢慢聊。',
    }).state;

    const confirmed = reduceMediation(state, { type: 'CONFIRM_SEND' });
    expect(confirmed.sendEffect).toEqual({
      content: '我希望能被认真听完，再慢慢聊。',
      source: 'mediation',
      mediationSessionId: 'med-2',
    });
    expect(confirmed.state.phase).toBe('composing');
    expect(confirmed.state.draft).toBe('');
    expect(confirmed.state.options).toBeNull();
  });

  test('blocks CONFIRM_SEND when selected option text is cleared to whitespace', () => {
    let state = initialMediationState('solo', 'med-3');
    state = reduceMediation(state, { type: 'SET_DRAFT', text: '你好' }).state;
    state = reduceMediation(state, {
      type: 'RELAY_READY',
      relay: { valence: 'warm_or_neutral' as const, gentleDraft: '你好呀', empathyDraft: '你好，今天怎么样？', originalText: '你好' },
    }).state;
    state = reduceMediation(state, { type: 'SELECT_OPTION', optionId: 'original' }).state;
    state = reduceMediation(state, { type: 'UPDATE_OPTION_TEXT', optionId: 'original', text: '   ' }).state;

    const result = reduceMediation(state, { type: 'CONFIRM_SEND' });
    expect(result.sendEffect).toBeNull();
    expect(result.state.error).toBe('内容不能为空');
  });

  test('confirmed mediation message enters the shared main chat stream with identical recall/edit windows', () => {
    const nowMs = Date.parse('2026-12-19T03:00:00.000Z');
    const msg = createConfirmedMediationMessage({
      id: 'med-msg-1',
      coupleId: 'c1',
      senderId: 'me',
      content: '我刚刚有点急，其实只是想被你抱一下。',
      mediationSessionId: 'med-9',
      nowMs,
    });
    expect(msg.source).toBe('mediation');
    expect(msg.mediationSessionId).toBe('med-9');
    expect(msg.messageType).toBe('text');
    expect(canRecallMessage(msg, 'me', nowMs + 2 * 60 * 1000)).toBe(true);
    expect(canRecallMessage(msg, 'me', nowMs + 2 * 60 * 1000 + 1)).toBe(false);
    expect(canEditMessage(msg, 'me', nowMs + 15 * 60 * 1000)).toBe(true);
    expect(canEditMessage(msg, 'me', nowMs + 15 * 60 * 1000 + 1)).toBe(false);
  });

  test('mediation screen requests real backend relay, never local template polish', () => {
    const source = fs.readFileSync(path.resolve(__dirname, '..', 'app/mediation.tsx'), 'utf8');
    expect(source).toContain('polishRelay');
    expect(source).not.toContain('buildLocalRelaySuggestions');
    expect(source).not.toContain('本机预览润色');
  });

  test('choice panel carries the emotion reading, version labels and warm hint flag', () => {
    let state = initialMediationState('solo', 'med-4');
    state = reduceMediation(state, { type: 'SET_DRAFT', text: '突然好想你' }).state;
    state = reduceMediation(state, {
      type: 'RELAY_READY',
      relay: {
        valence: 'warm_or_neutral',
        emotionDetected: '这句话本身很温暖，表达着想靠近对方的心意',
        gentleDraft: '突然好想你，想抱抱你。',
        empathyDraft: '这会儿满脑子都是你，忙完了多说会儿话好不好？',
        gentleLabel: '推荐版本一 · 更细腻温暖',
        empathyLabel: '推荐版本二 · 更自然俏皮',
        canSendOriginalDirectly: true,
        originalText: '突然好想你',
      },
    }).state;
    expect(state.emotionDetected).toBe('这句话本身很温暖，表达着想靠近对方的心意');
    expect(state.canSendOriginalDirectly).toBe(true);
    expect(state.options?.map((o) => o.label)).toEqual([
      '推荐版本一 · 更细腻温暖',
      '推荐版本二 · 更自然俏皮',
      '坚持发原话',
    ]);

    // Canceling clears the private reading along with the options.
    state = reduceMediation(state, { type: 'CANCEL_CHOICE' }).state;
    expect(state.emotionDetected).toBeNull();
    expect(state.canSendOriginalDirectly).toBe(false);
  });

  test('a failed confirm-send keeps the choice panel and edited text for retry', () => {
    let state = initialMediationState('bilateral', 'med-5');
    state = reduceMediation(state, { type: 'SET_DRAFT', text: '别每次都敷衍我' }).state;
    state = reduceMediation(state, {
      type: 'RELAY_READY',
      relay: {
        valence: 'tense_or_hurt',
        gentleDraft: '我想慢慢跟你说。',
        empathyDraft: '我知道你也不容易，我们慢慢聊。',
        originalText: state.draft,
      },
    }).state;
    state = reduceMediation(state, {
      type: 'UPDATE_OPTION_TEXT',
      optionId: 'gentle',
      text: '我希望能被认真听完，再慢慢聊。',
    }).state;

    const failed = reduceMediation(state, {
      type: 'SEND_FAILED',
      error: '这条话没有发出去，选单和修改都还在，可以再试一次。',
    });
    expect(failed.sendEffect).toBeNull();
    expect(failed.state.phase).toBe('choosing');
    expect(failed.state.options?.find((o) => o.id === 'gentle')?.text).toBe(
      '我希望能被认真听完，再慢慢聊。',
    );
    expect(failed.state.error).toContain('没有发出去');

    // Retrying after the failure still emits exactly one send effect.
    const retried = reduceMediation(failed.state, { type: 'CONFIRM_SEND' });
    expect(retried.sendEffect?.content).toBe('我希望能被认真听完，再慢慢聊。');
    expect(retried.state.emotionDetected).toBeNull();
  });

  test('confirm and invite sends wait for the server instead of claiming success optimistically', () => {
    const screen = fs.readFileSync(path.resolve(__dirname, '..', 'app/mediation.tsx'), 'utf8');
    expect(screen).toContain('await sendConfirmedMediationMessage');
    expect(screen).toContain('麦麦帮你听见了底下的感受');
    const provider = fs.readFileSync(
      path.resolve(__dirname, '..', 'src/providers/PartnerChatProvider.tsx'),
      'utf8',
    );
    expect(provider).not.toContain('Keep optimistic bubble visible until retry/resync');
    expect(provider).not.toContain('Keep local invite bubble visible');
  });
});
