import { useCallback, useEffect, useRef, type ReactNode } from 'react';
import { Pressable, View, type StyleProp, type ViewStyle } from 'react-native';

import { hapticSelection } from '../utils/haptics';

/** Delay before a held button starts repeating. */
export const STEP_REPEAT_DELAY_MS = 350;
/** Interval between repeats while the button stays held. */
export const STEP_REPEAT_INTERVAL_MS = 90;

export interface StepButtonProps {
  /** Applies one step. Called once per tap, and repeatedly while held. */
  onStep: () => void;
  /** Called when a tap or a hold ends, so the value can be saved. */
  onCommit?: () => void;
  disabled?: boolean;
  accessibilityLabel: string;
  testID: string;
  style?: StyleProp<ViewStyle>;
  /** Style of the touch-guard wrapper (e.g. `flex: 1` inside a row). */
  containerStyle?: StyleProp<ViewStyle>;
  pressedStyle?: StyleProp<ViewStyle>;
  disabledStyle?: StyleProp<ViewStyle>;
  hitSlop?: number;
  children: ReactNode;
}

/**
 * A −/+ button: one tap applies one step, holding it repeats the step until
 * release. Each step is a single cheap state update, unlike a slider that
 * re-renders the whole screen on every pixel of a drag.
 *
 * The wrapper always claims the touch so a tap on a dimmed button (at the
 * minimum or maximum) never falls through to the full-screen hold layer.
 */
export function StepButton({
  onStep,
  onCommit,
  disabled = false,
  accessibilityLabel,
  testID,
  style,
  containerStyle,
  pressedStyle,
  disabledStyle,
  hitSlop = 4,
  children,
}: StepButtonProps) {
  const repeatRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const repeatingRef = useRef(false);
  const onStepRef = useRef(onStep);
  const onCommitRef = useRef(onCommit);

  useEffect(() => {
    onStepRef.current = onStep;
    onCommitRef.current = onCommit;
  }, [onStep, onCommit]);

  const stopRepeat = useCallback(() => {
    if (repeatRef.current) clearInterval(repeatRef.current);
    repeatRef.current = null;
    const wasRepeating = repeatingRef.current;
    repeatingRef.current = false;
    return wasRepeating;
  }, []);

  // Reaching the limit disables the button mid-hold, and a disabled
  // Pressable may never report the release, so stop (and save) here too.
  useEffect(() => {
    if (disabled && stopRepeat()) onCommitRef.current?.();
  }, [disabled, stopRepeat]);

  useEffect(() => () => void stopRepeat(), [stopRepeat]);

  const handleLongPress = useCallback(() => {
    stopRepeat();
    repeatingRef.current = true;
    hapticSelection();
    onStepRef.current();
    repeatRef.current = setInterval(() => onStepRef.current(), STEP_REPEAT_INTERVAL_MS);
  }, [stopRepeat]);

  const handlePress = useCallback(() => {
    // A hold already applied its steps; only a plain tap steps here.
    if (repeatingRef.current) return;
    hapticSelection();
    onStepRef.current();
    onCommitRef.current?.();
  }, []);

  const handlePressOut = useCallback(() => {
    if (stopRepeat()) onCommitRef.current?.();
  }, [stopRepeat]);

  return (
    <View
      onStartShouldSetResponder={() => true}
      testID={`${testID}-guard`}
      style={containerStyle}
    >
      <Pressable
        onPress={handlePress}
        onLongPress={handleLongPress}
        onPressOut={handlePressOut}
        delayLongPress={STEP_REPEAT_DELAY_MS}
        disabled={disabled}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        accessibilityState={{ disabled }}
        hitSlop={hitSlop}
        testID={testID}
        style={({ pressed }) => [
          style,
          disabled && disabledStyle,
          pressed && !disabled && pressedStyle,
        ]}
      >
        {children}
      </Pressable>
    </View>
  );
}
