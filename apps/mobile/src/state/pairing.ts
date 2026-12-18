import type { UnbindCooldownState } from '../contracts/api';

export const COOLDOWN_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

export function initiateUnbind(
  initiatedByUserId: string,
  nowMs: number = Date.now(),
): UnbindCooldownState {
  return {
    status: 'cooling_down',
    unlinkedAt: new Date(nowMs).toISOString(),
    purgeAfterAt: new Date(nowMs + COOLDOWN_DAYS * DAY_MS).toISOString(),
    initiatedByUserId,
  };
}

export function cancelUnbind(
  cooldown: UnbindCooldownState,
  consent: { myConsent: boolean; partnerConsent: boolean },
): UnbindCooldownState {
  if (cooldown.status !== 'cooling_down') {
    return cooldown;
  }
  if (!consent.myConsent || !consent.partnerConsent) {
    return cooldown;
  }
  return {
    status: 'active',
    unlinkedAt: null,
    purgeAfterAt: null,
    initiatedByUserId: null,
  };
}

export function releaseCooldownEarly(
  cooldown: UnbindCooldownState,
  confirmed: boolean,
): UnbindCooldownState {
  if (cooldown.status !== 'cooling_down' || !confirmed) {
    return cooldown;
  }
  return {
    ...cooldown,
    status: 'released',
  };
}

export function canBindNewPartner(cooldown: UnbindCooldownState | null): {
  allowed: boolean;
  requiresEarlyRelease: boolean;
} {
  if (!cooldown || cooldown.status === 'released') {
    return { allowed: true, requiresEarlyRelease: false };
  }
  if (cooldown.status === 'cooling_down') {
    return { allowed: false, requiresEarlyRelease: true };
  }
  return { allowed: false, requiresEarlyRelease: false };
}

export function getCooldownRemainingDays(
  cooldown: UnbindCooldownState,
  nowMs: number = Date.now(),
): number {
  if (cooldown.status !== 'cooling_down' || !cooldown.purgeAfterAt) {
    return 0;
  }
  const purgeMs = Date.parse(cooldown.purgeAfterAt);
  if (Number.isNaN(purgeMs) || purgeMs <= nowMs) {
    return 0;
  }
  return Math.ceil((purgeMs - nowMs) / DAY_MS);
}
