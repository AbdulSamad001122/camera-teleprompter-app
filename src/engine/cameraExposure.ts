/**
 * Camera brightness (exposure compensation) and face-priority metering.
 *
 * Auto-exposure averages the whole picture, so a bright wall behind you makes
 * your face come out dark. Phone camera apps meter on the face instead; the
 * app does the same by metering on the face guide's position (centre, a bit
 * above the middle), and offers a brightness setting in EV stops on top.
 */

export const BRIGHTNESS_MIN = -2;
export const BRIGHTNESS_MAX = 2;
export const BRIGHTNESS_STEP = 0.5;
export const BRIGHTNESS_DEFAULT = 0;

/** Where the face sits on screen, as a fraction of the view (matches CenterGuide). */
export const FACE_METERING_POINT = { x: 0.5, y: 0.47 } as const;

/** Clamp to the allowed range and snap to the step so float drift never shows. */
export function clampBrightness(value: number): number {
  if (!Number.isFinite(value)) return BRIGHTNESS_DEFAULT;
  const snapped = Math.round(value / BRIGHTNESS_STEP) * BRIGHTNESS_STEP;
  return Math.min(BRIGHTNESS_MAX, Math.max(BRIGHTNESS_MIN, snapped));
}

/** "0", "+0.5", "−1" (with a real minus sign). */
export function formatBrightness(value: number): string {
  const v = clampBrightness(value);
  if (v === 0) return '0';
  const text = Number.isInteger(v) ? String(Math.abs(v)) : Math.abs(v).toFixed(1);
  return `${v > 0 ? '+' : '−'}${text}`;
}

export interface ExposureCapabilities {
  readonly supportsExposureBias: boolean;
  readonly minExposureBias: number;
  readonly maxExposureBias: number;
}

/**
 * The exposure bias to send to the camera, limited to what the device
 * supports; undefined when it can't adjust exposure at all.
 */
export function resolveExposureBias(
  brightness: number,
  device: ExposureCapabilities | undefined,
): number | undefined {
  if (!device?.supportsExposureBias) return undefined;
  const { minExposureBias: min, maxExposureBias: max } = device;
  if (!Number.isFinite(min) || !Number.isFinite(max) || min > max) return undefined;
  return Math.min(max, Math.max(min, clampBrightness(brightness)));
}
