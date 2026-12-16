/**
 * Pure teleprompter scroll maths.
 *
 * Speed is expressed in words per minute (WPM) so it stays independent of
 * font size: a larger font produces a taller scrollable distance, and the
 * pixel speed scales up with it to keep the same reading pace.
 */

export const WPM_MIN = 60;
export const WPM_MAX = 240;
export const WPM_STEP = 5;
export const WPM_DEFAULT = 140;

export const FONT_SIZE_MIN = 22;
export const FONT_SIZE_MAX = 60;
export const FONT_SIZE_DEFAULT = 36;

/** Line height as a multiple of the font size. */
export const LINE_HEIGHT_RATIO = 1.36;

/**
 * Empty space kept above the first line (leading) and below the last line
 * (tail), expressed as a fraction of the overlay viewport height. The tail
 * lets the final sentence scroll up to the natural reading position.
 */
export const TOP_PADDING_RATIO = 0.22;
export const BOTTOM_PADDING_RATIO = 0.55;

/**
 * Frames with a longer gap than this are treated as a stall (e.g. the app
 * was backgrounded) and skipped, so the script never jumps ahead.
 */
export const MAX_FRAME_DELTA_SECONDS = 0.25;

export function clamp(value: number, min: number, max: number): number {
  if (Number.isNaN(value)) return min;
  return Math.min(Math.max(value, min), max);
}

export function clampWpm(value: number): number {
  return Math.round(clamp(value, WPM_MIN, WPM_MAX));
}

export function clampFontSize(value: number): number {
  return Math.round(clamp(value, FONT_SIZE_MIN, FONT_SIZE_MAX));
}

export function countWords(text: string): number {
  const trimmed = text.trim();
  if (trimmed.length === 0) return 0;
  return trimmed.split(/\s+/).length;
}

export function lineHeightFor(fontSize: number): number {
  return Math.round(fontSize * LINE_HEIGHT_RATIO);
}

export interface OverlayPaddings {
  top: number;
  bottom: number;
}

export function computeOverlayPaddings(viewportHeight: number): OverlayPaddings {
  const safeHeight = Math.max(0, viewportHeight);
  return {
    top: Math.round(safeHeight * TOP_PADDING_RATIO),
    bottom: Math.round(safeHeight * BOTTOM_PADDING_RATIO),
  };
}

/**
 * How far (in px) the text can travel before the last line has rolled past
 * the reading position. Returns 0 when the whole script already fits.
 */
export function computeScrollableHeight(textHeight: number, viewportHeight: number): number {
  if (textHeight <= 0 || viewportHeight <= 0) return 0;
  const { top, bottom } = computeOverlayPaddings(viewportHeight);
  return Math.max(0, textHeight + top + bottom - viewportHeight);
}

/** Seconds needed to read `wordCount` words at `wpm`. */
export function computeScrollDurationSec(wordCount: number, wpm: number): number {
  if (wordCount <= 0 || wpm <= 0) return 0;
  return (wordCount / wpm) * 60;
}

/**
 * Pixel speed that moves `scrollableHeight` px in exactly the time it takes
 * to speak `wordCount` words at `wpm`. This is what makes WPM font-size
 * independent.
 */
export function wpmToPxPerSec(wpm: number, wordCount: number, scrollableHeight: number): number {
  if (wpm <= 0 || wordCount <= 0 || scrollableHeight <= 0) return 0;
  const durationSec = computeScrollDurationSec(wordCount, wpm);
  if (durationSec <= 0) return 0;
  return scrollableHeight / durationSec;
}

export interface ScrollMetrics {
  scrollableHeight: number;
  durationSec: number;
  pxPerSec: number;
}

export function computeScrollMetrics(
  textHeight: number,
  viewportHeight: number,
  wordCount: number,
  wpm: number,
): ScrollMetrics {
  const scrollableHeight = computeScrollableHeight(textHeight, viewportHeight);
  return {
    scrollableHeight,
    durationSec: computeScrollDurationSec(wordCount, wpm),
    pxPerSec: wpmToPxPerSec(wpm, wordCount, scrollableHeight),
  };
}

/**
 * Advance the scroll offset by one frame. Mirrors the arithmetic used inside
 * the UI-thread frame callback.
 */
export function advanceOffset(
  current: number,
  pxPerSec: number,
  deltaSeconds: number,
  maxOffset: number,
): number {
  const safeMax = Math.max(0, maxOffset);
  const safeCurrent = clamp(current, 0, safeMax);
  if (pxPerSec <= 0 || deltaSeconds <= 0 || safeMax <= 0) return safeCurrent;
  return Math.min(safeCurrent + pxPerSec * deltaSeconds, safeMax);
}

/** Rounded-up reading time in whole seconds, for UI estimates. */
export function estimateReadSeconds(wordCount: number, wpm: number): number {
  const exact = computeScrollDurationSec(wordCount, wpm);
  return exact > 0 ? Math.ceil(exact) : 0;
}
