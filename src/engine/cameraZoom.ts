/**
 * Framing zoom. The TECNO camera app records its front video about 1.27×
 * tighter than the raw sensor view, so faces fill more of the frame; the app
 * matches that by default and lets you change it in Settings.
 */

export const ZOOM_MIN = 1;
export const ZOOM_MAX = 2;
export const ZOOM_STEP = 0.1;
export const ZOOM_DEFAULT = 1.3;

/** Clamp to 1.0×–2.0× and snap to 0.1 so float drift never shows. */
export function clampZoom(value: number): number {
  if (!Number.isFinite(value)) return ZOOM_DEFAULT;
  const snapped = Math.round(value / ZOOM_STEP) / Math.round(1 / ZOOM_STEP);
  return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, snapped));
}

/** "1.3×" */
export function formatZoom(value: number): string {
  return `${clampZoom(value).toFixed(1)}×`;
}

export interface ZoomCapabilities {
  readonly minZoom: number;
  readonly maxZoom: number;
}

/** The zoom to send to the camera, limited to the device's range. */
export function resolveZoom(
  zoom: number,
  device: ZoomCapabilities | undefined,
): number | undefined {
  if (!device) return undefined;
  const { minZoom: min, maxZoom: max } = device;
  if (!Number.isFinite(min) || !Number.isFinite(max) || min > max) return undefined;
  return Math.min(max, Math.max(min, clampZoom(zoom)));
}
