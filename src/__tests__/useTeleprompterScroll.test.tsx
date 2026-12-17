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
    isHolding: false,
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
    await rerender({ ...props, isHolding: true });
    await ticks(40); // held: no movement
    expect(offsetOf(result)).toBeCloseTo(5 * tickDistance(12), 5);

    await rerender({ ...props, isHolding: false });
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

  it('recomputes speed when WPM changes and clamps to a shorter scroll range', async () => {
    const props = makeProps();
    const { result, rerender } = await renderHook(useTeleprompterScroll, {
      initialProps: props,
    });

    await ticks(25); // 0.8 s -> 9.6 px
    expect(offsetOf(result)).toBeCloseTo(9.6, 5);

    // The offset is derived from elapsed time, so doubling the WPM doubles the
    // pixel speed for the whole take: 0.96 s (30 ticks) at 24 px/s = 23.04 px.
    const faster = { ...props, wpm: 240 };
    await rerender(faster);
    await ticks(5);
    expect(offsetOf(result)).toBeCloseTo(23.04, 5);

    // A layout change that shortens the scroll range pulls the offset back.
    const shorter = { ...faster, scrollableHeight: 8 };
    await rerender(shorter);
    expect(offsetOf(result)).toBe(8);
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
});
