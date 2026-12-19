import {
  BOTTOM_PADDING_RATIO,
  clamp,
  clampFontSize,
  clampWpm,
  computeOverlayPaddings,
  computeScrollDurationSec,
  computeScrollableHeight,
  computeScrollMetrics,
  countScrollWords,
  countWords,
  estimateReadSeconds,
  estimateTextHeight,
  letterSpacingFor,
  FONT_SIZE_DEFAULT,
  FONT_SIZE_MAX,
  FONT_SIZE_MIN,
  lineHeightFor,
  LINE_HEIGHT_RATIO,
  MAX_TICK_DELTA_MS,
  offsetAfter,
  SCROLL_TICK_MS,
  TOP_PADDING_RATIO,
  wpmToPxPerSec,
  WPM_DEFAULT,
  WPM_MAX,
  WPM_MIN,
} from '../engine/scrollEngine';

describe('countWords', () => {
  it('returns 0 for empty or whitespace-only text', () => {
    expect(countWords('')).toBe(0);
    expect(countWords('   \n\t  ')).toBe(0);
  });

  it('counts words separated by any whitespace', () => {
    expect(countWords('Hello')).toBe(1);
    expect(countWords('Hello world')).toBe(2);
    expect(countWords('  one   two\nthree\tfour  ')).toBe(4);
  });
});

describe('countScrollWords', () => {
  it('matches countWords for normal script text', () => {
    expect(countScrollWords('')).toBe(0);
    expect(countScrollWords('   ')).toBe(0);
    expect(countScrollWords('Hello world')).toBe(2);
    expect(countScrollWords('  one   two\nthree\tfour  ')).toBe(4);
    expect(countScrollWords('a'.repeat(20))).toBe(1);
  });

  it('splits very long unbroken tokens into roughly five-character words', () => {
    const hash = 'sha256:' + 'a'.repeat(64);
    expect(countWords(hash)).toBe(1);
    expect(countScrollWords(hash)).toBe(Math.ceil(71 / 5));
    expect(countScrollWords(`start ${hash} end`)).toBe(2 + Math.ceil(71 / 5));
  });
});

describe('clamping helpers', () => {
  it('clamps WPM into range and rounds', () => {
    expect(clampWpm(WPM_MIN - 50)).toBe(WPM_MIN);
    expect(clampWpm(WPM_MAX + 50)).toBe(WPM_MAX);
    expect(clampWpm(137.6)).toBe(138);
    expect(clampWpm(Number.NaN)).toBe(WPM_MIN);
  });

  it('clamps font size into range and rounds', () => {
    expect(clampFontSize(1)).toBe(FONT_SIZE_MIN);
    expect(clampFontSize(500)).toBe(FONT_SIZE_MAX);
    expect(clampFontSize(33.4)).toBe(33);
  });

  it('handles inverted ranges gracefully with clamp', () => {
    expect(clamp(5, 0, 10)).toBe(5);
    expect(clamp(Number.NaN, 2, 10)).toBe(2);
    expect(clamp(12, 0, 10)).toBe(10);
  });

  it('exposes sane defaults inside their ranges', () => {
    expect(WPM_DEFAULT).toBeGreaterThanOrEqual(WPM_MIN);
    expect(WPM_DEFAULT).toBeLessThanOrEqual(WPM_MAX);
    expect(FONT_SIZE_DEFAULT).toBeGreaterThanOrEqual(FONT_SIZE_MIN);
    expect(FONT_SIZE_DEFAULT).toBeLessThanOrEqual(FONT_SIZE_MAX);
  });
});

describe('lineHeightFor', () => {
  it('scales line height with font size', () => {
    expect(lineHeightFor(36)).toBe(Math.round(36 * LINE_HEIGHT_RATIO));
    expect(lineHeightFor(36)).toBeGreaterThan(36);
  });
});

describe('overlay paddings and scrollable distance', () => {
  it('derives top and bottom padding from the viewport height', () => {
    const paddings = computeOverlayPaddings(400);
    expect(paddings.top).toBe(Math.round(400 * TOP_PADDING_RATIO));
    expect(paddings.bottom).toBe(Math.round(400 * BOTTOM_PADDING_RATIO));
    expect(computeOverlayPaddings(-10)).toEqual({ top: 0, bottom: 0 });
  });

  it('is 0 when the script fits inside the viewport, text and paddings included', () => {
    const viewport = 400;
    const { top, bottom } = computeOverlayPaddings(viewport);
    const fits = viewport - top - bottom;
    expect(computeScrollableHeight(fits - 1, viewport)).toBe(0);
    expect(computeScrollableHeight(fits, viewport)).toBe(0);
    expect(computeScrollableHeight(fits + 1, viewport)).toBe(1);
    expect(computeScrollableHeight(0, 400)).toBe(0);
    expect(computeScrollableHeight(300, 0)).toBe(0);
  });

  it('equals text + padding - viewport for long scripts', () => {
    const viewport = 400;
    const text = 1500;
    const { top, bottom } = computeOverlayPaddings(viewport);
    expect(computeScrollableHeight(text, viewport)).toBe(text + top + bottom - viewport);
  });
});

