import { memo, useCallback, useEffect, useMemo, useRef } from 'react';
import { StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import {
  Camera,
  type CameraDevice,
  type CameraRef,
  type CameraVideoOutput,
  type Constraint,
  type MeteringMode,
} from 'react-native-vision-camera';

import { FACE_METERING_POINT, resolveExposureBias } from '../engine/cameraExposure';
import { resolveZoom } from '../engine/cameraZoom';

export interface CameraStageProps {
  device: CameraDevice | undefined;
  videoOutput: CameraVideoOutput;
  fps: number;
  /** False while the app is in the background, which releases the camera. */
  isActive: boolean;
  /** Brightness in exposure stops (EV); clamped to what the device supports. */
  brightness?: number;
  /** Framing zoom (1.0× = full sensor view); clamped to the device's range. */
  zoom?: number;
  /** Prefer the lower-noise binned sensor mode (off for 4K). */
  lowNoise?: boolean;
  /** Save front-camera videos flipped, not as the preview shows them. */
  flipSavedVideo?: boolean;
  onError: (error: Error) => void;
}

/**
 * Session constraints for a target frame rate.
 *
 * At 30 fps no FPS constraint is sent. Asking for exactly 30 makes the
 * Android camera pick a fixed 30-30 range, which caps every frame's exposure
 * at 1/30 s; indoors the sensor then cranks up gain and the video comes out
 * dark and noisy. Leaving it open lets auto-exposure use the device's default
 * variable range (like the built-in camera app) and dip slightly in dim light
 * for a brighter, cleaner picture. Higher rates (60 fps) are still requested.
 */
export function cameraConstraints(fps: number, lowNoise = true): Constraint[] {
  const constraints: Constraint[] = fps > 30 ? [{ fps }] : [];
  // Binned sensor readout: neighbouring pixels combined, so less grain
  // indoors. (CameraX on Android already bins every stream; this matters on
  // iOS.) Skipped for 4K, where binning could cost the resolution.
  if (lowNoise) constraints.push({ binned: true });
  return constraints;
}

/**
 * Full-screen camera preview.
 *
 * The front preview is always a mirror (your right hand is on the right), like
 * a phone's own selfie camera. The saved video looks the same as the preview,
 * unless `flipSavedVideo` is on: then it shows you as other people see you,
 * so text reads correctly. The back camera is never mirrored.
 *
 * Never flip this view with a `scaleX: -1` style: the platform already
 * mirrors the front preview itself, and Android draws it on a SurfaceView,
 * which cannot be relied on to follow a flipping style.
 */
export const CameraStage = memo(function CameraStage({
  device,
  videoOutput,
  fps,
  isActive,
  brightness = 0,
  zoom = 1,
  lowNoise = true,
  flipSavedVideo = false,
  onError,
}: CameraStageProps) {
  const cameraRef = useRef<CameraRef>(null);
  const sizeRef = useRef({ width: 0, height: 0 });
  const exposure = resolveExposureBias(brightness, device);
  const resolvedZoom = resolveZoom(zoom, device);

  const handleLayout = useCallback((event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    sizeRef.current = { width, height };
  }, []);

  // Face-priority exposure: once the camera runs, meter exposure, focus and
  // white balance on where the face sits (the face guide), instead of
  // averaging the whole frame. A bright wall then no longer darkens the face.
  // 'continuous' keeps following that spot as the light changes; 'steady'
  // adjusts smoothly so a take never jumps.
  // The exposure bias is applied once the camera is running (setting it
  // earlier is rejected by CameraX with "Camera is not active").
  const startedRef = useRef(false);
  const exposureRef = useRef(exposure);
  const applyExposure = useCallback((bias: number | undefined) => {
    const controller = cameraRef.current?.controller;
    if (!controller || bias === undefined) return;
    controller.setExposureBias(bias).catch(() => {
      // Best effort: the camera keeps its automatic exposure.
    });
  }, []);

  useEffect(() => {
    exposureRef.current = exposure;
    if (startedRef.current) applyExposure(exposure);
  }, [exposure, applyExposure]);

  // Zoom follows the same rule: applied once the camera is running.
  const zoomRef = useRef(resolvedZoom);
  const applyZoom = useCallback((value: number | undefined) => {
    const controller = cameraRef.current?.controller;
    if (!controller || value === undefined) return;
    controller.setZoom(value).catch(() => {
      // Best effort: the camera keeps its current framing.
    });
  }, []);

  useEffect(() => {
    zoomRef.current = resolvedZoom;
    if (startedRef.current) applyZoom(resolvedZoom);
  }, [resolvedZoom, applyZoom]);

  const meterOnFace = useCallback(() => {
    const camera = cameraRef.current;
    const { width, height } = sizeRef.current;
    if (!camera || !device || width === 0 || height === 0) return;
    const modes: MeteringMode[] = [];
    if (device.supportsExposureMetering) modes.push('AE');
    if (device.supportsFocusMetering) modes.push('AF');
    if (device.supportsWhiteBalanceMetering) modes.push('AWB');
    if (modes.length === 0) return;
    camera
      .focusTo(
        { x: width * FACE_METERING_POINT.x, y: height * FACE_METERING_POINT.y },
        { modes, responsiveness: 'steady', adaptiveness: 'continuous', autoResetAfter: null },
      )
      .catch(() => {
        // Metering is a best-effort improvement; plain auto-exposure remains.
      });
  }, [device]);

  const handleStarted = useCallback(() => {
    startedRef.current = true;
    applyExposure(exposureRef.current);
    applyZoom(zoomRef.current);
    meterOnFace();
  }, [applyExposure, applyZoom, meterOnFace]);

  const handleStopped = useCallback(() => {
    startedRef.current = false;
  }, []);

  // Every new session (another quality or `flipSavedVideo`) comes with a new
  // controller that knows nothing of the zoom and brightness. It can arrive
  // after `onStarted`, or without one, so apply them again here too.
  const attachCamera = useCallback(
    (camera: CameraRef | null) => {
      cameraRef.current = camera;
      if (camera?.controller && startedRef.current) handleStarted();
    },
    [handleStarted],
  );

  const outputs = useMemo(() => [videoOutput], [videoOutput]);
  const constraints = useMemo(() => cameraConstraints(fps, lowNoise), [fps, lowNoise]);

  if (!device) {
    return <View style={styles.placeholder} pointerEvents="none" />;
  }

  return (
    <View
      style={StyleSheet.absoluteFill}
      pointerEvents="none"
      onLayout={handleLayout}
      testID="camera-stage"
    >
      <Camera
        ref={attachCamera}
        onStarted={handleStarted}
        onStopped={handleStopped}
        style={StyleSheet.absoluteFill}
        device={device}
        isActive={isActive}
        outputs={outputs}
        constraints={constraints}
        // Preview only, whatever the settings say: the platform's default,
        // which mirrors front cameras.
        previewMirrorMode="auto"
        // The recording: 'auto' matches the preview on both cameras, 'off'
        // flips the front camera back.
        mirrorMode={flipSavedVideo ? 'off' : 'auto'}
        // Gentler focus hunting, so refocusing doesn't pulse in the video.
        enableSmoothAutoFocus={device.supportsSmoothAutoFocus === true}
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
});
