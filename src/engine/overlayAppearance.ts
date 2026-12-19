/**
 * Colours and opacity of the script overlay. Colours are stored as `#RRGGBB`
 * and combined with the opacity at render time.
 */

export interface ColorSwatch {
  name: string;
  /** `#RRGGBB`. (Not called `value`: Reanimated's Babel plugin treats `x.value` in a style as a shared value.) */
  hex: string;
}

export const OVERLAY_COLOR_DEFAULT = '#08090E';
export const OVERLAY_OPACITY_DEFAULT = 0.68;
export const TEXT_COLOR_DEFAULT = '#FFFFFF';

export const OVERLAY_OPACITY_MIN = 0;
export const OVERLAY_OPACITY_MAX = 1;
/** One tap on − / + changes the opacity by 10%. */
export const OVERLAY_OPACITY_STEP = 0.1;

export const OVERLAY_COLOR_SWATCHES: readonly ColorSwatch[] = [
  { name: 'Black', hex: OVERLAY_COLOR_DEFAULT },
  { name: 'Grey', hex: '#3A3A3C' },
  { name: 'Slate', hex: '#1F2937' },
  { name: 'Navy', hex: '#0B1F3A' },
  { name: 'Forest', hex: '#12301F' },
  { name: 'Wine', hex: '#3A0B16' },
  { name: 'White', hex: '#FFFFFF' },
];

export const TEXT_COLOR_SWATCHES: readonly ColorSwatch[] = [
  { name: 'White', hex: TEXT_COLOR_DEFAULT },
  { name: 'Yellow', hex: '#FFE066' },
  { name: 'Mint', hex: '#7CF4C4' },
  { name: 'Sky', hex: '#8AD8FF' },
  { name: 'Pink', hex: '#FFB3C7' },
  { name: 'Black', hex: '#111111' },
];

const HEX_COLOR = /^#[0-9A-Fa-f]{6}$/;

export function isHexColor(value: unknown): value is string {
  return typeof value === 'string' && HEX_COLOR.test(value);
}

/** Round to one decimal (the step size) and keep within 0–1. */
export function clampOverlayOpacity(value: number): number {
  if (!Number.isFinite(value)) return OVERLAY_OPACITY_DEFAULT;
  const clamped = Math.min(OVERLAY_OPACITY_MAX, Math.max(OVERLAY_OPACITY_MIN, value));
  return Math.round(clamped * 100) / 100;
}

function channels(hex: string): [number, number, number] {
  const value = isHexColor(hex) ? hex : OVERLAY_COLOR_DEFAULT;
  return [
    parseInt(value.slice(1, 3), 16),
    parseInt(value.slice(3, 5), 16),
    parseInt(value.slice(5, 7), 16),
  ];
}

/** `#RRGGBB` + alpha → `rgba(r, g, b, a)`. */
export function hexToRgba(hex: string, alpha: number): string {
  const [r, g, b] = channels(hex);
  const a = Math.round(Math.min(1, Math.max(0, alpha)) * 1000) / 1000;
  return `rgba(${r}, ${g}, ${b}, ${a})`;
}

/** Relative luminance (0 = black, 1 = white). */
export function luminance(hex: string): number {
  const [r, g, b] = channels(hex).map((channel) => {
    const c = channel / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function isLightColor(hex: string): boolean {
  return luminance(hex) > 0.4;
}

export interface OverlayPalette {
  background: string;
  /** Solid-ish edge colour for the top/bottom fades. */
  fadeEdge: string;
  /** The same colour fully transparent, for the other end of the fades. */
  fadeClear: string;
  text: string;
  /** Shadow behind the text, contrasting with the text colour. */
  textShadow: string;
  /** Colour for the grabber and the empty-state hints. */
  muted: string;
}

export function overlayPalette(
  overlayColor: string,
  overlayOpacity: number,
  textColor: string,
): OverlayPalette {
  const opacity = clampOverlayOpacity(overlayOpacity);
  const text = isHexColor(textColor) ? textColor : TEXT_COLOR_DEFAULT;
  const lightText = isLightColor(text);
  return {
    background: hexToRgba(overlayColor, opacity),
    // The fades only make sense on a visible card; scale them with opacity.
    fadeEdge: hexToRgba(overlayColor, Math.min(1, opacity * 1.4)),
    fadeClear: hexToRgba(overlayColor, 0),
    text,
    textShadow: lightText ? 'rgba(0, 0, 0, 0.85)' : 'rgba(255, 255, 255, 0.6)',
    muted: hexToRgba(text, 0.72),
  };
}
