import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

import { MAX_TICK_DELTA_MS, SCROLL_TICK_MS, wpmToPxPerSec } from '../engine/scrollEngine';

export interface TeleprompterScrollOptions {
  wordCount: number;
  wpm: number;
  scrollableHeight: number;
  /** True only while a take is being recorded. */
  isActive: boolean;
  /**
   * Practice scroll outside a take: the script scrolls from where it is,
   * without the reset to the top that starting or ending a take does.
   * Starting practice at the end of the script starts again from the top.
   */
  practicing?: boolean;
  /** True while scrolling is paused (screen held or pause toggle engaged). */
  isPaused: boolean;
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
  /**
   * Move the script to an offset (clamped to the scroll range), e.g. while
   * the user drags it with a finger. Moving back from the end lets the
   * automatic scroll continue from the new position.
   */
  scrollTo: (offset: number) => void;
  /** The current, unclamped-by-render offset (read synchronously). */
  getOffset: () => number;
}

/**
 * Drives the teleprompter text offset with plain React state.
 *
 * Distance is accumulated tick by tick using the speed that is current on
 * that tick, so changing WPM mid-take only changes the pace from that moment
 * on (it never re-prices the distance already scrolled). Each tick's delta is
 * capped so a late or throttled tick cannot make the script jump ahead.
 *
 * When the scrollable height changes mid-take (for example the user adjusts
 * the font size while recording), the current offset is rescaled by the same
 * ratio so the reading position stays at the same point in the script.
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
  practicing = false,
  isPaused,
  onFinished,
}: TeleprompterScrollOptions): TeleprompterScrollResult {
  const [offset, setOffset] = useState(0);
  const [reachedEnd, setReachedEnd] = useState(false);
  const [previousActive, setPreviousActive] = useState(isActive);

  const maxOffset = Math.max(0, scrollableHeight);
  const pxPerSec = wpmToPxPerSec(wpm, wordCount, scrollableHeight);
  const visibleOffset = Math.min(offset, maxOffset);

  // Everything returns to the top when a take starts and when it ends (stop,
  // cancel, failure), so a script scrolled by hand while idle still records
  // from the first line. Adjusting state during render is React's supported
  // pattern for reacting to a prop change.
  if (isActive !== previousActive) {
    setPreviousActive(isActive);
    setOffset(0);
    setReachedEnd(false);
  }

  const offsetRef = useRef(0);
  const lastTickRef = useRef<number | null>(null);
  const onFinishedRef = useRef(onFinished);
  const pausedRef = useRef(isPaused);
  const metricsRef = useRef({ pxPerSec, maxOffset });
  // Last non-zero scroll range. If a font change briefly makes the whole
  // script fit (range 0), the next real range is rescaled from this one so
  // the reader keeps their place.
  const lastPositiveMaxRef = useRef(maxOffset > 0 ? maxOffset : 0);
  // Guarded in a ref, not by `reachedEnd`: the state update may land a tick
  // later, and `onFinished` must still fire exactly once per take.
  const finishedRef = useRef(false);

  useEffect(() => {
    onFinishedRef.current = onFinished;
  }, [onFinished]);

  useEffect(() => {
    pausedRef.current = isPaused;
  }, [isPaused]);

  // Layout effect so the rescaled offset is committed before paint; a passive
  // effect would draw one frame of re-sized text at the old pixel offset.
  useLayoutEffect(() => {
    const previousMax = lastPositiveMaxRef.current;
    metricsRef.current = { pxPerSec, maxOffset };
    if (maxOffset > 0) lastPositiveMaxRef.current = maxOffset;

    // Keep the same relative reading position when the text's scroll range
    // changes (font size or layout). Without this, enlarging the font would
    // jump the script backwards and shrinking it could leave the text past
    // the end. Ignore sub-pixel layout jitter.
    if (previousMax > 0 && maxOffset > 0 && Math.abs(maxOffset - previousMax) > 0.5) {
      const rescaled = Math.min(Math.max((offsetRef.current * maxOffset) / previousMax, 0), maxOffset);
      if (Math.abs(rescaled - offsetRef.current) > 0.01) {
        offsetRef.current = rescaled;
        setOffset(rescaled);
      }
    }
  }, [pxPerSec, maxOffset]);

  const activeRef = useRef(isActive);
  useLayoutEffect(() => {
    if (activeRef.current === isActive) return;
    activeRef.current = isActive;
    offsetRef.current = 0;
    lastTickRef.current = null;
    finishedRef.current = false;
    lastPositiveMaxRef.current = metricsRef.current.maxOffset;
  }, [isActive]);

  // Practice started at the end of the script plays it again from the top.
  const practicingRef = useRef(practicing);
  useLayoutEffect(() => {
    if (practicingRef.current === practicing) return;
    practicingRef.current = practicing;
    if (!practicing || activeRef.current) return;
    const max = metricsRef.current.maxOffset;
    if (max > 0 && offsetRef.current >= max) {
      offsetRef.current = 0;
      setOffset(0);
    }
    finishedRef.current = false;
    lastTickRef.current = null;
    setReachedEnd(false);
  }, [practicing]);

  const shouldScroll = (isActive || practicing) && !reachedEnd;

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

      // Pausing (hold or the overlay button) freezes the scroll without
      // losing the reading position; paused ticks add no distance.
      if (pausedRef.current) return;

      const metrics = metricsRef.current;
      if (metrics.maxOffset <= 0 || metrics.pxPerSec <= 0) return;

      const deltaMs = Math.min(Math.max(now - previous, 0), MAX_TICK_DELTA_MS);
      const next = Math.min(
        offsetRef.current + (metrics.pxPerSec * deltaMs) / 1000,
        metrics.maxOffset,
      );
      offsetRef.current = next;
      setOffset(next);

      if (next >= metrics.maxOffset) {
        setReachedEnd(true);
        // Fires once per take, even if the user scrolls back and the
        // script reaches the end a second time.
        if (!finishedRef.current) {
          finishedRef.current = true;
          onFinishedRef.current?.();
        }
      }
    }, SCROLL_TICK_MS);

    return () => {
      clearInterval(timer);
      lastTickRef.current = null;
    };
  }, [shouldScroll]);

  const reset = useCallback(() => {
    offsetRef.current = 0;
    lastTickRef.current = null;
    finishedRef.current = false;
    setOffset(0);
    setReachedEnd(false);
  }, []);

  const scrollTo = useCallback((target: number) => {
    const max = metricsRef.current.maxOffset;
    const next = Math.min(Math.max(Number.isFinite(target) ? target : 0, 0), max);
    offsetRef.current = next;
    setOffset(next);
    // Dragging back from the end lets the automatic scroll resume; dragging
    // all the way down counts as the end (and, once per take, reports it).
    if (!activeRef.current && !practicingRef.current) {
      // Moving the script by hand outside a take or practice clears a
      // finished practice, so the next play continues from here.
      setReachedEnd(false);
      return;
    }
    const atEnd = max > 0 && next >= max;
    setReachedEnd(atEnd);
    if (atEnd && !finishedRef.current) {
      finishedRef.current = true;
      onFinishedRef.current?.();
    }
  }, []);

  const getOffset = useCallback(
    () => Math.min(offsetRef.current, metricsRef.current.maxOffset),
    [],
  );

  return { offset: visibleOffset, reachedEnd, reset, scrollTo, getOffset };
}
