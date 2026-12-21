/**
 * Camera level: how far the phone is rolled away from straight, worked out
 * from gravity as the accelerometer reports it (in g).
 *
 * Phones disagree on the sign: Android reports the push-back from gravity
 * (y ≈ +1 when upright), iOS reports gravity itself (y ≈ −1). Both are the
 * same vector turned half a circle, so the angle is folded into −90…90°,
 * which makes the result the same on either.
 *
 * The result is positive when the phone is turned clockwise (its top leaning
 * right, seen from the front).
 */

/** Within this many degrees the camera counts as level. */
export const LEVEL_TOLERANCE_DEG = 1;
/**
 * Once level, it stays level until the tilt passes this, so sensor noise
 * right at the edge doesn't make the line flicker green / white.
 */
export const LEVEL_RELEASE_DEG = 1.5;
/** The drawn angle moves in steps of this (fewer redraws, no visible jitter). */
export const LEVEL_STEP_DEG = 0.5;
/**
 * Below this share of gravity in the screen's plane the phone is lying
 * nearly flat, and "tilt" means nothing.
 */
export const LEVEL_MIN_PLANE_G = 0.5;
/** How much of each new reading to take (smooths out hand shake). */
export const LEVEL_SMOOTHING = 0.25;

export function rollFromGravity(x: number, y: number): number | null {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  if (Math.hypot(x, y) < LEVEL_MIN_PLANE_G) return null;
  let degrees = (Math.atan2(x, -y) * 180) / Math.PI;
  if (degrees > 90) degrees -= 180;
  else if (degrees < -90) degrees += 180;
  // Avoid showing "-0°".
  return degrees === 0 ? 0 : degrees;
}

/** Blend a new reading into the running angle. */
export function smoothRoll(previous: number | null, next: number | null): number | null {
  if (next === null) return null;
  if (previous === null) return next;
  // Angles wrap at ±90° (a line turned 180° is the same line): blend the
  // short way round, so a phone near sideways doesn't spin the line.
  let delta = next - previous;
  if (delta > 90) delta -= 180;
  else if (delta < -90) delta += 180;
  let blended = previous + delta * LEVEL_SMOOTHING;
  if (blended > 90) blended -= 180;
  else if (blended < -90) blended += 180;
  return blended;
}

export function isLevel(roll: number, wasLevel = false): boolean {
  return Math.abs(roll) <= (wasLevel ? LEVEL_RELEASE_DEG : LEVEL_TOLERANCE_DEG);
}

export interface LevelReading {
  /** Drawn angle in degrees: 0 when level, else in LEVEL_STEP_DEG steps. */
  roll: number;
  level: boolean;
}

/** What the screen draws for a smoothed angle, given whether it was level. */
export function levelReading(roll: number, wasLevel: boolean): LevelReading {
  const level = isLevel(roll, wasLevel);
  if (level) return { roll: 0, level };
  const stepped = Math.round(roll / LEVEL_STEP_DEG) * LEVEL_STEP_DEG;
  return { roll: stepped === 0 ? 0 : stepped, level };
}

/** The angle as shown on screen: whole degrees, no sign (the line shows which way). */
export function formatRoll(roll: number): string {
  return `${Math.round(Math.abs(roll))}°`;
}
