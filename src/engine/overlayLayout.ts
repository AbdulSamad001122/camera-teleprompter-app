/**
 * Size of the script card, saved as a share (0-1) of the space the card can
 * use, so a height chosen on one screen size looks the same on another.
 */
export const OVERLAY_SIZE_DEFAULT = 0.38;
export const OVERLAY_SIZE_MIN = 0.1;
export const OVERLAY_SIZE_MAX = 1;
/** The card never gets shorter than this (px), so a few lines always show. */
export const OVERLAY_MIN_HEIGHT = 120;

export function clampOverlaySize(size: number): number {
  if (!Number.isFinite(size)) return OVERLAY_SIZE_DEFAULT;
  return Math.min(Math.max(size, OVERLAY_SIZE_MIN), OVERLAY_SIZE_MAX);
}

/** Smallest card height (px) for the space available. */
export function minOverlayHeight(space: number): number {
  return Math.max(0, Math.min(OVERLAY_MIN_HEIGHT, space));
}

/**
 * Card height (px) for the space available and the saved size: never shorter
 * than OVERLAY_MIN_HEIGHT and never taller than the space itself.
 */
export function overlayHeightFor(space: number, size: number = OVERLAY_SIZE_DEFAULT): number {
  if (space <= 0) return 0;
  const preferred = Math.round(space * clampOverlaySize(size));
  return Math.min(Math.max(preferred, minOverlayHeight(space)), Math.round(space));
}
