/**
 * Darkroom negative lift-to-warm-light gesture math.
 *
 * Dragging the film frame upward reveals the positive image: the negative
 * layer fades out, the positive layer fades in and the warm lamp halo
 * grows, all driven by one reveal progress value. Releasing past the snap
 * threshold holds the frame up to the light; releasing earlier lets it
 * settle back into the dark.
 */

/** Maximum upward travel of the film frame, in dp. */
export const DARKROOM_LIFT_MAX_PX = 110;

/** Upward travel at which the positive is fully revealed, in dp. */
export const DARKROOM_REVEAL_FULL_PX = 88;

/** Resting lift after a drag snaps up to the light, in dp. */
export const DARKROOM_SNAP_LIFT_Y = -76;

/** Resting lift after the toggle button holds the frame to the light, in dp. */
export const DARKROOM_TOGGLE_LIFT_Y = -56;

/** Clamps a pan translation to upward-only frame travel. */
export function clampDarkroomLiftY(translationY: number): number {
  'worklet';
  return Math.max(-DARKROOM_LIFT_MAX_PX, Math.min(0, translationY));
}

/** Reveal progress (0 = negative, 1 = positive) for a clamped lift. */
export function darkroomRevealForLift(liftY: number): number {
  'worklet';
  return Math.min(1, Math.max(0, -liftY / DARKROOM_REVEAL_FULL_PX));
}

/** Whether the frame counts as held to the warm light at this reveal. */
export function isHeldToWarmLight(reveal: number): boolean {
  'worklet';
  return reveal > 0.65;
}

/** Whether releasing the drag should snap the frame up to the light. */
export function shouldSnapToWarmLight(reveal: number): boolean {
  'worklet';
  return reveal > 0.55;
}
