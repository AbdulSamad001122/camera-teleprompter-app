import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Easing,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import type { RecordingStatus } from '../engine/recordingMachine';
import { colors, spacing } from '../theme';

export interface CountdownOverlayProps {
  status: RecordingStatus;
  countdown: number | null;
  onCancel: () => void;
  /** Shown under the number instead of "Tap anywhere to cancel". */
  hint?: string;
}

/** Big animated digit that pops in each second of the countdown. */
function CountdownNumber({ value }: { value: number }) {
  const [progress] = useState(() => new Animated.Value(0));

  useEffect(() => {
    progress.setValue(0);
    Animated.timing(progress, {
      toValue: 1,
      duration: 260,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [progress]);

  const animatedStyle = {
    opacity: progress.interpolate({
      inputRange: [0, 0.75, 1],
      outputRange: [0, 1, 1],
    }),
    transform: [
      {
        scale: progress.interpolate({
          inputRange: [0, 1],
          outputRange: [0.6, 1],
        }),
      },
    ],
  };

  return (
    <Animated.Text
      style={[styles.number, animatedStyle]}
      accessibilityLiveRegion="polite"
    >
      {value}
    </Animated.Text>
  );
}

/**
 * Full-screen dim layer shown during the 3-2-1 pre-roll and while the native
 * recorder is starting. Tapping anywhere during the countdown cancels it.
 */
export function CountdownOverlay({
  status,
  countdown,
  onCancel,
  hint = 'Tap anywhere to cancel',
}: CountdownOverlayProps) {
  if (status !== 'countdown' && status !== 'starting') return null;

  const isCountdown = status === 'countdown';
  const showNumber = isCountdown && countdown !== null && countdown > 0;

  return (
    <Pressable
      testID="countdown-overlay"
      style={styles.overlay}
      onPress={isCountdown ? onCancel : undefined}
      disabled={!isCountdown}
      accessibilityRole={isCountdown ? 'button' : undefined}
      accessibilityLabel={isCountdown ? 'Cancel countdown' : undefined}
    >
      <View style={styles.content} pointerEvents="none">
        <Text style={styles.kicker}>{isCountdown ? 'GET READY' : 'STARTING'}</Text>
        {showNumber ? (
          <CountdownNumber key={countdown} value={countdown} />
        ) : (
          <ActivityIndicator size="large" color={colors.text} style={styles.spinner} />
        )}
        <Text style={styles.hint}>
          {isCountdown ? hint : 'Starting the recorder…'}
        </Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: colors.scrim,
    alignItems: 'center',
    justifyContent: 'center',
  },
  content: {
    alignItems: 'center',
    paddingHorizontal: spacing.xxl,
  },
  kicker: {
    color: colors.textSecondary,
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: 2.6,
    marginBottom: 4,
  },
  number: {
    color: colors.text,
    fontSize: 148,
    lineHeight: 168,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
    textShadowColor: 'rgba(0, 0, 0, 0.55)',
    textShadowOffset: { width: 0, height: 6 },
    textShadowRadius: 24,
  },
  spinner: {
    marginVertical: 54,
  },
  hint: {
    marginTop: 2,
    color: colors.textSecondary,
    fontSize: 13,
    fontWeight: '600',
    letterSpacing: 0.3,
    textAlign: 'center',
  },
});
