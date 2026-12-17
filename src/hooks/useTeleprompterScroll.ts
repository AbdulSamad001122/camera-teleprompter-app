import { useCallback, useEffect, useRef, useState } from 'react';
import { useAnimatedStyle, useSharedValue, type AnimatedStyle } from 'react-native-reanimated';
import type { ViewStyle } from 'react-native';

import {
  MAX_TICK_DELTA_MS,
  SCROLL_TICK_MS,
  offsetAfter,
  wpmToPxPerSec,
} from '../engine/scrollEngine';

export interface TeleprompterScrollOptions {
  wordCount: number;
  wpm: number;
  scrollableHeight: number;
  /** True only while a take is being recorded. */
  isActive: boolean;
  /** True while the user is holding the screen; the scroll freezes. */
  isHolding: boolean;
  /** Called once when the script reaches its end. */
  onFinished?: () => void;
}

export interface TeleprompterScrollResult {
  animatedTextStyle: AnimatedStyle<ViewStyle>;
  /** True once the scroll reached the end of the script in this take. */
  reachedEnd: boolean;
  /** Jump back to the top and clear the finished flag for the next take. */
  reset: () => void;
}

/**
 * Drives the teleprompter text transform.
 *
 * The offset is a pure function of how long the take has been scrolling for
 * (`offsetAfter`), recomputed on a short interval from the wall clock. Deriving
 * it from elapsed time instead of accumulating per tick means a late, dropped
 * or throttled tick can never stall the scroll or make it drift: the text is
 * always exactly where the reading pace says it should be.
 *
 * Only the offset crosses to the UI thread, so the animation is independent of
 * how often the recording timer re-renders this screen.
 */
export function useTeleprompterScroll({
  wordCount,
  wpm,
  scrollableHeight,
  isActive,
  isHolding,
  onFinished,
}: TeleprompterScrollOptions): TeleprompterScrollResult {
  const offset = useSharedValue(0);
  const [reachedEnd, setReachedEnd] = useState(false);

  // Milliseconds of scrolling accumulated in this take. Holding pauses the
  // accumulation, so releasing continues from the same place.
  const elapsedMsRef = useRef(0);
  const lastTickRef = useRef<number | null>(null);
  const onFinishedRef = useRef(onFinished);
  const holdingRef = useRef(isHolding);
  const metricsRef = useRef({ pxPerSec: 0, maxOffset: 0 });
  // Guarded in a ref, not by `reachedEnd`: the state update may land a tick
  // later, and `onFinished` must still fire exactly once per take.
  const finishedRef = useRef(false);

  useEffect(() => {
    onFinishedRef.current = onFinished;
  }, [onFinished]);

  useEffect(() => {
    holdingRef.current = isHolding;
  }, [isHolding]);

  useEffect(() => {
    metricsRef.current = {
      pxPerSec: wpmToPxPerSec(wpm, wordCount, scrollableHeight),
      maxOffset: Math.max(0, scrollableHeight),
    };
    // A shorter range (font change, new script) must pull the text back.
    const clamped = Math.min(offset.value, metricsRef.current.maxOffset);
    if (clamped !== offset.value) offset.set(clamped);
  }, [wpm, wordCount, scrollableHeight, offset]);

  const shouldScroll = isActive && !reachedEnd;

  useEffect(() => {
    if (!shouldScroll) {
      lastTickRef.current = null;
      return;
    }

    lastTickRef.current = Date.now();

    const timer = setInterval(() => {
      const now = Date.now();
      const previous = lastTickRef.current ?? now;
      lastTickRef.current = now;

      // Holding freezes the scroll without losing the reading position.
      if (holdingRef.current) return;

      const { pxPerSec, maxOffset } = metricsRef.current;
      if (maxOffset <= 0 || pxPerSec <= 0) return;

      elapsedMsRef.current += Math.min(now - previous, MAX_TICK_DELTA_MS);
      const next = offsetAfter(elapsedMsRef.current, pxPerSec, maxOffset);
      offset.set(next);

      if (next >= maxOffset && !finishedRef.current) {
        finishedRef.current = true;
        setReachedEnd(true);
        onFinishedRef.current?.();
      }
    }, SCROLL_TICK_MS);

    return () => {
      clearInterval(timer);
      lastTickRef.current = null;
    };
  }, [shouldScroll, offset]);

  const animatedTextStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: -offset.value }],
  }));

  const reset = useCallback(() => {
    elapsedMsRef.current = 0;
    lastTickRef.current = null;
    finishedRef.current = false;
    offset.set(0);
    setReachedEnd(false);
  }, [offset]);

  return { animatedTextStyle, reachedEnd, reset };
}