describe('estimateTextHeight', () => {
  it('returns 0 without script, font size or usable width', () => {
    expect(estimateTextHeight('', 36, 320)).toBe(0);
    expect(estimateTextHeight('   \n ', 36, 320)).toBe(0);
    expect(estimateTextHeight('Some script', 0, 320)).toBe(0);
    expect(estimateTextHeight('Some script', 36, 0)).toBe(0);
  });

  it('counts wrapped lines and blank paragraphs conservatively', () => {
    // 11 px per char at font size 20 (10 px glyph + 1 px letter spacing); 100 px fits 9.
    expect(estimateTextHeight('abcdefghi', 20, 100)).toBe(Math.round(20 * LINE_HEIGHT_RATIO));
    expect(estimateTextHeight('abcdefghij', 20, 100)).toBe(2 * Math.round(20 * LINE_HEIGHT_RATIO));
    expect(estimateTextHeight('one\n\ntwo', 20, 100)).toBe(3 * Math.round(20 * LINE_HEIGHT_RATIO));
  });

  it('spaces letters in proportion to the font size', () => {
    expect(letterSpacingFor(20)).toBe(1);
    expect(letterSpacingFor(36)).toBe(1.8);
  });

  it('gives a long script a positive scroll range even before native layout', () => {
    const estimate = estimateTextHeight('word '.repeat(120), 36, 322);
    expect(computeScrollableHeight(estimate, 380)).toBeGreaterThan(500);
  });
});

describe('WPM to pixel speed', () => {
  it('turns word count and WPM into a duration', () => {
    expect(computeScrollDurationSec(140, 140)).toBe(60);
    expect(computeScrollDurationSec(70, 140)).toBe(30);
    expect(computeScrollDurationSec(0, 140)).toBe(0);
    expect(computeScrollDurationSec(100, 0)).toBe(0);
  });

  it('moves the whole scrollable distance in exactly the reading duration', () => {
    const speed = wpmToPxPerSec(140, 280, 1200);
    const durationSec = computeScrollDurationSec(280, 140);
    expect(durationSec).toBe(120);
    expect(speed * durationSec).toBeCloseTo(1200);
  });

  it('keeps the reading duration independent of font size', () => {
    // A larger font makes the text taller and therefore scrolls faster in
    // pixels, but the time to read the same words at the same WPM is equal.
    const small = computeScrollMetrics(600, 400, 200, 130);
    const large = computeScrollMetrics(1200, 400, 200, 130);
    expect(large.scrollableHeight).toBeGreaterThan(small.scrollableHeight);
    expect(large.pxPerSec).toBeGreaterThan(small.pxPerSec);
    expect(large.durationSec).toBeCloseTo(small.durationSec, 10);
    expect(large.pxPerSec / small.pxPerSec).toBeCloseTo(
      large.scrollableHeight / small.scrollableHeight,
      10,
    );
  });

  it('returns zero speed for degenerate inputs', () => {
    expect(wpmToPxPerSec(0, 100, 500)).toBe(0);
    expect(wpmToPxPerSec(140, 0, 500)).toBe(0);
    expect(wpmToPxPerSec(140, 100, 0)).toBe(0);
  });
});

describe('offsetAfter', () => {
  it('advances by speed times elapsed time', () => {
    expect(offsetAfter(500, 200, 1000)).toBeCloseTo(100);
    expect(offsetAfter(16, 200, 1000)).toBeCloseTo(3.2);
  });

  it('clamps to the maximum offset', () => {
    expect(offsetAfter(10000, 200, 1000)).toBe(1000);
  });

  it('never goes backwards or past zero', () => {
    expect(offsetAfter(-20, 200, 1000)).toBe(0);
    expect(offsetAfter(0, 200, 1000)).toBe(0);
    expect(offsetAfter(500, 0, 1000)).toBe(0);
    expect(offsetAfter(500, 200, -5)).toBe(0);
    expect(offsetAfter(500, 200, 0)).toBe(0);
  });

  it('keeps the tick interval and stall guard consistent', () => {
    expect(SCROLL_TICK_MS).toBeGreaterThan(0);
    expect(SCROLL_TICK_MS).toBeLessThanOrEqual(MAX_TICK_DELTA_MS);
  });
});

describe('estimateReadSeconds', () => {
  it('rounds reading time up to whole seconds', () => {
    expect(estimateReadSeconds(0, 140)).toBe(0);
    expect(estimateReadSeconds(1, 140)).toBe(1);
    expect(estimateReadSeconds(140, 140)).toBe(60);
    expect(estimateReadSeconds(141, 140)).toBe(61);
  });
});
