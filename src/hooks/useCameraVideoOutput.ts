import { useMemo } from 'react';
import { VisionCamera, type CameraVideoOutput } from 'react-native-vision-camera';

import type { QualityPreset } from '../engine/quality';

/**
 * Create the VisionCamera video output for a quality preset.
 *
 * Built on `VisionCamera.createVideoOutput` directly (instead of
 * `useVideoOutput`) so 4K presets can opt into higher-resolution codecs on
 * Android through `enableHigherResolutionCodecs`. A new native output is
 * created only when the resolution, bitrate, or audio setting changes. The
 * output is persistent so the camera can be flipped mid-take.
 */
export function useCameraVideoOutput(
  preset: QualityPreset,
  enableAudio: boolean,
): CameraVideoOutput {
  const { width, height } = preset.resolution;
  const { bitRate } = preset;
  const highResolution = Math.max(width, height) >= 2160;

  return useMemo(
    () =>
      VisionCamera.createVideoOutput({
        targetResolution: { width, height },
        targetBitRate: bitRate,
        enableAudio,
        enableHigherResolutionCodecs: highResolution,
        // Keeps a take recording while switching between front and back
        // cameras (CameraX persistent recording on Android, an
        // AVAssetWriter pipeline on iOS that can also pause on any iOS).
        enablePersistentRecorder: true,
        fileType: 'mp4',
      }),
    [width, height, bitRate, enableAudio, highResolution],
  );
}
