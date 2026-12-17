import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Easing,
  Pressable,
  StyleSheet,
  View,
} from 'react-native';

import type { RecordingStatus } from '../engine/recordingMachine';
import { colors } from '../theme';

const BUTTON_SIZE = 78;

export interface RecordButtonProps {
  status: RecordingStatus;
  onPress: () => void;
  /** Disabled while idle if the camera is not ready. */
  recordDisabled?: boolean;
}

/**
 * Primary capture button. Idle: white ring with red dot. Recording: pulsing
 * red ring with a rounded stop square. Busy states show a spinner.
 *
 * Uses React Native's built-in Animated API rather than Reanimated so the
 * capture controls do not depend on the worklets runtime.
 */
export function RecordButton({ status, onPress, recordDisabled = false }: RecordButtonProps) {
  const isRecording = status === 'recording';
  const busy =
    status === 'countdown' ||
    status === 'starting' ||
    status === 'stopping' ||
    status === 'saving';
  const isDisabled = busy || (status === 'idle' && recordDisabled);

  const [pulseProgress] = useState(() => new Animated.Value(0));

  useEffect(() => {
    if (!isRecording) {
      pulseProgress.stopAnimation();
      pulseProgress.setValue(0);
      return;
    }
    pulseProgress.setValue(0);
    const loop = Animated.loop(
      Animated.timing(pulseProgress, {
        toValue: 1,
        duration: 1300,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      }),
    );
    loop.start();
    return () => {
      loop.stop();
      pulseProgress.setValue(0);
    };
  }, [isRecording, pulseProgress]);

  const pulseStyle = {
    opacity: pulseProgress.interpolate({
      inputRange: [0, 1],
      outputRange: [0.5, 0],
    }),
    transform: [
      {
        scale: pulseProgress.interpolate({
          inputRange: [0, 1],
          outputRange: [1, 1.5],
        }),
      },
    ],
  };

  const accessibilityLabel = isRecording ? 'Stop recording' : 'Start recording';

  return (
    <View style={styles.wrapper} pointerEvents="box-none">
      <Animated.View pointerEvents="none" style={[styles.pulseRing, pulseStyle]} />
      <Pressable
        testID="record-button"
        onPress={onPress}
        disabled={isDisabled}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        accessibilityHint={isRecording ? undefined : 'Starts a 3 second countdown before recording begins'}
        accessibilityState={{ disabled: isDisabled, busy }}
        hitSlop={8}
        style={({ pressed }) => [
          styles.button,
          isDisabled && styles.disabled,
          pressed && !isDisabled && styles.pressed,
        ]}
      >
        {busy ? (
          <ActivityIndicator color={colors.text} />
        ) : isRecording ? (
          <View style={styles.stopSquare} testID="record-stop-icon" />
        ) : (
          <View style={styles.recordDot} testID="record-dot-icon" />
        )}
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    width: BUTTON_SIZE,
    height: BUTTON_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pulseRing: {
    position: 'absolute',
    width: BUTTON_SIZE,
    height: BUTTON_SIZE,
    borderRadius: BUTTON_SIZE / 2,
    borderWidth: 3,
    borderColor: colors.accent,
  },
  button: {
    width: BUTTON_SIZE,
    height: BUTTON_SIZE,
    borderRadius: BUTTON_SIZE / 2,
    borderWidth: 4,
    borderColor: 'rgba(255, 255, 255, 0.95)',
    backgroundColor: 'rgba(10, 11, 16, 0.35)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: {
    transform: [{ scale: 0.93 }],
  },
  disabled: {
    opacity: 0.55,
  },
  recordDot: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: colors.accent,
  },
  stopSquare: {
    width: 30,
    height: 30,
    borderRadius: 9,
    backgroundColor: colors.accent,
  },
});
