import { act, renderHook } from '@testing-library/react-native';
import * as Haptics from 'expo-haptics';
import type { CameraVideoOutput } from 'react-native-vision-camera';

import {
  DISCARD_WAIT_MS,
  useVideoRecording,
  type VideoRecordingCallbacks,
} from '../hooks/useVideoRecording';
import { discardRecordingFile, saveRecordingToGallery } from '../services/gallery';

jest.mock('../services/gallery', () => ({
  saveRecordingToGallery: jest.fn(),
  discardRecordingFile: jest.fn(),
}));

const saveMock = saveRecordingToGallery as jest.Mock;
const discardMock = discardRecordingFile as jest.Mock;

interface FakeRecorder {
  startRecording: jest.Mock;
  stopRecording: jest.Mock;
  recordedDuration: number;
  isRecording: boolean;
  isPaused: boolean;
  filePath: string;
  /** Simulate the native recorder finishing. */
  finish: (filePath?: string, reason?: string) => void;
  /** Simulate an unexpected native recording error. */
  fail: (error: Error) => void;
}

function createFakeRecorder(): FakeRecorder {
  let finishedCallback: ((filePath: string, reason: string) => void) | null = null;
  let errorCallback: ((error: Error) => void) | null = null;

  const recorder: FakeRecorder = {
    recordedDuration: 0,
    isRecording: false,
    isPaused: false,
    filePath: '/cache/recording.mp4',
    startRecording: jest.fn(
      async (
        onFinished: (filePath: string, reason: string) => void,
        onError: (error: Error) => void,
      ) => {
        finishedCallback = onFinished;
        errorCallback = onError;
      },
    ),
    stopRecording: jest.fn(async () => {}),
    finish: (filePath = '/cache/take-1.mp4', reason = 'stopped') => {
      finishedCallback?.(filePath, reason);
    },
    fail: (error: Error) => {
      errorCallback?.(error);
    },
  };
  return recorder;
}

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

async function setup(callbacks: { onSaved?: jest.Mock; onError?: jest.Mock } = {}) {
  const recorder = createFakeRecorder();
  const createRecorder = jest.fn(async () => recorder);
  const videoOutput = { createRecorder } as unknown as CameraVideoOutput;
  const onSaved = callbacks.onSaved ?? jest.fn();
  const onError = callbacks.onError ?? jest.fn();

  const hook = await renderHook(
    (props: VideoRecordingCallbacks) => useVideoRecording(videoOutput, props),
    { initialProps: { onSaved, onError } },
  );

  return { recorder, createRecorder, videoOutput, onSaved, onError, ...hook };
}

async function advance(ms: number): Promise<void> {
  await act(async () => {
    jest.advanceTimersByTime(ms);
  });
}

async function startRecording(hook: Awaited<ReturnType<typeof setup>>): Promise<void> {
  await act(async () => {
    hook.result.current.start();
  });
  // Each tick schedules the next second, so advance one second at a time.
  for (let second = 0; second < 3; second += 1) {
    await advance(1000);
  }
}

