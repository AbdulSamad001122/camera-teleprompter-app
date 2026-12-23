import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { Platform } from 'react-native';
import type { CameraVideoOutput } from 'react-native-vision-camera';

import {
  initialRecordingState,
  recordingReducer,
  type RecordingStatus,
} from '../engine/recordingMachine';
import {
  discardRecordingFile,
  saveRecordingToGallery,
  type GallerySaveResult,
} from '../services/gallery';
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
  /**
   * Throw the active take away (never saved to the gallery) and count down
   * 3-2-1 to a fresh one. Ignored unless actually recording.
   */
  restart: () => void;
  /**
   * Throw the active take away (never saved to the gallery) and go back to
   * idle. Ignored unless actually recording.
   */
  discard: () => void;
  /**
   * Pause or resume the video file itself (same file, paused part is left
   * out). Idempotent and safe to call on every render; ignored unless a take
   * is recording.
   */
  setVideoPaused: (paused: boolean) => void;
  /** True while the native recorder is paused. */
  videoPaused: boolean;
}

/** Retries for a pause/resume request the recorder rejected (e.g. not started yet). */
const PAUSE_RETRY_MS = 400;
const PAUSE_MAX_RETRIES = 8;
/** Minimum video recorded after a confirmed start before the first pause. */
export const MIN_RECORDED_BEFORE_PAUSE_MS = 1000;
/**
 * If the native start promise never settles (seen on some devices), allow a
 * pause anyway after this long, since the recorder is running by then.
 */
export const NATIVE_START_GRACE_MS = 2000;
/**
 * Longest a restarted take waits for the discarded recorder to finish before
 * starting the new one anyway (it normally finishes within the countdown).
 */
export const DISCARD_WAIT_MS = 4000;

/**
 * VisionCamera can pause a recording on Android. On iOS the standard movie
 * output can only pause from iOS 18, but the persistent recorder this app
 * uses (see useCameraVideoOutput) pauses on any version.
 */
export function isVideoPauseSupported(
  os: string,
  version: unknown,
  persistentRecorder = false,
): boolean {
  if (os !== 'ios' || persistentRecorder) return true;
  const major = Number.parseInt(String(version), 10);
  // Unknown version: try it; the retry cap stops if the recorder refuses.
  return !Number.isFinite(major) || major >= 18;
}

