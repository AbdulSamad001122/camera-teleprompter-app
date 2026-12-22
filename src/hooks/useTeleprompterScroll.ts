import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

import { MAX_TICK_DELTA_MS, SCROLL_TICK_MS, wpmToPxPerSec } from '../engine/scrollEngine';

export interface TeleprompterScrollOptions {
  wordCount: number;
  wpm: number;
  scrollableHeight: number;
  /**
   * Where a take starts and where the script returns to when it ends: the
   * checkpoint's offset, or 0 for the top. Changing it does not move the text.
   */
  startOffset?: number;
  /**
   * Full height of the text. The automatic scroll normally ends while the last
   * lines are still on screen (`scrollableHeight`); by hand the script goes on
   * until its last line is at the top, so a take can start from any line.
   */
  textHeight?: number;
  /** Height of one line of text. */
  lineHeight?: number;
  /** True only while a take is being recorded. */
  isActive: boolean;
  /**
   * Practice scroll outside a take: the script scrolls from where it is,
   * without the reset to the start that starting or ending a take does.
   * Starting practice at the end of the script starts it over.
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
  /** Jump back to the start and clear the finished flag. */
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
 * When the text height changes mid-take (for example the user adjusts the font
 * size while recording), the current offset is rescaled by the same ratio so
 * the same line stays at the top of the card.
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
  startOffset = 0,
  textHeight = scrollableHeight,
  lineHeight = 0,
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
  // How far the text can be moved by hand, and how far at all.
  const handLimit = maxOffset > 0 ? Math.max(maxOffset, textHeight - lineHeight) : 0;
  const tailEnd = maxOffset > 0 ? Math.max(maxOffset, textHeight) : 0;
  const visibleOffset = Math.min(offset, tailEnd);
  const start = Math.min(Math.max(startOffset, 0), handLimit);

  // Everything returns to the start (checkpoint or top) when a take starts and when it ends (stop,
  // cancel, failure), so a script scrolled by hand while idle still records
  // from there. Adjusting state during render is React's supported
  // pattern for reacting to a prop change.
  if (isActive !== previousActive) {
    setPreviousActive(isActive);
    setOffset(start);
    setReachedEnd(false);
  }

  const offsetRef = useRef(0);
  const lastTickRef = useRef<number | null>(null);
  const onFinishedRef = useRef(onFinished);
  const pausedRef = useRef(isPaused);
  const metricsRef = useRef({ pxPerSec, maxOffset, handLimit, tailEnd, lineHeight });
  const startRef = useRef(start);
  const activeRef = useRef(isActive);
  // Text height when there was last something to scroll. If a font change
  // briefly makes the whole script fit, the next real height is rescaled from
  // this one so the reader keeps their place.
  const lastTextHeightRef = useRef(maxOffset > 0 ? textHeight : 0);
  // A take or practice that starts on the last screen of text has little or
  // nothing left before the usual end, so it ends when the text has scrolled
  // away instead of being "finished" before it is read.
  const tailRunRef = useRef(false);
  const startsInTail = (from: number) =>
    from > 0 && from > metricsRef.current.maxOffset - metricsRef.current.lineHeight;
  const runEnd = () =>
    tailRunRef.current ? metricsRef.current.tailEnd : metricsRef.current.maxOffset;
  // Mirrors `reachedEnd` for callbacks and effects.
  const reachedEndRef = useRef(false);
  const markEnd = useCallback((value: boolean) => {
    reachedEndRef.current = value;
    setReachedEnd(value);
  }, []);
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
    const previousHeight = lastTextHeightRef.current;
    metricsRef.current = { pxPerSec, maxOffset, handLimit, tailEnd, lineHeight };
    if (maxOffset <= 0) return;
    lastTextHeightRef.current = textHeight;

    // Keep the same line at the top when the text's height changes (font
    // size). Without this, enlarging the font would jump the script backwards
    // and shrinking it would skip ahead. Ignore sub-pixel layout jitter.
    if (previousHeight > 0 && Math.abs(textHeight - previousHeight) > 0.5) {
      const rescaled = Math.min(
        Math.max((offsetRef.current * textHeight) / previousHeight, 0),
        tailEnd,
      );
      if (Math.abs(rescaled - offsetRef.current) > 0.01) {
        offsetRef.current = rescaled;
        setOffset(rescaled);
      }
      // Bigger text can leave more to scroll after the end was reached.
      if (reachedEndRef.current && activeRef.current && rescaled < runEnd()) markEnd(false);
    }
  }, [pxPerSec, maxOffset, handLimit, tailEnd, lineHeight, textHeight, markEnd]);

  useLayoutEffect(() => {
    startRef.current = start;
  }, [start]);

  useLayoutEffect(() => {
    if (activeRef.current === isActive) return;
    activeRef.current = isActive;
    offsetRef.current = startRef.current;
    lastTickRef.current = null;
    finishedRef.current = false;
    reachedEndRef.current = false;
    tailRunRef.current = startsInTail(startRef.current);
  }, [isActive]);

  // Practice started at the end of the script plays it again from the start.
  const practicingRef = useRef(practicing);
  useLayoutEffect(() => {
    if (practicingRef.current === practicing) return;
    practicingRef.current = practicing;
    if (!practicing || activeRef.current) return;
    const { maxOffset: max, handLimit: limit } = metricsRef.current;
    if (max > 0 && (reachedEndRef.current || offsetRef.current >= limit)) {
      offsetRef.current = startRef.current;
      setOffset(startRef.current);
    }
    tailRunRef.current = startsInTail(offsetRef.current);
    finishedRef.current = false;
    lastTickRef.current = null;
    markEnd(false);
  }, [practicing, markEnd]);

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
      const end = runEnd();
      // Never pulled back if a layout change left it past the end.
      const next = Math.max(
        offsetRef.current,
        Math.min(offsetRef.current + (metrics.pxPerSec * deltaMs) / 1000, end),
      );
      offsetRef.current = next;
      setOffset(next);

      if (next >= end) {
        markEnd(true);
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
  }, [shouldScroll, markEnd]);

  const reset = useCallback(() => {
    offsetRef.current = startRef.current;
    lastTickRef.current = null;
    finishedRef.current = false;
    tailRunRef.current = startsInTail(startRef.current);
    setOffset(startRef.current);
    markEnd(false);
  }, [markEnd]);

  const scrollTo = useCallback((target: number) => {
    const { maxOffset: max, handLimit: limit } = metricsRef.current;
    const next = Math.min(Math.max(Number.isFinite(target) ? target : 0, 0), limit);
    offsetRef.current = next;
    setOffset(next);
    // Dragging back from the end lets the automatic scroll resume; dragging
    // all the way down counts as the end (and, once per take, reports it).
    if (!activeRef.current && !practicingRef.current) {
      // Moving the script by hand outside a take or practice clears a
      // finished practice, so the next play continues from here.
      markEnd(false);
      return;
    }
    const atEnd = max > 0 && next >= runEnd();
    markEnd(atEnd);
    if (atEnd && !finishedRef.current) {
      finishedRef.current = true;
      onFinishedRef.current?.();
    }
  }, [markEnd]);

  const getOffset = useCallback(
    () => Math.min(offsetRef.current, metricsRef.current.tailEnd),
    [],
  );

  return { offset: visibleOffset, reachedEnd, reset, scrollTo, getOffset };
}
