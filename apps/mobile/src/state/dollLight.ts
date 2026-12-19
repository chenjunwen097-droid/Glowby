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
