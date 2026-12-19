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

  test('守夜中点想念不呈现双脉（寄存），真状态与守夜都不变', () => {
    const dnd: DollLightSelectionState = { ...base, dndEnabled: true };
    const pressed = reduceDollLightSelection(dnd, { type: 'press', state: 'miss' });
    expect(pressed).toEqual(dnd);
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
    expect(on).toEqual({ myState: 'home', dndEnabled: true, missPulseActive: false });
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
    expect(picked).toEqual({ myState: 'out', dndEnabled: true, missPulseActive: false });
    const off = reduceDollLightSelection(picked, { type: 'setDnd', enabled: false });
    expect(off.myState).toBe('out');
    expect(isDollLightCardSelected('out', off)).toBe(true);
  });

  test('选真状态结束进行中的想念双脉', () => {
    const pulsing: DollLightSelectionState = { ...base, missPulseActive: true };
    const picked = reduceDollLightSelection(pulsing, { type: 'press', state: 'presleep' });
    expect(picked).toEqual({ myState: 'presleep', dndEnabled: false, missPulseActive: false });
  });

  test('无真状态时 idle 只作系统态呈现高亮，仍不可点选', () => {
    const idle: DollLightSelectionState = { ...base, myState: 'idle' };
    expect(isDollLightCardSelected('idle', idle)).toBe(true);
    expect(isDollLightPressable('idle')).toBe(false);
  });
});
