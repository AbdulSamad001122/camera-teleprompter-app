import { memo } from 'react';
import { StyleSheet, Text, View, useWindowDimensions } from 'react-native';

import { formatRoll } from '../engine/level';
import { useDeviceRoll } from '../hooks/useDeviceRoll';

/** Face outline width as a share of the screen width. */
const FACE_WIDTH_RATIO = 0.46;
/** Height of the face outline relative to its width (a face is taller than wide). */
const FACE_ASPECT = 1.32;
/** Vertical centre of the face outline, as a share of the screen height. */
const FACE_CENTER_Y_RATIO = 0.47;
/** Length of the level line as a share of the screen width. */
const LEVEL_LINE_RATIO = 0.78;
/** The fixed "straight" marks either side of the face. */
const LEVEL_MARK_LENGTH = 18;
const LEVEL_GREEN = '#22C55E';

/**
 * Framing aid drawn over the camera preview: a thin vertical line through
 * the middle of the screen and a soft face outline centred on it. Line your
 * nose up with the line to stay horizontally centred.
 *
 * A level line through the middle of the face shows how far the camera is
 * tilted: it stays parallel to the real horizon as the phone turns, with the
 * angle beside it, and turns green and straight once the camera is level.
 *
 * It is a plain view on top of the preview, so it never appears in the saved
 * video, and it ignores touches so holding the screen still works through it.
 */
export const CenterGuide = memo(function CenterGuide({
  showFace = true,
  showLevel = true,
  levelActive = true,
}: {
  /** The centre line and face outline. */
  showFace?: boolean;
  /** The level line (each can be switched off in Settings). */
  showLevel?: boolean;
  /** Read the tilt sensor (off while the app is in the background). */
  levelActive?: boolean;
}) {
  const { width, height } = useWindowDimensions();
  const faceWidth = Math.round(width * FACE_WIDTH_RATIO);
  const faceHeight = Math.round(faceWidth * FACE_ASPECT);
  const faceCenterY = Math.round(height * FACE_CENTER_Y_RATIO);
  const faceTop = Math.round(faceCenterY - faceHeight / 2);

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none" testID="framing-guides">
      {showFace ? (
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
      ) : null}
      {showLevel ? (
        <LevelLine
          active={levelActive}
          width={width}
          centerY={faceCenterY}
          faceWidth={faceWidth}
        />
      ) : null}
    </View>
  );
});

interface LevelLineProps {
  active: boolean;
  width: number;
  centerY: number;
  faceWidth: number;
}

/** Its own component so only the line re-renders as the phone moves. */
function LevelLine({ active, width, centerY, faceWidth }: LevelLineProps) {
  const reading = useDeviceRoll(active);
  if (reading === null) return null;

  const { roll, level } = reading;
  const length = Math.round(width * LEVEL_LINE_RATIO);
  // The screen turns with the phone, so the horizon turns the other way.
  const rotation = level ? 0 : -roll;
  const color = level ? LEVEL_GREEN : 'rgba(255, 255, 255, 0.7)';
  const markColor = level ? LEVEL_GREEN : 'rgba(255, 255, 255, 0.55)';
  const markGap = faceWidth / 2 + 10;

  return (
    <>
      {/* Fixed marks: where the line sits when the camera is straight. */}
      {[-1, 1].map((side) => (
        <View
          key={side}
          testID={side < 0 ? 'level-mark-left' : 'level-mark-right'}
          style={[
            styles.levelMark,
            {
              top: centerY - 1,
              left:
                side < 0
                  ? width / 2 - markGap - LEVEL_MARK_LENGTH
                  : width / 2 + markGap,
              backgroundColor: markColor,
            },
          ]}
        />
      ))}
      <View
        testID="level-line"
        accessibilityLabel={level ? 'Camera is level' : `Camera tilted ${formatRoll(roll)}`}
        style={[
          styles.levelLine,
          {
            width: length,
            left: (width - length) / 2,
            top: centerY - (level ? 1.5 : 1),
            height: level ? 3 : 2,
            backgroundColor: color,
            transform: [{ rotate: `${rotation}deg` }],
          },
        ]}
      />
      <View style={[styles.levelBadge, { top: centerY + 10 }]}>
        <Text
          testID="level-label"
          style={[styles.levelText, level && styles.levelTextOk]}
        >
          {level ? 'Level' : formatRoll(roll)}
        </Text>
      </View>
    </>
  );
}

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
  levelMark: {
    position: 'absolute',
    width: LEVEL_MARK_LENGTH,
    height: 2,
    borderRadius: 1,
  },
  levelLine: {
    position: 'absolute',
    borderRadius: 2,
    shadowColor: '#000',
    shadowOpacity: 0.4,
    shadowRadius: 2,
    shadowOffset: { width: 0, height: 0 },
    elevation: 1,
  },
  levelBadge: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
  },
  levelText: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10,
    overflow: 'hidden',
    backgroundColor: 'rgba(0, 0, 0, 0.35)',
    color: 'rgba(255, 255, 255, 0.9)',
    fontSize: 12,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  levelTextOk: {
    color: LEVEL_GREEN,
  },
  face: {
    position: 'absolute',
    borderWidth: 2,
    borderStyle: 'dashed',
    borderColor: 'rgba(255, 255, 255, 0.5)',
  },
});
