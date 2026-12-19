import type { AccessTier } from '../auth/permissions';
import { DOLL_LIGHT_COLORS, type DollLightState } from '../theme/tokens';

export const DOLL_MISS_PULSE_WINDOW_MS = 8000;
export const DOLL_MIN_BRIGHTNESS = 10;
export const DOLL_MAX_BRIGHTNESS = 100;

/**
 * 2x4 matrix order matching `spec.md` §2.3.11:
 * 想念 / 出门 / 睡前 / 入睡 / 在家 / 失联 / 待配对 / 守夜
 */
export const DOLL_LIGHT_MATRIX_ORDER: readonly DollLightState[] = [
  'miss',
  'out',
  'presleep',
  'sleep',
  'home',
  'lost',
  'idle',
  'dnd',
] as const;

export interface DollLightMeta {
  label: string;
  hint: string;
  color: string;
}

export const DOLL_LIGHT_META: Record<DollLightState, DollLightMeta> = {
  miss: {
    label: '想念',
    hint: '8 秒双脉想念提醒',
    color: DOLL_LIGHT_COLORS.miss,
  },
  out: {
    label: '出门',
    hint: '在路上或忙碌中',
    color: DOLL_LIGHT_COLORS.out,
  },
  presleep: {
    label: '睡前',
    hint: '准备收尾休息了',
    color: DOLL_LIGHT_COLORS.presleep,
  },
  sleep: {
    label: '入睡',
    hint: '心口微弱余烬陪伴',
    color: DOLL_LIGHT_COLORS.sleep,
  },
  home: {
    label: '在家',
    hint: '安心在家陪着你',
    color: DOLL_LIGHT_COLORS.home,
  },
  lost: {
    label: '失联',
    hint: '暂无实时状态同步',
    color: DOLL_LIGHT_COLORS.lost,
  },
  idle: {
    label: '待配对',
    hint: '配对后解锁双向灯语',
    color: DOLL_LIGHT_COLORS.idle,
  },
  dnd: {
    label: '守夜',
    hint: '静默屏蔽灯效与非紧急提醒',
    color: DOLL_LIGHT_COLORS.dnd,
  },
};

export interface PartnerLampDisplay {
  dotState: DollLightState;
  label: string;
}

/**
 * AUDIT-01 (#60): home TA lamp display. Until a real partner-state source is
 * wired (#18), `partnerStateKnown` stays false and the lamp must read
 * 待同步 (paired) / 待配对 (guest, unpaired) on the warm idle dot — never the
 * 失联 grey, which falsely implies the partner went offline. Once a real
 * state is reported it renders faithfully, including a genuine 失联.
 */
export function resolvePartnerLamp(
  tier: AccessTier,
  partnerState: DollLightState,
  partnerStateKnown: boolean,
): PartnerLampDisplay {
  if (tier !== 'paired') {
    return { dotState: 'idle', label: 'TA · 待配对' };
  }
  if (!partnerStateKnown) {
    return { dotState: 'idle', label: 'TA · 待同步' };
  }
  return { dotState: partnerState, label: `TA · ${DOLL_LIGHT_META[partnerState].label}` };
}

export function clampBrightnessPercent(percent: number): number {
  return Math.max(DOLL_MIN_BRIGHTNESS, Math.min(DOLL_MAX_BRIGHTNESS, Math.round(percent)));
}

/**
 * Returns opacity in `[0.2, 1]` during an 8-second double-pulse "miss" event,
 * or `null` outside the `[0, 8000)` window so callers fall back to the global 4s clock.
 */
export function computeMissDoublePulseOpacity(elapsedMs: number): number | null {
  if (elapsedMs < 0 || elapsedMs >= DOLL_MISS_PULSE_WINDOW_MS) {
    return null;
  }
  const cycleMs = elapsedMs % 4000;
  const peakA = Math.exp(-Math.pow((cycleMs - 450) / 260, 2));
  const peakB = Math.exp(-Math.pow((cycleMs - 1750) / 260, 2));
  const envelope = Math.max(peakA, peakB);
  return 0.2 + 0.8 * envelope;
}

