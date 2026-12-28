import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';

import { colors, greenTheme, radii } from '../theme';

export interface BestTakePopupProps {
  /** `ask`: a hold marks the take. `done`: it has been marked. */
  phase: 'ask' | 'done';
  /** How long the question stays, for the line that runs out. */
  askMs: number;
}

/**
 * Shown after a take that was stopped with the remote. The phone is out of
 * reach then, so the text is large and the remote answers it, not a touch.
 */
export function BestTakePopup({ phase, askMs }: BestTakePopupProps) {
  const done = phase === 'done';
  return (
    <View pointerEvents="none" style={styles.fill}>
      <View
        testID="best-take-popup"
        accessibilityRole="alert"
        accessibilityLiveRegion="polite"
        style={styles.card}
      >
        <Ionicons name={done ? 'star' : 'star-outline'} size={52} color={colors.pause} />
        <Text style={styles.title} maxFontSizeMultiplier={1.2}>
          {done ? 'Saved to best takes' : 'Good take?'}
        </Text>
        {done ? null : (
          <>
            <Text style={styles.hint} maxFontSizeMultiplier={1.2}>
              The take is saved
            </Text>
            <Text style={styles.body} maxFontSizeMultiplier={1.2}>
              Hold the remote to mark it as best
            </Text>
            <Text style={styles.hint} maxFontSizeMultiplier={1.2}>
              Click once to close
            </Text>
            <TimeLeft ms={askMs} />
          </>
        )}
      </View>
    </View>
  );
}

function TimeLeft({ ms }: { ms: number }) {
  const [left] = useState(() => new Animated.Value(1));
  useEffect(() => {
    const run = Animated.timing(left, {
      toValue: 0,
      duration: ms,
      easing: Easing.linear,
      useNativeDriver: true,
    });
    run.start();
    return () => run.stop();
  }, [left, ms]);
  return <Animated.View style={[styles.timeLeft, { transform: [{ scaleX: left }] }]} />;
}

const styles = StyleSheet.create({
  fill: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  card: {
    alignItems: 'center',
    width: '100%',
    maxWidth: 420,
    paddingHorizontal: 20,
    paddingVertical: 24,
    borderRadius: radii.lg,
    overflow: 'hidden',
    backgroundColor: 'rgba(11, 12, 13, 0.92)',
  },
  title: {
    marginTop: 8,
    color: colors.text,
    fontSize: 34,
    fontWeight: '800',
    textAlign: 'center',
  },
  body: {
    marginTop: 8,
    color: colors.text,
    fontSize: 22,
    fontWeight: '600',
    textAlign: 'center',
  },
  hint: {
    marginTop: 10,
    color: greenTheme.textSecondary,
    fontSize: 17,
    textAlign: 'center',
  },
  timeLeft: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 5,
    backgroundColor: colors.pause,
  },
});
