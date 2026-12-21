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
 *
 * Kept small on purpose: every pixel spent on padding is a pixel that cannot
 * show script text, and a teleprompter needs several lines of look-ahead.
 */
export const TOP_PADDING_RATIO = 0.02;
export const BOTTOM_PADDING_RATIO = 0.26;

/**
 * A tick that arrives later than this is treated as a stall (the JS thread was
 * busy, or the app was backgrounded) and is capped, so the script never jumps
 * ahead of the reader.
 */
export const MAX_TICK_DELTA_MS = 250;

/** How often the scroll offset is recomputed while a take is running. */
export const SCROLL_TICK_MS = 32;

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

/**
 * Words used only for pacing (WPM -> scroll speed). Normal words count as one
 * each; a very long unbroken token (URL, hash, code identifier) is counted as
 * roughly five characters per word so it does not get treated as a single
 * word and fly past in a fraction of a second.
 */
export const LONG_TOKEN_CHARS = 20;
const CHARS_PER_WORD = 5;

export function countScrollWords(text: string): number {
  const trimmed = text.trim();
  if (trimmed.length === 0) return 0;
  return trimmed.split(/\s+/).reduce((total, token) => {
    if (token.length <= LONG_TOKEN_CHARS) return total + 1;
    return total + Math.ceil(token.length / CHARS_PER_WORD);
  }, 0);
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

/** Extra space between letters, as a share of the font size, so large script text reads easily. */
export const LETTER_SPACING_RATIO = 0.05;

export function letterSpacingFor(fontSize: number): number {
  return Math.round(fontSize * LETTER_SPACING_RATIO * 10) / 10;
}

/**
 * Approximate rendered height of the script, used only when native layout
 * measurement has not reported a height yet (for example if a layout event is
 * dropped). It deliberately errs on the tall side: a slightly long scroll is
 * harmless, a zero-length scroll is not.
 */
export function estimateTextHeight(script: string, fontSize: number, contentWidth: number): number {
  const trimmed = script.trim();
  if (trimmed.length === 0 || fontSize <= 0 || contentWidth <= 0) return 0;
  const charsPerLine = Math.max(
    1,
    Math.floor(contentWidth / (fontSize * (0.5 + LETTER_SPACING_RATIO))),
  );
  let lines = 0;
  for (const paragraph of trimmed.split(/\r?\n/)) {
    const length = paragraph.trim().length;
    lines += length === 0 ? 1 : Math.max(1, Math.ceil(length / charsPerLine));
  }
  return Math.max(1, lines) * lineHeightFor(fontSize);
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
 * Offset (px) for a take that has been running `elapsedMs`, derived from the
 * wall clock rather than accumulated per tick, so a dropped or late tick can
 * never make the scroll drift or stall.
 */
export function offsetAfter(elapsedMs: number, pxPerSec: number, maxOffset: number): number {
  const safeMax = Math.max(0, maxOffset);
  if (pxPerSec <= 0 || elapsedMs <= 0 || safeMax <= 0) return 0;
  return clamp((pxPerSec * elapsedMs) / 1000, 0, safeMax);
}

/** Rounded-up reading time in whole seconds, for UI estimates. */
export function estimateReadSeconds(wordCount: number, wpm: number): number {
  const exact = computeScrollDurationSec(wordCount, wpm);
  return exact > 0 ? Math.ceil(exact) : 0;
}
