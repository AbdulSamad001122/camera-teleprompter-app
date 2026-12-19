import { memo, useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { Camera, type CameraDevice, type CameraVideoOutput, type Constraint } from 'react-native-vision-camera';

export interface CameraStageProps {
  device: CameraDevice | undefined;
  videoOutput: CameraVideoOutput;
  fps: number;
  /**
   * Front camera: the saved video is mirrored, while the preview on screen
   * shows the true (unmirrored) view.
   */
  mirrored: boolean;
  /** False while the app is in the background, which releases the camera. */
  isActive: boolean;
  onError: (error: Error) => void;
}

/**
 * Full-screen camera preview.
 *
 * VisionCamera applies one `mirrorMode` to every output, the preview
 * included. On the front camera it is `"on"`, so the recorded file is
 * mirrored; the preview view is then flipped back with `scaleX: -1`, so while
 * recording the screen shows the true view (raise your right hand and it
 * appears on the left). The back camera is never mirrored.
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
        mirrorMode={mirrored ? 'on' : 'off'}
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