export const VIDEO_PAUSE_SUPPORTED = isVideoPauseSupported(Platform.OS, Platform.Version, true);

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
  // A restarted or deleted take: which attempt is being thrown away, and how to finish
  // it once its recorder reports the file (or fails).
  const discardRef = useRef<{ attempt: number; finish: (filePath?: string) => void } | null>(
    null,
  );
  // Resolves once the discarded recorder is done, so the next one can start.
  const pendingDiscardRef = useRef<Promise<void> | null>(null);

  // Video pause state: what the screen wants vs. what the recorder is in.
  const [videoPaused, setVideoPausedState] = useState(false);
  const wantPausedRef = useRef(false);
  const isPausedRef = useRef(false);
  const pauseBusyRef = useRef(false);
  const pausedAtRef = useRef<number | null>(null);
  // One timer for both retries and "not ready yet" waits; always replaced.
  const pauseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Set when retries ran out; pausing is skipped for the rest of the take.
  const pauseGaveUpRef = useRef(false);
  // When the take went live, and whether the native start was confirmed.
  const liveSinceRef = useRef<number | null>(null);
  const nativeStartedRef = useRef(false);
  // Lets the async pause/resume callbacks re-run the latest sync function.
  const syncRef = useRef<(retriesLeft?: number) => void>(() => {});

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

  const clearPauseTimer = useCallback(() => {
    if (pauseTimerRef.current) {
      clearTimeout(pauseTimerRef.current);
      pauseTimerRef.current = null;
    }
  }, []);

  const schedulePauseSync = useCallback(
    (delayMs: number, retriesLeft?: number) => {
      clearPauseTimer();
      pauseTimerRef.current = setTimeout(() => {
        pauseTimerRef.current = null;
        syncRef.current(retriesLeft);
      }, delayMs);
    },
    [clearPauseTimer],
  );

  const resetVideoPause = useCallback(() => {
    wantPausedRef.current = false;
    isPausedRef.current = false;
    pausedAtRef.current = null;
    pauseGaveUpRef.current = false;
    // `liveSinceRef` / `nativeStartedRef` are per take and owned by
    // `beginTake`. Resetting them here raced the take start: this effect can
    // run after the take went live, which left the pause waiting forever.
    clearPauseTimer();
    if (mountedRef.current) setVideoPausedState(false);
  }, [clearPauseTimer]);

  // Drive the native recorder towards `wantPausedRef`, one request at a time.
  const syncVideoPause = useCallback(
    (retriesLeft: number = PAUSE_MAX_RETRIES) => {
      if (!VIDEO_PAUSE_SUPPORTED || pauseGaveUpRef.current || pauseBusyRef.current) return;
      const recorder = recorderRef.current;
      if (!recorder || stateRef.current.status !== 'recording' || stopRequestedRef.current) return;
      const want = wantPausedRef.current;
      if (want === isPausedRef.current) {
        clearPauseTimer();
        return;
      }

      // Never pause before the recorder has really started and written some
      // video: pausing a recording with no frames yet can leave no valid file
      // (Android) or be silently ignored (iOS).
      if (want) {
        const now = Date.now();
        // Fall back to the reducer's start time; never to "now", which would
        // push the ready time forward on every check.
        const liveSince = liveSinceRef.current ?? stateRef.current.startedAt ?? 0;
        const readyAt = nativeStartedRef.current
          ? liveSince + MIN_RECORDED_BEFORE_PAUSE_MS
          : liveSince + NATIVE_START_GRACE_MS;
        if (now < readyAt) {
          schedulePauseSync(readyAt - now, retriesLeft);
          return;
        }
      }

      clearPauseTimer();
      const attempt = attemptRef.current;
      pauseBusyRef.current = true;
      let succeeded = false;
      if (__DEV__) console.log(`[recording] ${want ? 'pausing' : 'resuming'} the video…`);
      // Wrapped so a synchronous throw from the native call is handled like a
      // rejected promise instead of escaping into React.
      void Promise.resolve()
        .then(() => (want ? recorder.pauseRecording() : recorder.resumeRecording()))
        .then(() => {
          if (attempt !== attemptRef.current || !mountedRef.current) return;
          succeeded = true;
          if (__DEV__) console.log(`[recording] video ${want ? 'paused' : 'resumed'}`);
          isPausedRef.current = want;
          setVideoPausedState(want);
          const now = Date.now();
          if (want) {
            pausedAtRef.current = now;
          } else if (pausedAtRef.current !== null) {
            // Skip the paused span on the REC timer, like the video does.
            dispatch({ type: 'SHIFT_START', by: now - pausedAtRef.current });
            pausedAtRef.current = null;
          }
        })
        .catch((error: unknown) => {
          if (attempt !== attemptRef.current || !mountedRef.current) return;
          console.warn(`[recording] Could not ${want ? 'pause' : 'resume'} the video.`, error);
          if (retriesLeft > 0) {
            schedulePauseSync(PAUSE_RETRY_MS, retriesLeft - 1);
          } else {
            // Stop hammering the native recorder; the script still pauses.
            pauseGaveUpRef.current = true;
          }
        })
        .finally(() => {
          pauseBusyRef.current = false;
          // The wish may have flipped while a successful request was in flight.
          if (
            succeeded &&
            attempt === attemptRef.current &&
            mountedRef.current &&
            wantPausedRef.current !== isPausedRef.current
          ) {
            syncRef.current();
          }
        });
    },
    [clearPauseTimer, schedulePauseSync],
  );

  useEffect(() => {
    syncRef.current = syncVideoPause;
  }, [syncVideoPause]);

  const setVideoPaused = useCallback(
    (paused: boolean) => {
      if (wantPausedRef.current === paused && pauseTimerRef.current) return;
      wantPausedRef.current = paused;
      // A fresh wish replaces any pending retry or wait.
      clearPauseTimer();
      syncVideoPause();
    },
    [clearPauseTimer, syncVideoPause],
  );

  // A new take always starts unpaused; also covers failures and saves.
  useEffect(() => {
    if (state.status !== 'recording') resetVideoPause();
    else syncVideoPause();
  }, [state.status, resetVideoPause, syncVideoPause]);

  useEffect(
    () => () => {
      if (pauseTimerRef.current) clearTimeout(pauseTimerRef.current);
    },
    [],
  );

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
    liveSinceRef.current = null;
    nativeStartedRef.current = false;
    dispatch({ type: 'BEGIN_START' });

    try {
      // After a restart or delete, the discarded recorder must finish before the
      // camera can record again.
      const pendingDiscard = pendingDiscardRef.current;
      if (pendingDiscard) {
        await pendingDiscard;
        if (!mountedRef.current || attempt !== attemptRef.current) return;
      }
      const recorder = await output.createRecorder({});
      if (!mountedRef.current || attempt !== attemptRef.current) return;
      recorderRef.current = recorder;

      const startPromise = recorder.startRecording(
        (filePath) => {
          if (discardRef.current?.attempt === attempt) {
            discardRef.current.finish(filePath);
          } else if (attempt === attemptRef.current) {
            void finalizeTake(filePath, attempt);
          }
        },
        (error) => {
          if (discardRef.current?.attempt === attempt) {
            discardRef.current.finish();
          } else if (attempt === attemptRef.current) {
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
      liveSinceRef.current = Date.now();
      dispatch({ type: 'STARTED', at: Date.now() });
      hapticSuccess();
      await startPromise;
      if (attempt === attemptRef.current && mountedRef.current) {
        if (__DEV__) console.log('[recording] native recording started');
        nativeStartedRef.current = true;
        syncRef.current();
      }
    } catch (error) {
      if (attempt === attemptRef.current) {
        failTake('Couldn’t start recording. Please try again.', error);
      }
    } finally {
      // A cancelled start must not unlock the one that came after it.
      if (attempt === attemptRef.current) startingRef.current = false;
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
    const { status } = stateRef.current;
    // Until its recorder exists, a starting take can still be called off.
    if (status !== 'countdown' && !(status === 'starting' && recorderRef.current === null)) return;
    attemptRef.current += 1;
    startingRef.current = false;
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

  const throwAway = useCallback((next: 'RESTART' | 'DISCARD') => {
    if (stateRef.current.status !== 'recording' || stopRequestedRef.current) return;
    const recorder = recorderRef.current;
    if (!recorder) return;

    // Detach the current take: its file is deleted when it arrives, and the
    // next take (a fresh attempt) waits for it before recording.
    const discardedAttempt = attemptRef.current;
    let resolveDone: () => void = () => {};
    const done = new Promise<void>((resolve) => {
      resolveDone = resolve;
    });
    let settled = false;
    const finish = (filePath?: string) => {
      if (filePath) discardRecordingFile(filePath);
      if (discardRef.current?.attempt === discardedAttempt) discardRef.current = null;
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      if (pendingDiscardRef.current === done) pendingDiscardRef.current = null;
      resolveDone();
    };
    // Never let a recorder that does not report back block the next take.
    const timeout = setTimeout(() => {
      if (__DEV__) console.log('[recording] discarded take did not report back; continuing');
      settled = true;
      if (pendingDiscardRef.current === done) pendingDiscardRef.current = null;
      resolveDone();
    }, DISCARD_WAIT_MS);
    discardRef.current = { attempt: discardedAttempt, finish };
    pendingDiscardRef.current = done;

    recorderRef.current = null;
    attemptRef.current += 1;
    stopRequestedRef.current = false;
    dispatch({ type: next });
    hapticImpact('medium');
    void Promise.resolve()
      .then(() => recorder.stopRecording())
      .catch((error: unknown) => {
        console.warn('[recording] Could not stop the discarded take cleanly.', error);
        finish();
      });
  }, []);
  const restart = useCallback(() => throwAway('RESTART'), [throwAway]);
  const discard = useCallback(() => throwAway('DISCARD'), [throwAway]);

  return {
    status: state.status,
    countdown: state.countdown,
    startedAt: state.startedAt,
    start,
    cancel,
    stop,
    restart,
    discard,
    setVideoPaused,
    videoPaused,
  };
}
