import { describe, expect, test } from '@jest/globals';
import {
  isDollLightCardSelected,
  isDollLightPressable,
  reduceDollLightSelection,
  type DollLightSelectionState,
} from '../src/state/dollLight';

const base: DollLightSelectionState = {
  myState: 'home',
  dndEnabled: false,
  missPulseActive: false,
  missPending: false,
};

describe('灯语状态机（旧版口径：想念是事件、系统态不可选、守夜纯覆盖）', () => {
  test('想念是事件：点按只起双脉，不改真状态、不保持选中，脉冲结束融回原状态', () => {
    const pressed = reduceDollLightSelection(base, { type: 'press', state: 'miss' });
    expect(pressed.myState).toBe('home');
    expect(pressed.missPulseActive).toBe(true);
    expect(isDollLightCardSelected('miss', pressed)).toBe(false);
    expect(isDollLightCardSelected('home', pressed)).toBe(true);

    const finished = reduceDollLightSelection(pressed, { type: 'missPulseFinished' });
    expect(finished).toEqual(base);
  });

  test('守夜中点想念寄存不呈现，关守夜后补呈现双脉并融回真状态', () => {
    const dnd: DollLightSelectionState = { ...base, dndEnabled: true };
    const pressed = reduceDollLightSelection(dnd, { type: 'press', state: 'miss' });
    // 寄存：不呈现、不改真状态、不保持选中，但记下待呈现。
    expect(pressed).toEqual({ ...dnd, missPending: true });
    expect(isDollLightCardSelected('miss', pressed)).toBe(false);
    // 多次寄存合并为一次呈现。
    const pressedAgain = reduceDollLightSelection(pressed, { type: 'press', state: 'miss' });
    expect(pressedAgain).toEqual(pressed);
    // 关守夜补呈现：双脉起、寄存清、真状态不变。
    const off = reduceDollLightSelection(pressedAgain, { type: 'setDnd', enabled: false });
    expect(off).toEqual({ ...base, missPulseActive: true });
    expect(isDollLightCardSelected('home', off)).toBe(true);
    const finished = reduceDollLightSelection(off, { type: 'missPulseFinished' });
    expect(finished).toEqual(base);
  });

  test('守夜卡开关关守夜同样补呈现寄存想念；无寄存时关守夜不起双脉', () => {
    const pending: DollLightSelectionState = { ...base, dndEnabled: true, missPending: true };
    const off = reduceDollLightSelection(pending, { type: 'press', state: 'dnd' });
    expect(off).toEqual({ ...base, missPulseActive: true });
    const plain = reduceDollLightSelection({ ...base, dndEnabled: true }, { type: 'setDnd', enabled: false });
    expect(plain).toEqual(base);
  });

  test('系统态 lost/idle 不可点选，点按不改变任何状态', () => {
    expect(isDollLightPressable('lost')).toBe(false);
    expect(isDollLightPressable('idle')).toBe(false);
    for (const state of ['miss', 'out', 'presleep', 'sleep', 'home', 'dnd'] as const) {
      expect(isDollLightPressable(state)).toBe(true);
    }
    expect(reduceDollLightSelection(base, { type: 'press', state: 'lost' })).toEqual(base);
    expect(reduceDollLightSelection(base, { type: 'press', state: 'idle' })).toEqual(base);
  });

  test('守夜卡是覆盖开关：开/关都不改变底层真状态', () => {
    const on = reduceDollLightSelection(base, { type: 'press', state: 'dnd' });
    expect(on).toEqual({ ...base, dndEnabled: true });
    expect(isDollLightCardSelected('dnd', on)).toBe(true);
    expect(isDollLightCardSelected('home', on)).toBe(false);

    const off = reduceDollLightSelection(on, { type: 'press', state: 'dnd' });
    expect(off).toEqual(base);
  });

  test('守夜 Switch 开/关不改变底层真状态（不恢复过期状态）', () => {
    const sleep: DollLightSelectionState = { ...base, myState: 'sleep' };
    const on = reduceDollLightSelection(sleep, { type: 'setDnd', enabled: true });
    const off = reduceDollLightSelection(on, { type: 'setDnd', enabled: false });
    expect(on.myState).toBe('sleep');
    expect(off).toEqual(sleep);
  });

  test('守夜开启时选真状态只改底层状态，守夜覆盖保持；关守夜后呈现新状态', () => {
    const dnd: DollLightSelectionState = { ...base, dndEnabled: true };
    const picked = reduceDollLightSelection(dnd, { type: 'press', state: 'out' });
    expect(picked).toEqual({ ...base, myState: 'out', dndEnabled: true });
    const off = reduceDollLightSelection(picked, { type: 'setDnd', enabled: false });
    expect(off.myState).toBe('out');
    expect(isDollLightCardSelected('out', off)).toBe(true);
  });

  test('选真状态结束进行中的想念双脉', () => {
    const pulsing: DollLightSelectionState = { ...base, missPulseActive: true };
    const picked = reduceDollLightSelection(pulsing, { type: 'press', state: 'presleep' });
    expect(picked).toEqual({ ...base, myState: 'presleep' });
  });

  test('无真状态时 idle 只作系统态呈现高亮，仍不可点选', () => {
    const idle: DollLightSelectionState = { ...base, myState: 'idle' };
    expect(isDollLightCardSelected('idle', idle)).toBe(true);
    expect(isDollLightPressable('idle')).toBe(false);
  });
});
