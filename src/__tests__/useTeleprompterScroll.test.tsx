import { act, renderHook } from '@testing-library/react-native';

import { SCROLL_TICK_MS, wpmToPxPerSec } from '../engine/scrollEngine';
import {
  useTeleprompterScroll,
  type TeleprompterScrollOptions,
} from '../hooks/useTeleprompterScroll';

/** Each 32 ms tick moves the text `pxPerSec * SCROLL_TICK_MS / 1000` px. */
function tickDistance(pxPerSec: number): number {
  return (pxPerSec * SCROLL_TICK_MS) / 1000;
}

function makeProps(overrides: Partial<TeleprompterScrollOptions> = {}): TeleprompterScrollOptions {
  return {
    wordCount: 100, // 50 seconds at 120 WPM
    wpm: 120,
    scrollableHeight: 600, // 12 px/s -> 0.384 px per tick
    isActive: true,
    isPaused: false,
    onFinished: jest.fn(),
    ...overrides,
  };
}

async function ticks(count: number): Promise<void> {
  await act(async () => {
    jest.advanceTimersByTime(SCROLL_TICK_MS * count);
  });
}

function offsetOf(result: { current: { offset: number } }): number {
  return result.current.offset;
}

describe('useTeleprompterScroll', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('moves at the pixel speed derived from WPM, word count and scrollable height', async () => {
    // 100 words at 120 WPM = 50 s; 600 px / 50 s = 12 px/s.
    expect(wpmToPxPerSec(120, 100, 600)).toBe(12);

    const props = makeProps();
    const { result } = await renderHook(useTeleprompterScroll, {
      initialProps: props,
    });

    await ticks(10); // 0.32 s -> 3.84 px
    expect(offsetOf(result)).toBeCloseTo(10 * tickDistance(12), 5);
    await ticks(15); // 0.8 s total -> 9.6 px
    expect(offsetOf(result)).toBeCloseTo(25 * tickDistance(12), 5);
    expect(offsetOf(result)).toBeCloseTo(9.6, 5);
  });

  it('moves the text while active, and returns to the top when inactive', async () => {
    const props = makeProps({ isActive: false });
    const { result, rerender } = await renderHook(useTeleprompterScroll, {
      initialProps: props,
    });

    await ticks(20);
    expect(offsetOf(result)).toBeCloseTo(0, 5);

    await rerender({ ...props, isActive: true });
    await ticks(15); // 0.48 s -> 5.76 px
    expect(offsetOf(result)).toBeCloseTo(15 * tickDistance(12), 5);

    // Turning the take off stops the timer and puts the script back on top.
    await rerender({ ...props, isActive: false });
    expect(offsetOf(result)).toBe(0);
    await ticks(20);
    expect(offsetOf(result)).toBe(0);
  });

  it('freezes while the screen is held and resumes on release', async () => {
    const props = makeProps();
    const { result, rerender } = await renderHook(useTeleprompterScroll, {
      initialProps: props,
    });

    await ticks(5); // 0.16 s -> 1.92 px
    await rerender({ ...props, isPaused: true });
    await ticks(40); // held: no movement
    expect(offsetOf(result)).toBeCloseTo(5 * tickDistance(12), 5);

    await rerender({ ...props, isPaused: false });
    await ticks(5); // +1.92 px, continuing from the same place
    expect(offsetOf(result)).toBeCloseTo(10 * tickDistance(12), 5);
  });

  it('stops at the end, reports it once, and resets for the next take', async () => {
    // 1 word at 60 WPM = 1 s; 10 px in 1 s = 10 px/s -> 0.32 px per tick.
    const onFinished = jest.fn();
    const props = makeProps({
      wordCount: 1,
      wpm: 60,
      scrollableHeight: 10,
      onFinished,
    });
    const { result } = await renderHook(useTeleprompterScroll, {
      initialProps: props,
    });

    await ticks(25); // 0.8 s -> 8 px
    expect(offsetOf(result)).toBeCloseTo(8, 5);
    expect(result.current.reachedEnd).toBe(false);
    expect(onFinished).not.toHaveBeenCalled();

    await ticks(8); // 1.056 s -> would be 10.56 px, clamps at the limit
    expect(offsetOf(result)).toBe(10);
    expect(result.current.reachedEnd).toBe(true);
    expect(onFinished).toHaveBeenCalledTimes(1);

    await ticks(30);
    expect(offsetOf(result)).toBe(10);
    expect(onFinished).toHaveBeenCalledTimes(1);

    await act(async () => {
      result.current.reset();
    });
    expect(result.current.reachedEnd).toBe(false);
    expect(offsetOf(result)).toBe(0);

    await ticks(33);
    expect(onFinished).toHaveBeenCalledTimes(2);
    expect(result.current.reachedEnd).toBe(true);
  });

  it('is a no-op when there is nothing to scroll', async () => {
    const onFinished = jest.fn();
    const noWords = makeProps({ wordCount: 0, onFinished });
    const { result, rerender } = await renderHook(useTeleprompterScroll, {
      initialProps: noWords,
    });

    await ticks(40);
    expect(offsetOf(result)).toBeCloseTo(0, 5);
    expect(onFinished).not.toHaveBeenCalled();
    expect(result.current.reachedEnd).toBe(false);

    const noHeight = makeProps({ scrollableHeight: 0, onFinished });
    await rerender(noHeight);
    await ticks(40);
    expect(offsetOf(result)).toBeCloseTo(0, 5);
    expect(onFinished).not.toHaveBeenCalled();
    expect(result.current.reachedEnd).toBe(false);
  });

  it('applies a WPM change from that moment on without re-pricing the distance already read', async () => {
    const props = makeProps();
    const { result, rerender } = await renderHook(useTeleprompterScroll, {
      initialProps: props,
    });

    await ticks(25); // 0.8 s at 12 px/s -> 9.6 px
    expect(offsetOf(result)).toBeCloseTo(9.6, 5);

    // Doubling the WPM mid-take only speeds up what follows: the next 5 ticks
    // (0.16 s) run at 24 px/s, and the 9.6 px already scrolled stays put.
    const faster = { ...props, wpm: 240 };
    await rerender(faster);
    expect(offsetOf(result)).toBeCloseTo(9.6, 5);
    await ticks(5);
    expect(offsetOf(result)).toBeCloseTo(9.6 + 5 * tickDistance(24), 5);

    // Slowing down again slows the pace without jumping backwards.
    const before = offsetOf(result);
    await rerender({ ...faster, wpm: 60 });
    await ticks(5);
    expect(offsetOf(result)).toBeCloseTo(before + 5 * tickDistance(6), 5);
  });

  it('keeps the same relative reading position when the scroll range changes mid-take', async () => {
    const props = makeProps();
    const { result, rerender } = await renderHook(useTeleprompterScroll, {
      initialProps: props,
    });

    await ticks(25); // 9.6 px of a 600 px range (1.6%)
    expect(offsetOf(result)).toBeCloseTo(9.6, 5);

    // A bigger font doubles the scroll range; the offset doubles with it so
    // the same line stays at the reading position.
    await rerender({ ...props, scrollableHeight: 1200 });
    expect(offsetOf(result)).toBeCloseTo(19.2, 5);

    // A smaller font shrinks the range; the offset shrinks proportionally and
    // never ends up past the new end.
    await rerender({ ...props, scrollableHeight: 300 });
    expect(offsetOf(result)).toBeCloseTo(4.8, 5);
    expect(result.current.reachedEnd).toBe(false);
  });

  it('keeps the reading position when the range drops to zero and comes back', async () => {
    const props = makeProps();
    const { result, rerender } = await renderHook(useTeleprompterScroll, {
      initialProps: props,
    });
    await ticks(25); // 9.6 px of 600 px
    expect(offsetOf(result)).toBeCloseTo(9.6, 5);

    // A small font makes the whole script fit: nothing to scroll.
    await rerender({ ...props, scrollableHeight: 0 });
    await ticks(10);

    // Growing the font again restores the same relative position (1.6%).
    await rerender({ ...props, scrollableHeight: 1200 });
    expect(offsetOf(result)).toBeCloseTo(19.2, 5);
    expect(result.current.reachedEnd).toBe(false);
  });

  it('never stalls or jumps when ticks arrive late', async () => {
    const props = makeProps();
    const { result } = await renderHook(useTeleprompterScroll, {
      initialProps: props,
    });

    // A tick arriving 5 s late (the JS thread was busy) is capped at
    // MAX_TICK_DELTA_MS so the script does not leap ahead of the reader.
    await act(async () => {
      jest.setSystemTime(Date.now() + 5000);
      jest.advanceTimersByTime(SCROLL_TICK_MS);
    });
    expect(offsetOf(result)).toBeCloseTo(3, 5); // 250 ms * 12 px/s

    // Normal ticks continue from there without losing time.
    await ticks(10);
    expect(offsetOf(result)).toBeCloseTo(3 + 10 * tickDistance(12), 5);
  });

  it('calls the latest onFinished callback', async () => {
    const first = jest.fn();
    const second = jest.fn();
    const props = makeProps({ wordCount: 1, wpm: 60, scrollableHeight: 10, onFinished: first });
    const { rerender } = await renderHook(useTeleprompterScroll, {
      initialProps: props,
    });

    await rerender({ ...props, onFinished: second });
    await ticks(32); // 1.024 s -> 10.24 px, clamps at the end
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });

  it('starts a take from the start offset and returns to it when the take ends', async () => {
    const props = makeProps({ isActive: false, startOffset: 200 });
    const { result, rerender } = await renderHook(useTeleprompterScroll, { initialProps: props });

    await rerender({ ...props, isActive: true });
    expect(offsetOf(result)).toBe(200);
    expect(result.current.getOffset()).toBe(200);
    await ticks(10);
    expect(offsetOf(result)).toBeCloseTo(200 + 10 * tickDistance(12), 5);

    // Moving the start mid-take does not move the text under the reader.
    await rerender({ ...props, isActive: true, startOffset: 300 });
    expect(offsetOf(result)).toBeCloseTo(200 + 10 * tickDistance(12), 5);

    await rerender({ ...props, isActive: false, startOffset: 300 });
    expect(offsetOf(result)).toBe(300);
    expect(result.current.getOffset()).toBe(300);
  });

  it('replays practice from the start offset after it reached the end', async () => {
    const props = makeProps({ isActive: false, startOffset: 200 });
    const { result, rerender } = await renderHook(useTeleprompterScroll, { initialProps: props });
    await act(async () => result.current.scrollTo(600));
    await rerender({ ...props, practicing: true });
    expect(offsetOf(result)).toBe(200);
  });

  // 1000 px of text of which 600 px scroll by, so the last 400 px stay on
  // screen; 50 px lines.
  const TAIL = { textHeight: 1000, lineHeight: 50 };

  it('scrolls by hand to the last line, but still ends at the usual place', async () => {
    const onFinished = jest.fn();
    const props = makeProps({ isActive: false, onFinished, ...TAIL });
    const { result, rerender } = await renderHook(useTeleprompterScroll, { initialProps: props });
    await act(async () => result.current.scrollTo(5000));
    expect(offsetOf(result)).toBe(950);

    await rerender({ ...props, isActive: true });
    await act(async () => result.current.scrollTo(599));
    expect(result.current.reachedEnd).toBe(false);
    await ticks(5);
    expect(offsetOf(result)).toBe(600);
    expect(result.current.reachedEnd).toBe(true);
    expect(onFinished).toHaveBeenCalledTimes(1);
  });

  it.each([590, 600, 800, 950])(
    'reads on to the real end when a take starts at %i, on the last screen',
    async (startOffset) => {
      const onFinished = jest.fn();
      const props = makeProps({ isActive: false, onFinished, startOffset, ...TAIL });
      const { result, rerender } = await renderHook(useTeleprompterScroll, { initialProps: props });
      await rerender({ ...props, isActive: true });
      await ticks(30);
      expect(offsetOf(result)).toBeCloseTo(startOffset + 30 * tickDistance(12), 5);
      expect(result.current.reachedEnd).toBe(false);
      expect(onFinished).not.toHaveBeenCalled();
      await ticks(1200);
      expect(offsetOf(result)).toBe(1000);
      expect(onFinished).toHaveBeenCalledTimes(1);
    },
  );

  it('replays practice from a start on the last screen instead of stopping at once', async () => {
    const props = makeProps({ isActive: false, startOffset: 590, ...TAIL });
    const { result, rerender } = await renderHook(useTeleprompterScroll, { initialProps: props });
    await act(async () => result.current.scrollTo(590));
    await rerender({ ...props, practicing: true });
    await ticks(1200);
    expect(result.current.reachedEnd).toBe(true);
    await rerender({ ...props, practicing: false });
    await rerender({ ...props, practicing: true });
    expect(offsetOf(result)).toBe(590);
    await ticks(100);
    expect(result.current.reachedEnd).toBe(false);
  });

  it('keeps the same line at the top when the text grows mid-take', async () => {
    const props = makeProps({ isActive: false, startOffset: 500, ...TAIL });
    const { result, rerender } = await renderHook(useTeleprompterScroll, { initialProps: props });
    await rerender({ ...props, isActive: true });
    // 1.2x the text, but 1.33x the scroll range.
    const bigger = { ...props, isActive: true, textHeight: 1200, scrollableHeight: 800, lineHeight: 60 };
    await rerender(bigger);
    expect(offsetOf(result)).toBeCloseTo(600, 5);
    // A taller card alone does not move the text.
    await rerender({ ...bigger, scrollableHeight: 700 });
    expect(offsetOf(result)).toBeCloseTo(600, 5);
  });

  it('goes on scrolling when bigger text leaves more to read after the end', async () => {
    const props = makeProps(TAIL);
    const { result, rerender } = await renderHook(useTeleprompterScroll, { initialProps: props });
    await act(async () => result.current.scrollTo(600));
    expect(result.current.reachedEnd).toBe(true);
    await rerender({ ...props, textHeight: 1200, scrollableHeight: 800, lineHeight: 60 });
    expect(offsetOf(result)).toBeCloseTo(720, 5);
    expect(result.current.reachedEnd).toBe(false);
    await ticks(5);
    expect(offsetOf(result)).toBeGreaterThan(720);
  });
});
