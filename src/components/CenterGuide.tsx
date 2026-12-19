import { memo } from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';

/** Face outline width as a share of the screen width. */
const FACE_WIDTH_RATIO = 0.46;
/** Height of the face outline relative to its width (a face is taller than wide). */
const FACE_ASPECT = 1.32;
/** Vertical centre of the face outline, as a share of the screen height. */
const FACE_CENTER_Y_RATIO = 0.47;

/**
 * Framing aid drawn over the camera preview: a thin vertical line through
 * the middle of the screen and a soft face outline centred on it. Line your
 * nose up with the line to stay horizontally centred.
 *
 * It is a plain view on top of the preview, so it never appears in the saved
 * video, and it ignores touches so holding the screen still works through it.
 */
export const CenterGuide = memo(function CenterGuide() {
  const { width, height } = useWindowDimensions();
  const faceWidth = Math.round(width * FACE_WIDTH_RATIO);
  const faceHeight = Math.round(faceWidth * FACE_ASPECT);
  const faceTop = Math.round(height * FACE_CENTER_Y_RATIO - faceHeight / 2);

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none" testID="center-guide">
      {/* A dark halo under a light line keeps it visible on any background. */}
      <View style={[styles.lineHalo, { left: width / 2 - 1.5 }]} />
      <View style={[styles.line, { left: width / 2 - 0.75 }]} testID="center-guide-line" />
      <View
        testID="center-guide-face"
        style={[
          styles.face,
          {
            width: faceWidth,
            height: faceHeight,
            borderRadius: faceWidth,
            top: faceTop,
            left: (width - faceWidth) / 2,
          },
        ]}
      />
    </View>
  );
});

const styles = StyleSheet.create({
  line: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: 1.5,
    backgroundColor: 'rgba(255, 255, 255, 0.45)',
  },
  lineHalo: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: 3,
    backgroundColor: 'rgba(0, 0, 0, 0.18)',
  },
  face: {
    position: 'absolute',
    borderWidth: 2,
    borderStyle: 'dashed',
    borderColor: 'rgba(255, 255, 255, 0.5)',
  },
});
