import { memo, useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { Camera, type CameraDevice, type CameraVideoOutput, type Constraint } from 'react-native-vision-camera';

export interface CameraStageProps {
  device: CameraDevice | undefined;
  videoOutput: CameraVideoOutput;
  fps: number;
  /** Front camera preview should read like a mirror (saved video stays unmirrored). */
  mirrored: boolean;
  /** False while the app is in the background, which releases the camera. */
  isActive: boolean;
  onError: (error: Error) => void;
}

/**
 * Full-screen camera preview.
 *
 * The session records with `mirrorMode="off"` so the video file is never
 * mirrored. On the front camera the preview view itself is flipped with
 * `scaleX: -1`, giving the familiar mirror preview while keeping the saved
 * recording clean.
 */
export const CameraStage = memo(function CameraStage({
  device,
  videoOutput,
  fps,
  mirrored,
  isActive,
  onError,
}: CameraStageProps) {
  const outputs = useMemo(() => [videoOutput], [videoOutput]);
  const constraints = useMemo<Constraint[]>(() => [{ fps }], [fps]);

  if (!device) {
    return <View style={styles.placeholder} pointerEvents="none" />;
  }

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <Camera
        style={[StyleSheet.absoluteFill, mirrored && styles.mirrored]}
        device={device}
        isActive={isActive}
        outputs={outputs}
        constraints={constraints}
        mirrorMode="off"
        orientationSource="interface"
        onError={onError}
      />
    </View>
  );
});

const styles = StyleSheet.create({
  placeholder: {
    ...StyleSheet.absoluteFill,
    backgroundColor: '#05060A',
  },
  mirrored: {
    transform: [{ scaleX: -1 }],
  },
});