describe('useVideoRecording', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    jest.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('runs a 3 second countdown, then starts the native recorder', async () => {
    const hook = await setup();

    expect(hook.result.current.status).toBe('idle');

    await act(async () => {
      hook.result.current.start();
    });
    expect(hook.result.current.status).toBe('countdown');
    expect(hook.result.current.countdown).toBe(3);
    expect(Haptics.impactAsync).toHaveBeenCalledWith('medium');
    expect(hook.createRecorder).not.toHaveBeenCalled();

    await advance(1000);
    expect(hook.result.current.countdown).toBe(2);
    expect(Haptics.impactAsync).toHaveBeenCalledWith('light');

    await advance(1000);
    expect(hook.result.current.countdown).toBe(1);

    await advance(1000);
    expect(hook.createRecorder).toHaveBeenCalledWith({});
    expect(hook.recorder.startRecording).toHaveBeenCalledTimes(1);
    expect(hook.result.current.status).toBe('recording');
    expect(hook.result.current.countdown).toBeNull();
    expect(typeof hook.result.current.startedAt).toBe('number');
    expect(Haptics.notificationAsync).toHaveBeenCalledWith('success');
    expect(hook.onError).not.toHaveBeenCalled();
  });

  it('marks the take live immediately even if the native start promise is slow', async () => {
    const hook = await setup();
    const start = createDeferred<void>();
    hook.recorder.startRecording.mockReturnValueOnce(start.promise);

    await startRecording(hook);

    // The recorder has been asked to start, so the teleprompter must not stay
    // stuck in `starting` waiting for a promise that may resolve late.
    expect(hook.result.current.status).toBe('recording');
    expect(typeof hook.result.current.startedAt).toBe('number');

    await act(async () => {
      start.resolve();
    });
    expect(hook.result.current.status).toBe('recording');
    expect(hook.onError).not.toHaveBeenCalled();
  });

  it('cancels a running countdown without touching the recorder', async () => {
    const hook = await setup();
    await act(async () => {
      hook.result.current.start();
    });
    await advance(1000);

    await act(async () => {
      hook.result.current.cancel();
    });
    expect(hook.result.current.status).toBe('idle');
    expect(hook.result.current.countdown).toBeNull();
    expect(Haptics.selectionAsync).toHaveBeenCalled();

    await advance(5000);
    expect(hook.createRecorder).not.toHaveBeenCalled();
    expect(hook.result.current.status).toBe('idle');
  });

  it('ignores start while a take is active and cancel once recording began', async () => {
    const hook = await setup();
    await startRecording(hook);
    expect(hook.result.current.status).toBe('recording');

    await act(async () => {
      hook.result.current.start();
      hook.result.current.cancel();
    });
    expect(hook.result.current.status).toBe('recording');
    expect(hook.createRecorder).toHaveBeenCalledTimes(1);
  });

  describe('discard', () => {
    it('throws the take away without saving it or starting another', async () => {
      const hook = await setup();
      await startRecording(hook);
      await act(async () => {
        hook.result.current.discard();
      });
      expect(hook.result.current.status).toBe('idle');
      expect(hook.recorder.stopRecording).toHaveBeenCalledTimes(1);

      await act(async () => {
        hook.recorder.finish('/cache/unwanted.mp4');
      });
      expect(discardMock).toHaveBeenCalledWith('/cache/unwanted.mp4');
      await advance(10000);
      expect(hook.result.current.status).toBe('idle');
      expect(saveMock).not.toHaveBeenCalled();
      expect(hook.onSaved).not.toHaveBeenCalled();
      expect(hook.onError).not.toHaveBeenCalled();
      expect(hook.createRecorder).toHaveBeenCalledTimes(1);
    });

    it('makes the next take wait for the deleted one, then records and saves it', async () => {
      const hook = await setup();
      const second = createFakeRecorder();
      hook.createRecorder.mockResolvedValueOnce(hook.recorder).mockResolvedValueOnce(second);
      await startRecording(hook);
      await act(async () => {
        hook.result.current.discard();
      });
      await act(async () => {
        hook.result.current.start();
      });
      for (let second_ = 0; second_ < 3; second_ += 1) await advance(1000);
      expect(hook.result.current.status).toBe('starting');
      expect(hook.createRecorder).toHaveBeenCalledTimes(1);

      await act(async () => {
        hook.recorder.finish('/cache/unwanted.mp4');
      });
      expect(hook.result.current.status).toBe('recording');
      saveMock.mockResolvedValueOnce({ fileName: 'good.mp4', addedToAlbum: true });
      await act(async () => {
        hook.result.current.stop();
      });
      await act(async () => {
        second.finish('/cache/good.mp4');
      });
      expect(saveMock).toHaveBeenCalledTimes(1);
      expect(saveMock).toHaveBeenCalledWith('/cache/good.mp4');
      expect(discardMock).toHaveBeenCalledTimes(1);
    });
  });

  describe('restart', () => {
    it('throws the take away, counts down again and records a fresh take', async () => {
      const hook = await setup();
      const second = createFakeRecorder();
      hook.createRecorder.mockResolvedValueOnce(hook.recorder).mockResolvedValueOnce(second);
      await startRecording(hook);
      (Haptics.impactAsync as jest.Mock).mockClear();

      await act(async () => {
        hook.result.current.restart();
      });
      expect(hook.result.current.status).toBe('countdown');
      expect(hook.result.current.countdown).toBe(3);
      expect(hook.result.current.startedAt).toBeNull();
      expect(hook.recorder.stopRecording).toHaveBeenCalledTimes(1);
      expect(Haptics.impactAsync).toHaveBeenCalledWith('medium');

      // The old take reports its file during the countdown: deleted, not saved.
      await act(async () => {
        hook.recorder.finish('/cache/bad-take.mp4');
      });
      expect(discardMock).toHaveBeenCalledWith('/cache/bad-take.mp4');
      expect(saveMock).not.toHaveBeenCalled();
      expect(hook.result.current.status).toBe('countdown');

      await advance(1000);
      expect(hook.result.current.countdown).toBe(2);
      await advance(1000);
      await advance(1000);
      expect(hook.createRecorder).toHaveBeenCalledTimes(2);
      expect(second.startRecording).toHaveBeenCalledTimes(1);
      expect(hook.result.current.status).toBe('recording');
      expect(hook.onSaved).not.toHaveBeenCalled();
      expect(hook.onError).not.toHaveBeenCalled();

      // The fresh take saves normally.
      saveMock.mockResolvedValueOnce({ fileName: 'good.mp4', addedToAlbum: true });
      await act(async () => {
        hook.result.current.stop();
      });
      expect(second.stopRecording).toHaveBeenCalledTimes(1);
      await act(async () => {
        second.finish('/cache/good-take.mp4');
      });
      expect(saveMock).toHaveBeenCalledTimes(1);
      expect(saveMock).toHaveBeenCalledWith('/cache/good-take.mp4');
      expect(discardMock).toHaveBeenCalledTimes(1);
      expect(hook.result.current.status).toBe('idle');
    });

    it('waits for the discarded recorder to finish before recording again', async () => {
      const hook = await setup();
      const second = createFakeRecorder();
      hook.createRecorder.mockResolvedValueOnce(hook.recorder).mockResolvedValueOnce(second);
      await startRecording(hook);

      await act(async () => {
        hook.result.current.restart();
      });
      for (let second_ = 0; second_ < 3; second_ += 1) await advance(1000);
      expect(hook.result.current.status).toBe('starting');
      expect(hook.createRecorder).toHaveBeenCalledTimes(1);

      await act(async () => {
        hook.recorder.finish('/cache/bad-take.mp4');
      });
      expect(discardMock).toHaveBeenCalledWith('/cache/bad-take.mp4');
      expect(hook.createRecorder).toHaveBeenCalledTimes(2);
      expect(hook.result.current.status).toBe('recording');
      expect(saveMock).not.toHaveBeenCalled();
    });

    it('records again after a while if the discarded recorder never reports back', async () => {
      const hook = await setup();
      const second = createFakeRecorder();
      hook.createRecorder.mockResolvedValueOnce(hook.recorder).mockResolvedValueOnce(second);
      await startRecording(hook);

      await act(async () => {
        hook.result.current.restart();
      });
      for (let second_ = 0; second_ < 3; second_ += 1) await advance(1000);
      expect(hook.result.current.status).toBe('starting');

      await advance(DISCARD_WAIT_MS);
      expect(hook.createRecorder).toHaveBeenCalledTimes(2);
      expect(hook.result.current.status).toBe('recording');

      // A late report from the old take is still discarded, never saved.
      await act(async () => {
        hook.recorder.finish('/cache/late-bad-take.mp4');
      });
      expect(discardMock).toHaveBeenCalledWith('/cache/late-bad-take.mp4');
      expect(saveMock).not.toHaveBeenCalled();
      expect(hook.result.current.status).toBe('recording');
    });

    it('carries on when the discarded take fails to stop or errors', async () => {
      const hook = await setup();
      const second = createFakeRecorder();
      hook.createRecorder.mockResolvedValueOnce(hook.recorder).mockResolvedValueOnce(second);
      hook.recorder.stopRecording.mockRejectedValueOnce(new Error('stop failed'));
      await startRecording(hook);

      await act(async () => {
        hook.result.current.restart();
      });
      await act(async () => {
        hook.recorder.fail(new Error('late native error'));
      });
      expect(hook.result.current.status).toBe('countdown');
      for (let second_ = 0; second_ < 3; second_ += 1) await advance(1000);
      expect(hook.result.current.status).toBe('recording');
      expect(hook.onError).not.toHaveBeenCalled();
    });

    it('is ignored unless a take is recording', async () => {
      const hook = await setup();
      await act(async () => {
        hook.result.current.restart();
      });
      expect(hook.result.current.status).toBe('idle');

      await act(async () => {
        hook.result.current.start();
      });
      await act(async () => {
        hook.result.current.restart();
      });
      expect(hook.result.current.status).toBe('countdown');
      expect(hook.result.current.countdown).toBe(3);
      expect(hook.recorder.stopRecording).not.toHaveBeenCalled();
    });
  });

  it('stops the recorder, saves the file to the gallery, and returns to idle', async () => {
    const deferred = createDeferred<{ fileName: string; addedToAlbum: boolean }>();
    saveMock.mockReturnValueOnce(deferred.promise);
    const hook = await setup();
    await startRecording(hook);

    await act(async () => {
      hook.result.current.stop();
    });
    expect(hook.result.current.status).toBe('stopping');
    expect(hook.recorder.stopRecording).toHaveBeenCalledTimes(1);

    // A second stop press while saving must not call the native recorder again.
    await act(async () => {
      hook.result.current.stop();
    });
    expect(hook.recorder.stopRecording).toHaveBeenCalledTimes(1);

    await act(async () => {
      hook.recorder.finish('/cache/take-1.mp4');
    });
    expect(hook.result.current.status).toBe('saving');
    expect(saveMock).toHaveBeenCalledWith('/cache/take-1.mp4');
    expect(hook.onSaved).not.toHaveBeenCalled();

    await act(async () => {
      deferred.resolve({ fileName: 'take-1.mp4', addedToAlbum: true });
    });
    expect(hook.onSaved).toHaveBeenCalledWith({ fileName: 'take-1.mp4', addedToAlbum: true });
    expect(hook.result.current.status).toBe('idle');
    expect(hook.result.current.startedAt).toBeNull();
    expect(hook.onError).not.toHaveBeenCalled();
  });

  it('reports a gallery save failure and still returns to idle', async () => {
    const saveError = new Error('permission denied');
    saveMock.mockRejectedValueOnce(saveError);
    const hook = await setup();
    await startRecording(hook);

    await act(async () => {
      hook.result.current.stop();
    });
    await act(async () => {
      hook.recorder.finish('/cache/take-1.mp4');
    });
    await advance(0);

    expect(hook.onSaved).not.toHaveBeenCalled();
    expect(hook.onError).toHaveBeenCalledWith(
      'Couldn’t save the recording to your gallery.',
      saveError,
    );
    expect(hook.result.current.status).toBe('idle');
  });

  it('handles an unexpected native recording error and ignores late callbacks', async () => {
    const hook = await setup();
    await startRecording(hook);
    const nativeError = new Error('camera disconnected');

    await act(async () => {
      hook.recorder.fail(nativeError);
    });
    expect(hook.onError).toHaveBeenCalledWith(
      'Recording failed unexpectedly. Please try again.',
      nativeError,
    );
    expect(hook.result.current.status).toBe('idle');

    // A finished callback arriving after the failure is stale and ignored.
    await act(async () => {
      hook.recorder.finish('/cache/stale.mp4');
    });
    expect(saveMock).not.toHaveBeenCalled();
    expect(hook.onSaved).not.toHaveBeenCalled();
    expect(hook.result.current.status).toBe('idle');
  });

  it('reports a failure to create or start the native recorder', async () => {
    const hook = await setup();
    const createError = new Error('no recorder available');
    hook.createRecorder.mockRejectedValueOnce(createError);

    await act(async () => {
      hook.result.current.start();
    });
    for (let second = 0; second < 3; second += 1) {
      await advance(1000);
    }

    expect(hook.onError).toHaveBeenCalledWith(
      'Couldn’t start recording. Please try again.',
      createError,
    );
    expect(hook.result.current.status).toBe('idle');
    expect(hook.recorder.startRecording).not.toHaveBeenCalled();
  });

  it('reports a failure from startRecording', async () => {
    const hook = await setup();
    const startError = new Error('session not running');
    hook.recorder.startRecording.mockRejectedValueOnce(startError);

    await act(async () => {
      hook.result.current.start();
    });
    for (let second = 0; second < 3; second += 1) {
      await advance(1000);
    }

    expect(hook.onError).toHaveBeenCalledWith(
      'Couldn’t start recording. Please try again.',
      startError,
    );
    expect(hook.result.current.status).toBe('idle');
  });

  it('reports a failure from stopRecording', async () => {
    const hook = await setup();
    await startRecording(hook);
    const stopError = new Error('not recording');
    hook.recorder.stopRecording.mockRejectedValueOnce(stopError);

    await act(async () => {
      hook.result.current.stop();
    });

    expect(hook.onError).toHaveBeenCalledWith(
      'Couldn’t stop the recording cleanly.',
      stopError,
    );
    expect(hook.result.current.status).toBe('idle');
    expect(hook.onSaved).not.toHaveBeenCalled();
  });

  it('refuses to start without a video output', async () => {
    const onError = jest.fn();
    const { result } = await renderHook(
      (props: VideoRecordingCallbacks) =>
        useVideoRecording(null as unknown as CameraVideoOutput, props),
      { initialProps: { onError } },
    );

    await act(async () => {
      result.current.start();
    });

    expect(onError).toHaveBeenCalledWith('The camera is not ready yet.', expect.any(Error));
    expect(result.current.status).toBe('idle');
  });

  it('always calls the latest callbacks', async () => {
    const onError = jest.fn();
    const nextOnError = jest.fn();
    const hook = await setup({ onError });
    await hook.rerender({ onSaved: hook.onSaved, onError: nextOnError });
    await startRecording(hook);

    await act(async () => {
      hook.recorder.fail(new Error('boom'));
    });

    expect(onError).not.toHaveBeenCalled();
    expect(nextOnError).toHaveBeenCalledWith(
      'Recording failed unexpectedly. Please try again.',
      expect.any(Error),
    );
  });

  it('cancels pending countdown work when unmounted', async () => {
    const hook = await setup();
    await act(async () => {
      hook.result.current.start();
    });
    await hook.unmount();
    for (let second = 0; second < 5; second += 1) {
      await advance(1000);
    }
    expect(hook.createRecorder).not.toHaveBeenCalled();
  });
});
