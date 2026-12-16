import { act, renderHook } from '@testing-library/react-native';

import { wpmToPxPerSec } from '../engine/scrollEngine';
import {
  useTeleprompterScroll,
  type TeleprompterScrollOptions,
} from '../hooks/useTeleprompterScroll';

interface FrameInfo {
  timeSincePreviousFrame: number | null;
  timestamp: number;
}
type FrameCallback = (frameInfo: FrameInfo) => void;

let mockFrameCallback: FrameCallback | null = null;

jest.mock('react-native-reanimated', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const React = require('react');
  return {
    useSharedValue: (initial: unknown) => {
      const ref = React.useRef(null);
      if (ref.current === null) {
        const shared = {
          value: initial,
          set(next: unknown) {
            shared.value = typeof next === 'function' ? next(shared.value) : next;
          },
        };
        ref.current = shared;
      }
      return ref.current;
    },
    useFrameCallback: (callback: FrameCallback) => {
      mockFrameCallback = callback;
      return { setActive: jest.fn(), isActive: true, callbackId: 1 };
    },
    // The real hook returns an animated style; evaluating the factory on each
    // render lets tests read the current transform synchronously.
    useAnimatedStyle: (factory: () => Record<string, unknown>) => factory(),
    runOnJS: (fn: (...args: unknown[]) => unknown) => fn,
  };
});

type ScrollStyle = { transform: { translateY: number }[] };

const hold = { value: false };

function makeProps(overrides: Partial<TeleprompterScrollOptions> = {}): TeleprompterScrollOptions {
  return {
    wordCount: 100, // 50 seconds at 120 WPM
    wpm: 120,
    scrollableHeight: 600, // 12 px/s
    isActive: true,
    isHolding: hold,
    onFinished: jest.fn(),
    ...overrides,
  };
}

async function runFrame(timeSincePreviousFrame: number | null): Promise<void> {
  await act(async () => {
    mockFrameCallback?.({ timeSincePreviousFrame, timestamp: 0 });
  });
}

