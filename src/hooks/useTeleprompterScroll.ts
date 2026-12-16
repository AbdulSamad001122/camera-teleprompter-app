import { useCallback, useEffect, useRef, useState } from 'react';
import {
  runOnJS,
  useAnimatedStyle,
  useFrameCallback,
  useSharedValue,
  type AnimatedStyle,
} from 'react-native-reanimated';
import type { ViewStyle } from 'react-native';

import { MAX_FRAME_DELTA_SECONDS, wpmToPxPerSec } from '../engine/scrollEngine';

export interface TeleprompterScrollOptions {
  wordCount: number;
  wpm: number;
  scrollableHeight: number;
  /** True only while a take is being recorded. */
  isActive: boolean;
  /** Shared hold flag; when true the scroll freezes on the UI thread. */
  isHolding: { value: boolean };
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
 * Drives the teleprompter text transform on the UI thread.
 *
 * The frame callback advances the shared offset only while a take is active
 * and the screen is not being held, so pausing/resuming never depends on a
 * JavaScript timer. All layout/speed inputs are mirrored into shared values
 * so the worklet never reads React state.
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
  const maxOffset = useSharedValue(0);
  const speed = useSharedValue(0);
  const active = useSharedValue(false);
  const finished = useSharedValue(false);
  const [reachedEnd, setReachedEnd] = useState(false);

  const onFinishedRef = useRef(onFinished);
  useEffect(() => {
    onFinishedRef.current = onFinished;
  }, [onFinished]);

  // Mirror React/layout inputs into shared values.
  useEffect(() => {
    const limit = Math.max(0, scrollableHeight);
    maxOffset.value = limit;
    if (offset.value > limit) {
      offset.value = limit;
    }
  }, [scrollableHeight, maxOffset, offset]);

  useEffect(() => {
    speed.value = wpmToPxPerSec(wpm, wordCount, scrollableHeight);
  }, [wpm, wordCount, scrollableHeight, speed]);

  useEffect(() => {
    active.value = isActive && !reachedEnd;
  }, [isActive, reachedEnd, active]);

  const notifyFinished = useCallback(() => {
    setReachedEnd(true);
    onFinishedRef.current?.();
  }, []);

  useFrameCallback((frameInfo) => {
    'worklet';
    if (!active.value || isHolding.value) return;

    const rawDelta = (frameInfo.timeSincePreviousFrame ?? 0) / 1000;
    if (rawDelta <= 0 || rawDelta > MAX_FRAME_DELTA_SECONDS) return;

    const limit = maxOffset.value;
    if (limit <= 0) return;

    const next = Math.min(offset.value + speed.value * rawDelta, limit);
    offset.set(next);

    if (next >= limit && !finished.value) {
      finished.set(true);
      active.set(false);
      runOnJS(notifyFinished)();
    }
  });

  const animatedTextStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: -offset.value }],
  }));

  const reset = useCallback(() => {
    offset.set(0);
    finished.set(false);
    setReachedEnd(false);
  }, [offset, finished]);

  return { animatedTextStyle, reachedEnd, reset };
}
