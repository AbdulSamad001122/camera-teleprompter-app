import { useCallback, useEffect, useRef, useState } from 'react';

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
  /** Positive distance in px the text has scrolled up (apply as -offset). */
  offset: number;
  /** True once the scroll reached the end of the script in this take. */
  reachedEnd: boolean;
  /** Jump back to the top and clear the finished flag. */
  reset: () => void;
}

/**
 * Drives the teleprompter text offset with plain React state.
 *
 * The offset is a pure function of how long the take has been scrolling for
 * (`offsetAfter`), recomputed on a short interval from the wall clock. Deriving
 * it from elapsed time instead of accumulating per tick means a late, dropped
 * or throttled tick can never stall the scroll or make it drift.
 *
 * Deliberately uses no animation library: the hook used to drive a Reanimated
 * shared value, and when that style update silently failed on device the text
 * stayed frozen even though the timer was running. A React state update on a
 * plain View transform has no UI-runtime, worklet or native-animation bridge
 * to fail; only the ScriptOverlay component re-renders on each tick.
 */
export function useTeleprompterScroll({
  wordCount,
  wpm,
  scrollableHeight,
  isActive,
  isHolding,
  onFinished,
}: TeleprompterScrollOptions): TeleprompterScrollResult {
  const [offset, setOffset] = useState(0);
  const [reachedEnd, setReachedEnd] = useState(false);
  const [previousActive, setPreviousActive] = useState(isActive);

  const maxOffset = Math.max(0, scrollableHeight);
  const pxPerSec = wpmToPxPerSec(wpm, wordCount, scrollableHeight);
  const visibleOffset = Math.min(offset, maxOffset);

  // Everything returns to the top whenever no take is running (after stop,
  // cancel, failure, idle, and during the countdown). Adjusting state during
  // render is React's supported pattern for reacting to a prop change.
  if (isActive !== previousActive) {
    setPreviousActive(isActive);
    if (!isActive) {
      setOffset(0);
      setReachedEnd(false);
    }
  }

  // Milliseconds of scrolling accumulated in this take. Holding pauses the
  // accumulation, so releasing continues from the same place.
  const elapsedMsRef = useRef(0);
  const lastTickRef = useRef<number | null>(null);
  const onFinishedRef = useRef(onFinished);
  const holdingRef = useRef(isHolding);
  const metricsRef = useRef({ pxPerSec, maxOffset });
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
    metricsRef.current = { pxPerSec, maxOffset };
  }, [pxPerSec, maxOffset]);

  useEffect(() => {
    if (isActive) return;
    elapsedMsRef.current = 0;
    lastTickRef.current = null;
    finishedRef.current = false;
  }, [isActive]);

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

      const metrics = metricsRef.current;
      if (metrics.maxOffset <= 0 || metrics.pxPerSec <= 0) return;

      elapsedMsRef.current += Math.min(now - previous, MAX_TICK_DELTA_MS);
      const next = offsetAfter(elapsedMsRef.current, metrics.pxPerSec, metrics.maxOffset);
      setOffset(next);

      if (next >= metrics.maxOffset && !finishedRef.current) {
        finishedRef.current = true;
        setReachedEnd(true);
        onFinishedRef.current?.();
      }
    }, SCROLL_TICK_MS);

    return () => {
      clearInterval(timer);
      lastTickRef.current = null;
    };
  }, [shouldScroll]);

  const reset = useCallback(() => {
    elapsedMsRef.current = 0;
    lastTickRef.current = null;
    finishedRef.current = false;
    setOffset(0);
    setReachedEnd(false);
  }, []);

  return { offset: visibleOffset, reachedEnd, reset };
}
