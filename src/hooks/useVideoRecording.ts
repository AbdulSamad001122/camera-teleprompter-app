import { useCallback, useEffect, useReducer, useRef } from 'react';
import type { CameraVideoOutput } from 'react-native-vision-camera';

import {
  initialRecordingState,
  recordingReducer,
  type RecordingStatus,
} from '../engine/recordingMachine';
import { saveRecordingToGallery, type GallerySaveResult } from '../services/gallery';
import { hapticImpact, hapticSelection, hapticSuccess } from '../utils/haptics';

export interface VideoRecordingCallbacks {
  /** Called after the finished file was saved (or failed to save). */
  onSaved?: (result: GallerySaveResult) => void;
  /** Called with a user-presentable message whenever a take fails. */
  onError?: (message: string, error: unknown) => void;
}

export interface VideoRecordingController {
  status: RecordingStatus;
  countdown: number | null;
  startedAt: number | null;
  /** Start the 3 second countdown; ignored unless idle. */
  start: () => void;
  /** Cancel a running countdown; ignored once recording has started. */
  cancel: () => void;
  /** Stop the active take; ignored unless actually recording. */
  stop: () => void;
}

/**
 * Owns the recording lifecycle: 3-2-1 countdown, VisionCamera recorder
 * creation, stopping, gallery save, and all error/race handling. The native
 * recorder is single-use, so a fresh one is created for every take.
 */
export function useVideoRecording(
  videoOutput: CameraVideoOutput | null,
  callbacks: VideoRecordingCallbacks = {},
): VideoRecordingController {
  const [state, dispatch] = useReducer(recordingReducer, initialRecordingState);

  const stateRef = useRef(state);
  const callbacksRef = useRef(callbacks);
  const videoOutputRef = useRef(videoOutput);
  const recorderRef = useRef<Awaited<ReturnType<CameraVideoOutput['createRecorder']>> | null>(null);
  const attemptRef = useRef(0);
  const startingRef = useRef(false);
  const stopRequestedRef = useRef(false);
  const mountedRef = useRef(true);

  // Keep latest values reachable from async native callbacks.
  useEffect(() => {
    stateRef.current = state;
    callbacksRef.current = callbacks;
    videoOutputRef.current = videoOutput;
  });

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      // Invalidate every in-flight native callback from this component.
      attemptRef.current += 1;
    };
  }, []);

  const failTake = useCallback((message: string, error: unknown) => {
    attemptRef.current += 1;
    startingRef.current = false;
    stopRequestedRef.current = false;
    recorderRef.current = null;
    if (mountedRef.current) {
      dispatch({ type: 'FAILED' });
      console.warn('[recording]', message, error);
      callbacksRef.current.onError?.(message, error);
    }
  }, []);

  const finalizeTake = useCallback(async (filePath: string, attempt: number) => {
    if (!mountedRef.current || attempt !== attemptRef.current) return;
    recorderRef.current = null;
    dispatch({ type: 'FINALIZE' });

    try {
      const result = await saveRecordingToGallery(filePath);
      if (mountedRef.current && attempt === attemptRef.current) {
        callbacksRef.current.onSaved?.(result);
      }
    } catch (error) {
      if (mountedRef.current && attempt === attemptRef.current) {
        console.warn('[recording] Saving failed.', error);
        callbacksRef.current.onError?.('Couldn’t save the recording to your gallery.', error);
      }
    } finally {
      if (mountedRef.current && attempt === attemptRef.current) {
        stopRequestedRef.current = false;
        dispatch({ type: 'FINISHED' });
      }
    }
  }, []);

  const beginTake = useCallback(async () => {
    if (startingRef.current) return;
    if (stateRef.current.status !== 'countdown' || stateRef.current.countdown !== 0) return;

    const output = videoOutputRef.current;
    if (!output) {
      failTake('The camera is not ready yet.', new Error('Video output unavailable'));
      return;
    }

    startingRef.current = true;
    const attempt = attemptRef.current;
    dispatch({ type: 'BEGIN_START' });

    try {
      const recorder = await output.createRecorder({});
      if (!mountedRef.current || attempt !== attemptRef.current) return;
      recorderRef.current = recorder;

      const startPromise = recorder.startRecording(
        (filePath) => {
          if (attempt === attemptRef.current) {
            void finalizeTake(filePath, attempt);
          }
        },
        (error) => {
          if (attempt === attemptRef.current) {
            failTake('Recording failed unexpectedly. Please try again.', error);
          }
        },
      );

      // The native start request is now in flight. Mark the take as live right
      // away instead of waiting for VisionCamera's start promise, which can
      // stay pending on some devices after the recorder has already begun;
      // that used to leave the teleprompter stuck in `starting` and never
      // scrolling. A genuine start failure still rejects below and resets.
      if (!mountedRef.current || attempt !== attemptRef.current) return;
      startingRef.current = false;
      dispatch({ type: 'STARTED', at: Date.now() });
      hapticSuccess();
      await startPromise;
    } catch (error) {
      if (attempt === attemptRef.current) {
        failTake('Couldn’t start recording. Please try again.', error);
      }
    } finally {
      startingRef.current = false;
    }
  }, [failTake, finalizeTake]);

  // 3-2-1 countdown timer; when it reaches zero the native recorder starts.
  useEffect(() => {
    if (state.status !== 'countdown' || state.countdown === null) return;
    if (state.countdown <= 0) {
      void beginTake();
      return;
    }
    hapticImpact('light');
    const timer = setTimeout(() => dispatch({ type: 'TICK' }), 1000);
    return () => clearTimeout(timer);
  }, [state.status, state.countdown, beginTake]);

  const start = useCallback(() => {
    if (stateRef.current.status !== 'idle') return;
    if (!videoOutputRef.current) {
      callbacksRef.current.onError?.('The camera is not ready yet.', new Error('Video output unavailable'));
      return;
    }
    attemptRef.current += 1;
    stopRequestedRef.current = false;
    dispatch({ type: 'START_COUNTDOWN' });
    hapticImpact('medium');
  }, []);

  const cancel = useCallback(() => {
    if (stateRef.current.status !== 'countdown') return;
    attemptRef.current += 1;
    dispatch({ type: 'CANCEL_COUNTDOWN' });
    hapticSelection();
  }, []);

  const stop = useCallback(() => {
    if (stateRef.current.status !== 'recording' || stopRequestedRef.current) return;
    const recorder = recorderRef.current;
    if (!recorder) return;
    stopRequestedRef.current = true;
    dispatch({ type: 'STOP' });
    void recorder.stopRecording().catch((error: unknown) => {
      failTake('Couldn’t stop the recording cleanly.', error);
    });
  }, [failTake]);

  return {
    status: state.status,
    countdown: state.countdown,
    startedAt: state.startedAt,
    start,
    cancel,
    stop,
  };
}