describe('useTeleprompterScroll', () => {
  beforeEach(() => {
    hold.value = false;
    mockFrameCallback = null;
  });

  it('moves at the pixel speed derived from WPM, word count and scrollable height', async () => {
    // 100 words at 120 WPM = 50 s; 600 px / 50 s = 12 px/s.
    expect(wpmToPxPerSec(120, 100, 600)).toBe(12);

    const props = makeProps();
    const { result, rerender } = await renderHook(useTeleprompterScroll, {
      initialProps: props,
    });

    await runFrame(200); // 0.2 s -> 2.4 px
    await runFrame(200); // 0.2 s -> 2.4 px
    await rerender(props);
    expect(
      (result.current.animatedTextStyle as unknown as ScrollStyle).transform[0].translateY,
    ).toBeCloseTo(-4.8, 5);
  });

  it('moves the text while active and stays still otherwise', async () => {
    const props = makeProps({ isActive: false });
    const { result, rerender } = await renderHook(useTeleprompterScroll, {
      initialProps: props,
    });

    await runFrame(200);
    await rerender(props);
    expect(
      (result.current.animatedTextStyle as unknown as ScrollStyle).transform[0].translateY,
    ).toBeCloseTo(0, 5);

    await rerender({ ...props, isActive: true });
    await runFrame(200); // +2.4 px
    await runFrame(100); // +1.2 px
    await rerender({ ...props, isActive: true });
    expect(
      (result.current.animatedTextStyle as unknown as ScrollStyle).transform[0].translateY,
    ).toBeCloseTo(-3.6, 5);

    // Turning the take off freezes the text where it is.
    await rerender({ ...props, isActive: false });
    await runFrame(200);
    await rerender({ ...props, isActive: false });
    expect(
      (result.current.animatedTextStyle as unknown as ScrollStyle).transform[0].translateY,
    ).toBeCloseTo(-3.6, 5);
  });

  it('freezes while the screen is held and resumes on release', async () => {
    const props = makeProps();
    const { result, rerender } = await renderHook(useTeleprompterScroll, {
      initialProps: props,
    });

    await runFrame(100); // +1.2 px
    hold.value = true;
    await runFrame(1000);
    await runFrame(100);
    await rerender(props);
    expect(
      (result.current.animatedTextStyle as unknown as ScrollStyle).transform[0].translateY,
    ).toBeCloseTo(-1.2, 5);

    hold.value = false;
    await runFrame(100); // +1.2 px
    await rerender(props);
    expect(
      (result.current.animatedTextStyle as unknown as ScrollStyle).transform[0].translateY,
    ).toBeCloseTo(-2.4, 5);
  });

  it('ignores stalled, missing or zero-length frame deltas', async () => {
    const props = makeProps();
    const { result, rerender } = await renderHook(useTeleprompterScroll, {
      initialProps: props,
    });

    await runFrame(null);
    await runFrame(0);
    await runFrame(-16);
    await runFrame(250.01); // longer than the 0.25 s stall guard
    await rerender(props);
    expect(
      (result.current.animatedTextStyle as unknown as ScrollStyle).transform[0].translateY,
    ).toBeCloseTo(0, 5);

    await runFrame(250); // exactly at the guard boundary is accepted: 3 px
    await rerender(props);
    expect(
      (result.current.animatedTextStyle as unknown as ScrollStyle).transform[0].translateY,
    ).toBeCloseTo(-3, 5);
  });

  it('stops at the end, reports it once, and resets for the next take', async () => {
    // 1 word at 60 WPM = 1 s; 10 px in 1 s = 10 px/s; 0.2 s frames = 2 px.
    const onFinished = jest.fn();
    const props = makeProps({
      wordCount: 1,
      wpm: 60,
      scrollableHeight: 10,
      onFinished,
    });
    const { result, rerender } = await renderHook(useTeleprompterScroll, {
      initialProps: props,
    });

    for (let index = 0; index < 4; index += 1) await runFrame(200);
    await rerender(props);
    expect(
      (result.current.animatedTextStyle as unknown as ScrollStyle).transform[0].translateY,
    ).toBeCloseTo(-8, 5);
    expect(result.current.reachedEnd).toBe(false);
    expect(onFinished).not.toHaveBeenCalled();

    await runFrame(200); // would be 10 px -> clamps exactly at the limit
    expect(result.current.reachedEnd).toBe(true);
    expect(onFinished).toHaveBeenCalledTimes(1);

    await runFrame(200);
    await runFrame(200);
    await rerender(props);
    expect(
      (result.current.animatedTextStyle as unknown as ScrollStyle).transform[0].translateY,
    ).toBe(-10);
    expect(onFinished).toHaveBeenCalledTimes(1);

    await act(async () => {
      result.current.reset();
    });
    expect(result.current.reachedEnd).toBe(false);
    await rerender(props);
    expect(
      (result.current.animatedTextStyle as unknown as ScrollStyle).transform[0].translateY,
    ).toBeCloseTo(0, 5);

    for (let index = 0; index < 5; index += 1) await runFrame(200);
    expect(onFinished).toHaveBeenCalledTimes(2);
    expect(result.current.reachedEnd).toBe(true);
  });

  it('is a no-op when there is nothing to scroll', async () => {
    const onFinished = jest.fn();
    const noWords = makeProps({ wordCount: 0, onFinished });
    const { result, rerender } = await renderHook(useTeleprompterScroll, {
      initialProps: noWords,
    });

    for (let index = 0; index < 10; index += 1) await runFrame(200);
    await rerender(noWords);
    expect(
      (result.current.animatedTextStyle as unknown as ScrollStyle).transform[0].translateY,
    ).toBeCloseTo(0, 5);
    expect(onFinished).not.toHaveBeenCalled();
    expect(result.current.reachedEnd).toBe(false);

    const noHeight = makeProps({ scrollableHeight: 0, onFinished });
    await rerender(noHeight);
    for (let index = 0; index < 10; index += 1) await runFrame(200);
    await rerender(noHeight);
    expect(
      (result.current.animatedTextStyle as unknown as ScrollStyle).transform[0].translateY,
    ).toBeCloseTo(0, 5);
    expect(onFinished).not.toHaveBeenCalled();
    expect(result.current.reachedEnd).toBe(false);
  });

  it('recomputes speed when WPM changes and clamps to a shorter scroll range', async () => {
    const props = makeProps();
    const { result, rerender } = await renderHook(useTeleprompterScroll, {
      initialProps: props,
    });

    for (let index = 0; index < 5; index += 1) await runFrame(200); // 1 s -> 12 px
    await rerender(props);
    expect(
      (result.current.animatedTextStyle as unknown as ScrollStyle).transform[0].translateY,
    ).toBeCloseTo(-12, 5);

    // Doubling the WPM doubles the pixel speed to 24 px/s.
    const faster = { ...props, wpm: 240 };
    await rerender(faster);
    await runFrame(200); // +4.8 px -> 16.8
    await rerender(faster);
    expect(
      (result.current.animatedTextStyle as unknown as ScrollStyle).transform[0].translateY,
    ).toBeCloseTo(-16.8, 5);

    // A layout change that shortens the scroll range pulls the offset back.
    const shorter = { ...faster, scrollableHeight: 8 };
    await rerender(shorter);
    await rerender(shorter);
    expect(
      (result.current.animatedTextStyle as unknown as ScrollStyle).transform[0].translateY,
    ).toBe(-8);
  });

  it('calls the latest onFinished callback', async () => {
    const first = jest.fn();
    const second = jest.fn();
    const props = makeProps({ wordCount: 1, wpm: 60, scrollableHeight: 10, onFinished: first });
    const { result, rerender } = await renderHook(useTeleprompterScroll, {
      initialProps: props,
    });

    await rerender({ ...props, onFinished: second });
    for (let index = 0; index < 5; index += 1) await runFrame(200);
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
    expect(result.current.reachedEnd).toBe(true);
  });
});