export function shouldSuppressNonUrgentAlert(
  dndEnabled: boolean,
  state: DollLightState,
): boolean {
  return dndEnabled || state === 'dnd';
}

/**
 * 八态性质（旧版口径，Williams 定版）：
 * state=真状态（可选并保持选中）；event=想念事件（点按发事件、不保持选中、
 * 双脉后融回原状态、守夜中寄存不呈现）；system=失联/待配对（系统态，不可选）；
 * override=守夜覆盖开关（纯覆盖，不改底层真状态）。
 */
export type DollLightKind = 'state' | 'event' | 'system' | 'override';

export const DOLL_LIGHT_KIND: Record<DollLightState, DollLightKind> = {
  home: 'state',
  out: 'state',
  presleep: 'state',
  sleep: 'state',
  miss: 'event',
  lost: 'system',
  idle: 'system',
  dnd: 'override',
};

/** 卡片是否可点：真状态/想念事件/守夜开关可点，失联/待配对不可选。 */
export function isDollLightPressable(state: DollLightState): boolean {
  return DOLL_LIGHT_KIND[state] !== 'system';
}

export interface DollLightSelectionState {
  /** 底层真状态；无真状态时为系统态 idle（不假装在家）。 */
  myState: DollLightState;
  /** 守夜覆盖开关，与真状态相互独立。 */
  dndEnabled: boolean;
  /** 想念双脉呈现中（事件层，不写进 myState）。 */
  missPulseActive: boolean;
  /** 守夜中寄存的想念：关守夜后补呈现一次双脉（多次寄存合并为一次）。 */
  missPending: boolean;
}

export type DollLightSelectionAction =
  | { type: 'press'; state: DollLightState }
  | { type: 'setDnd'; enabled: boolean }
  | { type: 'missPulseFinished' };

export function reduceDollLightSelection(
  selection: DollLightSelectionState,
  action: DollLightSelectionAction,
): DollLightSelectionState {
  switch (action.type) {
    case 'missPulseFinished':
      return selection.missPulseActive ? { ...selection, missPulseActive: false } : selection;
    case 'setDnd':
      // 纯覆盖：只切开关，不动底层真状态；开启时结束想念呈现，
      // 关闭时补呈现守夜期间寄存的想念（合并为一次双脉，随后融回真状态）。
      if (action.enabled) {
        return { ...selection, dndEnabled: true, missPulseActive: false };
      }
      return {
        ...selection,
        dndEnabled: false,
        missPending: false,
        missPulseActive: selection.missPending ? true : selection.missPulseActive,
      };
    case 'press': {
      const kind = DOLL_LIGHT_KIND[action.state];
      if (kind === 'system') {
        return selection;
      }
      if (kind === 'event') {
        // 想念是事件：不写真状态、不保持选中；守夜中寄存（多次合并为
        // 一次），关守夜后补呈现双脉；非守夜立即呈现。
        return selection.dndEnabled
          ? { ...selection, missPending: true }
          : { ...selection, missPulseActive: true };
      }
      if (kind === 'override') {
        return reduceDollLightSelection(selection, {
          type: 'setDnd',
          enabled: !selection.dndEnabled,
        });
      }
      // 真状态：只改底层状态，守夜覆盖保持，结束进行中的想念双脉。
      return { ...selection, myState: action.state, missPulseActive: false };
    }
  }
}

/**
 * 卡片选中高亮：想念永不保持选中；守夜开启时只亮守夜卡；
 * 系统态仅在它就是当前派生态（如无真状态的 idle）时呈现高亮，仍不可点选。
 */
export function isDollLightCardSelected(
  state: DollLightState,
  selection: DollLightSelectionState,
): boolean {
  if (state === 'miss') {
    return false;
  }
  if (selection.dndEnabled) {
    return state === 'dnd';
  }
  return state !== 'dnd' && selection.myState === state;
}
