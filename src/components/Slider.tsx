import { useCallback, useEffect, useRef, useState } from 'react';
import {
  StyleSheet,
  View,
  type GestureResponderEvent,
  type LayoutChangeEvent,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import { colors, shadows } from '../theme';

const THUMB_SIZE = 22;
const TRACK_HEIGHT = 4;

export interface SliderProps {
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (value: number) => void;
  onSlidingComplete?: (value: number) => void;
  disabled?: boolean;
  accessibilityLabel: string;
  /** Human readable value for screen readers, e.g. "140 words per minute". */
  formatValue?: (value: number) => string;
  testID?: string;
  style?: StyleProp<ViewStyle>;
}

function clamp01(value: number): number {
  return Math.min(Math.max(value, 0), 1);
}

/** Snap an arbitrary raw value onto the slider's step grid, clamped to range. */
export function snapSliderValue(raw: number, min: number, max: number, step: number): number {
  if (Number.isNaN(raw)) return min;
  const clamped = Math.min(Math.max(raw, min), max);
  if (step <= 0) return clamped;
  const snapped = min + Math.round((clamped - min) / step) * step;
  const decimals = (String(step).split('.')[1] ?? '').length;
  const rounded = Number(snapped.toFixed(decimals));
  return Math.min(Math.max(rounded, min), max);
}

/**
 * Dependency-free horizontal slider built on PanResponder.
 *
 * Avoids another native module in the dev build, keeps styling fully
 * consistent with the app, and exposes proper adjustable accessibility
 * actions. The touch target is the whole container; the thumb and track
 * ignore touches so coordinates are always relative to the container.
 */
export function Slider({
  value,
  min,
  max,
  step = 1,
  onChange,
  onSlidingComplete,
  disabled = false,
  accessibilityLabel,
  formatValue,
  testID,
  style,
}: SliderProps) {
  const [width, setWidth] = useState(0);
  const widthRef = useRef(0);
  const lastEmittedRef = useRef(value);
  const optionsRef = useRef({ min, max, step, onChange, onSlidingComplete, disabled });

  // Latest props for the responder callbacks, which stay attached for the
  // whole gesture. Synced after render so the callbacks never read stale props.
  useEffect(() => {
    lastEmittedRef.current = value;
  }, [value]);

  useEffect(() => {
    optionsRef.current = { min, max, step, onChange, onSlidingComplete, disabled };
  }, [min, max, step, onChange, onSlidingComplete, disabled]);

  const emitFromTouch = useCallback((locationX: number, complete: boolean) => {
    const options = optionsRef.current;
    const trackWidth = widthRef.current;
    if (options.disabled || trackWidth <= 0) return;

    const usable = Math.max(trackWidth - THUMB_SIZE, 1);
    const ratio = clamp01((locationX - THUMB_SIZE / 2) / usable);
    const raw = options.min + ratio * (options.max - options.min);
    const next = snapSliderValue(raw, options.min, options.max, options.step);

    if (complete) {
      lastEmittedRef.current = next;
      options.onSlidingComplete?.(next);
      return;
    }
    if (next !== lastEmittedRef.current) {
      lastEmittedRef.current = next;
      options.onChange(next);
    }
  }, []);

  const handleStartShouldSetResponder = useCallback(
    () => !optionsRef.current.disabled,
    [],
  );
  const handleResponderGrant = useCallback(
    (event: GestureResponderEvent) => emitFromTouch(event.nativeEvent.locationX, false),
    [emitFromTouch],
  );
  const handleResponderMove = useCallback(
    (event: GestureResponderEvent) => emitFromTouch(event.nativeEvent.locationX, false),
    [emitFromTouch],
  );
  const handleResponderRelease = useCallback(
    (event: GestureResponderEvent) => emitFromTouch(event.nativeEvent.locationX, true),
    [emitFromTouch],
  );
  const handleResponderTerminate = useCallback(
    (event: GestureResponderEvent) => emitFromTouch(event.nativeEvent.locationX, true),
    [emitFromTouch],
  );
  const handleResponderTerminationRequest = useCallback(() => false, []);

  const handleLayout = useCallback((event: LayoutChangeEvent) => {
    const nextWidth = event.nativeEvent.layout.width;
    widthRef.current = nextWidth;
    setWidth(nextWidth);
  }, []);

  const handleAccessibilityAction = useCallback(
    (event: { nativeEvent: { actionName: string } }) => {
      if (disabled) return;
      const direction = event.nativeEvent.actionName === 'increment' ? 1 : -1;
      const next = snapSliderValue(value + direction * step, min, max, step);
      if (next !== value) {
        onChange(next);
        onSlidingComplete?.(next);
      }
    },
    [disabled, max, min, onChange, onSlidingComplete, step, value],
  );

  const usable = Math.max(width - THUMB_SIZE, 0);
  const ratio = max > min ? clamp01((value - min) / (max - min)) : 0;
  const offset = usable * ratio;

  return (
    <View
      style={[styles.container, disabled && styles.disabled, style]}
      pointerEvents={disabled ? 'none' : 'auto'}
      onLayout={handleLayout}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled }}
      accessibilityValue={{ min, max, now: Math.round(value), text: formatValue?.(value) }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={handleAccessibilityAction}
      testID={testID}
      onStartShouldSetResponder={handleStartShouldSetResponder}
      onMoveShouldSetResponder={handleStartShouldSetResponder}
      onResponderGrant={handleResponderGrant}
      onResponderMove={handleResponderMove}
      onResponderRelease={handleResponderRelease}
      onResponderTerminate={handleResponderTerminate}
      onResponderTerminationRequest={handleResponderTerminationRequest}
    >
      <View pointerEvents="none" style={styles.track} />
      <View pointerEvents="none" style={[styles.fill, { width: offset }]} />
      <View
        pointerEvents="none"
        style={[styles.thumb, shadows.thumb, { transform: [{ translateX: offset }] }]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    height: 40,
    justifyContent: 'center',
  },
  disabled: {
    opacity: 0.4,
  },
  track: {
    position: 'absolute',
    left: THUMB_SIZE / 2,
    right: THUMB_SIZE / 2,
    height: TRACK_HEIGHT,
    borderRadius: TRACK_HEIGHT / 2,
    backgroundColor: colors.track,
  },
  fill: {
    position: 'absolute',
    left: THUMB_SIZE / 2,
    height: TRACK_HEIGHT,
    borderRadius: TRACK_HEIGHT / 2,
    backgroundColor: colors.accent,
  },
  thumb: {
    position: 'absolute',
    left: 0,
    width: THUMB_SIZE,
    height: THUMB_SIZE,
    borderRadius: THUMB_SIZE / 2,
    backgroundColor: colors.text,
  },
});
