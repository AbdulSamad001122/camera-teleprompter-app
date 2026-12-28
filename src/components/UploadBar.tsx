import { useEffect, useState } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';

import { greenTheme } from '../theme';

/** About as long as one piece of an upload takes, so the bar keeps moving. */
const GLIDE_MS = 1000;

/**
 * A thin line along the bottom of its parent that glides to `progress` (0–1).
 * Give it the take as `key`: the next take starts at the left again.
 */
export function UploadBar({ progress }: { progress: number }) {
  const [shown] = useState(() => new Animated.Value(progress));
  useEffect(() => {
    const glide = Animated.timing(shown, {
      toValue: progress,
      duration: GLIDE_MS,
      easing: Easing.linear,
      useNativeDriver: true,
    });
    glide.start();
    return () => glide.stop();
  }, [shown, progress]);

  return (
    <View style={styles.track} pointerEvents="none" testID="upload-bar">
      <Animated.View style={[styles.bar, { transform: [{ scaleX: shown }] }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  track: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 3,
    backgroundColor: greenTheme.track,
  },
  bar: {
    flex: 1,
    transformOrigin: 'left',
    backgroundColor: greenTheme.accentBright,
  },
});
