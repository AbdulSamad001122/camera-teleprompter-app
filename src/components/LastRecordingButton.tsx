import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { Image, Pressable, StyleSheet, View } from 'react-native';

import { isContentUri } from '../services/gallery';
import { colors, radii } from '../theme';

export const LAST_RECORDING_SIZE = 50;

export interface LastRecordingButtonProps {
  /** Gallery id of the latest take, or null before the first one. */
  assetId: string | null;
  disabled: boolean;
  onPress: () => void;
}

/**
 * Small thumbnail of the latest saved take, like the gallery shortcut in most
 * camera apps; tapping it opens the video in the gallery. On Android the
 * media URI renders a video frame; elsewhere (or if the video was deleted)
 * it falls back to a play icon. Renders an empty slot of the same size when
 * there is no recording yet.
 */
export function LastRecordingButton({ assetId, disabled, onPress }: LastRecordingButtonProps) {
  // Remember which id failed to load, so a newer take gets a fresh try.
  const [failedId, setFailedId] = useState<string | null>(null);

  if (!assetId) return <View style={styles.slot} testID="last-recording-empty" />;

  const showImage = isContentUri(assetId) && failedId !== assetId;

  return (
    // The wrapper claims the touch so it never reaches the hold layer.
    <View onStartShouldSetResponder={() => true} testID="last-recording-guard">
      <Pressable
        onPress={onPress}
        disabled={disabled}
        accessibilityRole="button"
        accessibilityLabel="Open your latest recording in the gallery"
        accessibilityState={{ disabled }}
        hitSlop={4}
        testID="last-recording-button"
        style={({ pressed }) => [
          styles.slot,
          styles.button,
          disabled && styles.disabled,
          pressed && !disabled && styles.pressed,
        ]}
      >
        {showImage ? (
          <Image
            key={assetId}
            source={{ uri: assetId }}
            style={styles.image}
            resizeMode="cover"
            onError={() => setFailedId(assetId)}
            testID="last-recording-thumbnail"
          />
        ) : (
          <Ionicons name="play" size={20} color={colors.text} testID="last-recording-icon" />
        )}
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  slot: {
    width: LAST_RECORDING_SIZE,
    height: LAST_RECORDING_SIZE,
  },
  button: {
    borderRadius: radii.md,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
    borderWidth: 2,
    borderColor: 'rgba(255, 255, 255, 0.85)',
  },
  image: {
    ...StyleSheet.absoluteFill,
  },
  pressed: {
    opacity: 0.75,
    transform: [{ scale: 0.95 }],
  },
  disabled: {
    opacity: 0.4,
  },
});
