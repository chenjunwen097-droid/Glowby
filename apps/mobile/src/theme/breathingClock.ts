import { useEffect, useState } from 'react';
import { BREATHING_CLOCK, DOLL_LIGHT_COLORS, type DollLightState } from './tokens';

export interface BreathingClockOptions {
  periodMs?: number;
  minOpacity?: number;
  gamma?: number;
}

export interface DollLightVisual {
  state: DollLightState;
  color: string;
  isOutlineOnly: boolean;
  shouldPulse: boolean;
  isMissBurst: boolean;
}

export interface DollLightVisualOptions {
  dndEnabled?: boolean;
}

/**
 * Computes the synchronized global breathing opacity at `nowMs`
 * using a 4s period, 0.15 floor, and `u^2.2` curve (`spec.md` §1.3).
 */
export function computeBreathingOpacity(
  nowMs: number,
  options: BreathingClockOptions = {},
): number {
  const periodMs = options.periodMs ?? BREATHING_CLOCK.periodMs;
  const minOpacity = options.minOpacity ?? BREATHING_CLOCK.minOpacity;
  const gamma = options.gamma ?? BREATHING_CLOCK.gamma;

  const wrappedMs = ((nowMs % periodMs) + periodMs) % periodMs;
  const phase = wrappedMs / periodMs;
  const u = 0.5 - 0.5 * Math.cos(phase * 2 * Math.PI);
  return minOpacity + (1 - minOpacity) * Math.pow(u, gamma);
}

/**
 * Maps a `DollLightState` (and optional `dndEnabled` override) to its
 * canonical color and pulsing behavior.
 */
export function getDollLightVisual(
  state: DollLightState,
  options: DollLightVisualOptions = {},
): DollLightVisual {
  const effectiveState: DollLightState = options.dndEnabled ? 'dnd' : state;
  const isOutlineOnly = effectiveState === 'dnd';
  // 旧版口径：除守夜全黑外都参与统一呼吸（含失联散点/待配对），
  // 范围差异由光晕范围表达，不靠停呼吸。
  const shouldPulse = effectiveState !== 'dnd';

  return {
    state: effectiveState,
    color: DOLL_LIGHT_COLORS[effectiveState],
    isOutlineOnly,
    shouldPulse,
    isMissBurst: effectiveState === 'miss',
  };
}

const listeners = new Set<() => void>();
let currentOpacity = computeBreathingOpacity(Date.now());
let rafId: number | null = null;
let intervalId: ReturnType<typeof setInterval> | null = null;

function notifyAll() {
  currentOpacity = computeBreathingOpacity(Date.now());
  listeners.forEach((listener) => {
    listener();
  });
}

function startSharedClock() {
  if (rafId !== null || intervalId !== null) {
    return;
  }
  if (typeof globalThis.requestAnimationFrame === 'function') {
    const tick = () => {
      if (listeners.size === 0) {
        rafId = null;
        return;
      }
      notifyAll();
      rafId = globalThis.requestAnimationFrame(tick);
    };
    rafId = globalThis.requestAnimationFrame(tick);
  } else {
    intervalId = setInterval(notifyAll, 33);
  }
}

function stopSharedClockIfIdle() {
  if (listeners.size > 0) {
    return;
  }
  if (rafId !== null && typeof globalThis.cancelAnimationFrame === 'function') {
    globalThis.cancelAnimationFrame(rafId);
    rafId = null;
  }
  if (intervalId !== null) {
    clearInterval(intervalId);
    intervalId = null;
  }
}

/**
 * Subscribes a component to the single global breathing clock so all
 * `DollGlowDot` indicators and hero accents pulse in phase.
 */
export function useBreathingOpacity(): number {
  const [opacity, setOpacity] = useState<number>(() => currentOpacity);

  useEffect(() => {
    const handleUpdate = () => {
      setOpacity(currentOpacity);
    };
    listeners.add(handleUpdate);
    startSharedClock();
    return () => {
      listeners.delete(handleUpdate);
      stopSharedClockIfIdle();
    };
  }, []);

  return opacity;
}
