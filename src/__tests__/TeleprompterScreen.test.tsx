/* eslint-disable @typescript-eslint/no-require-imports */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import * as Haptics from 'expo-haptics';
import type { ReactNode } from 'react';
import {
  AppState,
  Dimensions,
  Linking,
  StyleSheet,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { STEP_REPEAT_INTERVAL_MS } from '../components/StepButton';
import { SCRIPT_HOLD_DELAY_MS } from '../components/ScriptOverlay';
import { computeOverlayHeight } from '../components/TeleprompterStage';
import { BEST_ASK_MS, CAMERA_IDLE_SLEEP_MS, TeleprompterScreen, FOLDER_FORGET_MS } from '../screens/TeleprompterScreen';
import { SETTINGS_STORAGE_KEY } from '../services/settingsStorage';

// ---------------------------------------------------------------------------
// Module mocks (hoisted by Jest; `mock*` variables are referenced lazily).
// ---------------------------------------------------------------------------

jest.mock('react-native-reanimated', () => {
  const ReactLib = require('react');
  const { View: RNView, Text: RNText } = require('react-native');
  return {
    __esModule: true,
    default: { View: RNView, Text: RNText },
    useSharedValue: (initial: unknown) => {
      const ref = ReactLib.useRef(null);
      if (ref.current === null) {
        const shared = {
          value: initial,
          set(next: unknown) {
            shared.value = typeof next === 'function' ? next(shared.value) : next;
          },
        };
        ref.current = shared;
      }
      return ref.current;
    },
    useAnimatedStyle: (factory: () => Record<string, unknown>) => {
      // Real animated styles update without a React re-render, so read the
      // factory lazily: `StyleSheet.flatten` then sees the live transform.
      const holder: Record<string, unknown> = {};
      for (const key of Object.keys(factory())) {
        Object.defineProperty(holder, key, {
          get: () => factory()[key],
          enumerable: true,
          configurable: true,
        });
      }
      return holder;
    },
    runOnJS: (fn: (...args: unknown[]) => unknown) => fn,
    withTiming: (value: unknown) => value,
    withRepeat: (value: unknown) => value,
    cancelAnimation: jest.fn(),
  };
});

interface PermissionState {
  hasPermission: boolean;
  canRequestPermission: boolean;
  requestPermission: jest.Mock;
}

let mockCameraProps: Record<string, unknown> | null = null;
const mockUseCameraDevice = jest.fn();
const mockFocusTo = jest.fn((..._args: unknown[]) => Promise.resolve());
const mockSetExposureBias = jest.fn((_bias: number) => Promise.resolve());
const mockSetZoom = jest.fn((_zoom: number) => Promise.resolve());
const mockUseCameraPermission = jest.fn();
const mockUseMicrophonePermission = jest.fn();
const mockCreateVideoOutput = jest.fn();
const mockCreateRecorder = jest.fn();
const mockSaveToGallery = jest.fn();
type MockRemoteListener = (event: {
  action: 'down' | 'up';
  keyCode: number;
  repeatCount: number;
}) => void;
let mockRemoteListener: MockRemoteListener | null = null;
const mockSetRemoteKeysEnabled = jest.fn();
jest.mock('../../modules/remote-keys', () => ({
  remoteKeysSupported: true,
  setRemoteKeysEnabled: (value: boolean) => mockSetRemoteKeysEnabled(value),
  addRemoteKeyListener: (listener: MockRemoteListener) => {
    mockRemoteListener = listener;
    return () => {
      if (mockRemoteListener === listener) mockRemoteListener = null;
    };
  },
}));
const mockDiscardRecording = jest.fn();
type MockAccelListener = (reading: { x: number; y: number; z: number }) => void;
let mockAccelListener: MockAccelListener | null = null;
jest.mock('expo-sensors', () => ({
  Accelerometer: {
    isAvailableAsync: () => Promise.resolve(true),
    setUpdateInterval: jest.fn(),
    addListener: (listener: MockAccelListener) => {
      mockAccelListener = listener;
      return {
        remove: () => {
          if (mockAccelListener === listener) mockAccelListener = null;
        },
      };
    },
  },
}));

jest.mock('react-native-vision-camera', () => {
  const ReactLib = require('react');
  const { View: RNView } = require('react-native');

  // Its `ref` works like the real CameraRef: a new session, here for another
  // mirrorMode, brings a new controller.
  function MockCamera({ ref, ...props }: Record<string, unknown>) {
    ReactLib.useImperativeHandle(
      ref,
      () => ({
        controller: { setExposureBias: mockSetExposureBias, setZoom: mockSetZoom },
        focusTo: (...args: unknown[]) => mockFocusTo(...args),
      }),
      [props.mirrorMode],
    );
    mockCameraProps = props;
    return ReactLib.createElement(RNView, { testID: 'camera-view' });
  }

  return {
    Camera: MockCamera,
    useCameraDevice: (...args: unknown[]) => mockUseCameraDevice(...args),
    useCameraPermission: () => mockUseCameraPermission(),
    useMicrophonePermission: () => mockUseMicrophonePermission(),
    VisionCamera: {
      createVideoOutput: (...args: unknown[]) => mockCreateVideoOutput(...args),
    },
  };
});

jest.mock('../services/gallery', () => ({
  ...jest.requireActual('../services/gallery'),
  GALLERY_ALBUM_NAME: 'TeleprompterCam',
  saveRecordingToGallery: (...args: unknown[]) => mockSaveToGallery(...args),
  checkRecording: async () => ({ missing: false, duration: null }),
  discardRecordingFile: (...args: unknown[]) => mockDiscardRecording(...args),
}));

// ---------------------------------------------------------------------------
// Fixtures and helpers
// ---------------------------------------------------------------------------

interface FakeRecorder {
  startRecording: jest.Mock;
  stopRecording: jest.Mock;
  pauseRecording: jest.Mock;
  resumeRecording: jest.Mock;
  /** Simulate the native recorder delivering the finished file. */
  finish: (filePath?: string, reason?: string) => void;
  /** Simulate the native recorder failing mid-recording. */
  fail: (error: Error) => void;
}

function createFakeRecorder(): FakeRecorder {
  let finishedCallback: ((filePath: string, reason: string) => void) | null = null;
  let errorCallback: ((error: Error) => void) | null = null;

  return {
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
    pauseRecording: jest.fn(async () => {}),
    resumeRecording: jest.fn(async () => {}),
    finish: (filePath = '/cache/take-1.mp4', reason = 'stopped') => {
      finishedCallback?.(filePath, reason);
    },
    fail: (error: Error) => {
      errorCallback?.(error);
    },
  };
}

interface DeviceLike {
  id: string;
  position: 'front' | 'back';
  localizedName: string;
  getSupportedResolutions: jest.Mock;
  supportedFPSRanges: { min: number; max: number }[];
  supportsExposureBias: boolean;
  minExposureBias: number;
  maxExposureBias: number;
  supportsExposureMetering: boolean;
  supportsFocusMetering: boolean;
  supportsWhiteBalanceMetering: boolean;
  minZoom: number;
  maxZoom: number;
}

function createDevice(
  position: 'front' | 'back',
  options: { fourK?: boolean; sixtyFps?: boolean } = {},
): DeviceLike {
  const resolutions = [
    { width: 1920, height: 1080 },
    { width: 1280, height: 720 },
  ];
  if (options.fourK) resolutions.push({ width: 3840, height: 2160 });
  const fpsRanges = [{ min: 30, max: 30 }];
  if (options.sixtyFps) fpsRanges.push({ min: 60, max: 60 });
  return {
    id: `${position}-camera`,
    position,
    localizedName: position === 'front' ? 'Front Camera' : 'Back Camera',
    getSupportedResolutions: jest.fn(() => resolutions),
    supportedFPSRanges: fpsRanges,
    supportsExposureBias: true,
    minExposureBias: -1.5,
    maxExposureBias: 1.5,
    supportsExposureMetering: true,
    supportsFocusMetering: position === 'back',
    supportsWhiteBalanceMetering: true,
    minZoom: 1,
    maxZoom: 1.8,
  };
}

// Front camera: 1080p at 30 fps only. Back camera: adds 60 fps and 4K.
const frontDevice = createDevice('front');
const backDevice = createDevice('back', { fourK: true, sixtyFps: true });

const SAFE_AREA_METRICS = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 47, left: 0, right: 0, bottom: 34 },
};

function Wrapper({ children }: { children: ReactNode }) {
  return <SafeAreaProvider initialMetrics={SAFE_AREA_METRICS}>{children}</SafeAreaProvider>;
}

function setPermissions(camera: Partial<PermissionState> = {}, mic: Partial<PermissionState> = {}) {
  mockUseCameraPermission.mockReturnValue({
    hasPermission: true,
    canRequestPermission: false,
    requestPermission: jest.fn(async () => true),
    ...camera,
  });
  mockUseMicrophonePermission.mockReturnValue({
    hasPermission: true,
    canRequestPermission: false,
    requestPermission: jest.fn(async () => true),
    ...mic,
  });
}

async function renderScreen(): Promise<void> {
  await render(<TeleprompterScreen />, { wrapper: Wrapper });
  await waitFor(() => expect(screen.queryByTestId('app-loading')).toBeNull());
}

async function renderMainScreen(): Promise<void> {
  await renderScreen();
  await waitFor(() => expect(screen.getByTestId('camera-view')).toBeOnTheScreen());
  // jsdom does not run layout; give the stage a viewport so the overlay mounts.
  await fireEvent(screen.getByTestId('teleprompter-stage'), 'layout', {
    nativeEvent: { layout: { x: 0, y: 0, width: 362, height: 560 } },
  });
}

/** The settings object from the most recent settings write. */
function lastStored(): Record<string, unknown> {
  const writes = (AsyncStorage.setItem as jest.Mock).mock.calls as [string, string][];
  const last = writes.filter(([key]) => key === SETTINGS_STORAGE_KEY).at(-1)!;
  return JSON.parse(last[1]) as Record<string, unknown>;
}

async function advance(ms: number): Promise<void> {
  await act(async () => {
    jest.advanceTimersByTime(ms);
  });
}

async function seedSettings(partial: Record<string, unknown>): Promise<void> {
  await AsyncStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(partial));
  (AsyncStorage.setItem as jest.Mock).mockClear();
}

function cameraStyle(): { transform?: { scaleX?: number }[] } {
  return StyleSheet.flatten(mockCameraProps?.style as StyleProp<ViewStyle>) as {
    transform?: { scaleX?: number }[];
  };
}

async function pressRecordAndWaitForCountdownEnd(): Promise<void> {
  await fireEvent.press(screen.getByTestId('record-button'));
  await advance(1000);
  await advance(1000);
  await advance(1000);
}

/** Opens Settings, reads which video quality is selected, and closes it. */
async function selectedQualityId(): Promise<string | undefined> {
  await fireEvent.press(screen.getByTestId('settings-button'));
  const selected = screen
    .getAllByTestId(/^quality-option-/)
    .find((option) => (option.props.accessibilityState as { selected?: boolean })?.selected);
  await fireEvent.press(screen.getByTestId('settings-sheet-close'));
  await advance(500);
  return (selected?.props.testID as string | undefined)?.replace('quality-option-', '');
}

let recorder: FakeRecorder;

beforeEach(async () => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  await AsyncStorage.clear();

  recorder = createFakeRecorder();
  mockCameraProps = null;

  mockCreateRecorder.mockImplementation(async () => recorder);
  mockCreateVideoOutput.mockImplementation(() => ({ createRecorder: mockCreateRecorder }));
  mockSaveToGallery.mockResolvedValue({ fileName: 'take-1.mp4', addedToAlbum: true });

  mockUseCameraDevice.mockImplementation((position: string) =>
    position === 'front' ? frontDevice : backDevice,
  );
  setPermissions();
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

// ---------------------------------------------------------------------------
// Permissions
// ---------------------------------------------------------------------------

describe('permissions', () => {
  it('asks for camera access automatically and explains why it is needed', async () => {
    const requestPermission = jest.fn(async () => true);
    setPermissions({
      hasPermission: false,
      canRequestPermission: true,
      requestPermission,
    });

    await renderScreen();

    expect(screen.getByTestId('permission-screen')).toBeOnTheScreen();
    expect(screen.getByText('Camera access needed')).toBeOnTheScreen();
    expect(requestPermission).toHaveBeenCalledTimes(1);

    await fireEvent.press(screen.getByTestId('permission-primary-button'));
    expect(requestPermission).toHaveBeenCalledTimes(2);
  });

  it('sends the user to system settings when camera access is permanently denied', async () => {
    const requestPermission = jest.fn(async () => false);
    setPermissions({
      hasPermission: false,
      canRequestPermission: false,
      requestPermission,
    });
    const openSettings = jest.spyOn(Linking, 'openSettings').mockResolvedValue();

    await renderScreen();

    expect(screen.queryByTestId('permission-settings-button')).toBeNull();
    expect(screen.getByTestId('permission-primary-button')).toHaveTextContent('Open Settings');
    expect(requestPermission).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByTestId('permission-primary-button'));
    expect(openSettings).toHaveBeenCalledTimes(1);
  });

  it('requests the microphone once the camera is granted, keeping audio off until then', async () => {
    const requestMicPermission = jest.fn(async () => true);
    setPermissions(
      {},
      { hasPermission: false, canRequestPermission: true, requestPermission: requestMicPermission },
    );

    await renderMainScreen();

    expect(requestMicPermission).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('mic-notice')).toBeNull();
    expect(mockCreateVideoOutput).toHaveBeenCalledWith(
      expect.objectContaining({ enableAudio: false }),
    );
  });

  it('shows a microphone notice when access is permanently denied and opens settings', async () => {
    setPermissions(
      {},
      { hasPermission: false, canRequestPermission: false, requestPermission: jest.fn() },
    );
    const openSettings = jest.spyOn(Linking, 'openSettings').mockResolvedValue();

    await renderMainScreen();

    expect(screen.getByTestId('mic-notice')).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId('mic-notice'));
    expect(openSettings).toHaveBeenCalledTimes(1);
  });
});

// ---------------------------------------------------------------------------
// Camera, mirroring and quality
// ---------------------------------------------------------------------------

describe('camera, mirroring and quality', () => {
  it('saves the video as the preview shows it, unless "Flip saved video" is on', async () => {
    // The switch from older versions no longer counts.
    await seedSettings({ mirrorVideo: false, zoom: 1.6, brightness: 0.5 });
    await renderMainScreen();
    await act(async () => {
      (mockCameraProps!.onStarted as () => void)();
    });
    const { mirrorMode, ...before } = mockCameraProps!;
    expect(mirrorMode).toBe('auto');

    await fireEvent.press(screen.getByTestId('settings-button'));
    expect(screen.getByTestId('flip-saved-video-switch').props.value).toBe(false);
    mockSetZoom.mockClear();
    mockSetExposureBias.mockClear();
    await fireEvent(screen.getByTestId('flip-saved-video-switch'), 'valueChange', true);
    await act(async () => {});
    expect(screen.getByTestId('flip-saved-video-switch').props.value).toBe(true);
    // Only the recording changes; everything the preview uses stays as it was.
    const { mirrorMode: flipped, ...after } = mockCameraProps!;
    expect(flipped).toBe('off');
    expect(after).toEqual(before);
    expect(after.previewMirrorMode).toBe('auto');
    // The new camera session keeps the zoom and brightness.
    expect(mockSetZoom).toHaveBeenLastCalledWith(1.6);
    expect(mockSetExposureBias).toHaveBeenLastCalledWith(0.5);
    const stored = () =>
      JSON.parse((AsyncStorage.setItem as jest.Mock).mock.calls.at(-1)[1] as string);
    expect(stored().flipSavedVideo).toBe(true);

    await fireEvent(screen.getByTestId('flip-saved-video-switch'), 'valueChange', false);
    await act(async () => {});
    expect(mockCameraProps!.mirrorMode).toBe('auto');
    expect(mockCameraProps!.previewMirrorMode).toBe('auto');
    expect(stored().flipSavedVideo).toBe(false);
  });

  it('keeps the same camera setup from the preview through a whole recording', async () => {
    await seedSettings({ flipSavedVideo: true });
    await renderMainScreen();
    const mirroring = () => [mockCameraProps!.previewMirrorMode, mockCameraProps!.mirrorMode];
    expect(mirroring()).toEqual(['auto', 'off']);
    await pressRecordAndWaitForCountdownEnd();
    expect(mirroring()).toEqual(['auto', 'off']);
    // Settings are locked, so nothing can change mid-recording.
    expect(screen.getByTestId('settings-button')).toBeDisabled();
    await fireEvent.press(screen.getByTestId('record-button'));
    await act(async () => recorder.finish());
    expect(mirroring()).toEqual(['auto', 'off']);
  });

  it('shows the front camera like a mirror and saves it the same way', async () => {
    await renderMainScreen();

    const props = mockCameraProps!;
    expect((props.device as DeviceLike).id).toBe('front-camera');
    expect(props.isActive).toBe(true);
    expect(props.previewMirrorMode).toBe('auto');
    expect(props.mirrorMode).toBe('auto');
    // The platform mirrors the preview; a style flip on top would undo it.
    expect(cameraStyle().transform).toBeUndefined();
    expect(props.constraints).toEqual([{ binned: true }]);
    expect(props.outputs).toEqual([{ createRecorder: mockCreateRecorder }]);

    expect(mockCreateVideoOutput).toHaveBeenCalledWith({
      targetResolution: { width: 1080, height: 1920 },
      targetBitRate: 12_000_000,
      enableAudio: true,
      enableHigherResolutionCodecs: false,
      enablePersistentRecorder: true,
      fileType: 'mp4',
    });

    await expect(selectedQualityId()).resolves.toBe('1080p30');
    expect(screen.getByTestId('script-empty-state')).toBeOnTheScreen();
  });

  it('offers only the presets the front camera supports, inside Settings', async () => {
    await renderMainScreen();

    await fireEvent.press(screen.getByTestId('settings-button'));

    expect(within(screen.getByTestId('settings-sheet')).getByTestId('quality-options')).toBeOnTheScreen();
    expect(screen.getByTestId('quality-option-1080p30')).toBeOnTheScreen();
    expect(screen.queryByTestId('quality-option-1080p60')).toBeNull();
    expect(screen.queryByTestId('quality-option-4k30')).toBeNull();
    expect(screen.getByText('Available on Front Camera:')).toBeOnTheScreen();
  });

  it('flips to the back camera, still unmirrored, and applies 60 fps and 4K presets', async () => {
    await renderMainScreen();

    await fireEvent.press(screen.getByTestId('flip-camera-button'));
    expect((mockCameraProps!.device as DeviceLike).id).toBe('back-camera');
    expect(cameraStyle().transform).toBeUndefined();
    // 'auto' only mirrors front cameras.
    expect(mockCameraProps!.previewMirrorMode).toBe('auto');
    expect(mockCameraProps!.mirrorMode).toBe('auto');
    expect(Haptics.selectionAsync).toHaveBeenCalled();

    await fireEvent.press(screen.getByTestId('settings-button'));
    expect(screen.getByText('Available on Back Camera:')).toBeOnTheScreen();
    expect(screen.getByTestId('quality-option-1080p60')).toBeOnTheScreen();
    expect(screen.getByTestId('quality-option-4k30')).toBeOnTheScreen();

    await fireEvent.press(screen.getByTestId('quality-option-1080p60'));
    // Choosing a quality keeps Settings open and marks the new choice.
    expect(screen.getByTestId('settings-sheet')).toBeOnTheScreen();
    expect(screen.getByTestId('quality-option-1080p60').props.accessibilityState).toEqual(
      expect.objectContaining({ selected: true }),
    );
    expect(mockCameraProps!.constraints).toEqual([{ fps: 60 }, { binned: true }]);
    expect(mockCreateVideoOutput).toHaveBeenLastCalledWith(
      expect.objectContaining({
        targetResolution: { width: 1080, height: 1920 },
        targetBitRate: 20_000_000,
        enableHigherResolutionCodecs: false,
      }),
    );

    await fireEvent.press(screen.getByTestId('quality-option-4k30'));
    // 4K skips the binned low-noise mode so it keeps full resolution.
    expect(mockCameraProps!.constraints).toEqual([]);
    expect(mockCreateVideoOutput).toHaveBeenLastCalledWith(
      expect.objectContaining({
        targetResolution: { width: 2160, height: 3840 },
        targetBitRate: 40_000_000,
        enableHigherResolutionCodecs: true,
      }),
    );
    await fireEvent.press(screen.getByTestId('settings-sheet-close'));
    await advance(500);
    await expect(selectedQualityId()).resolves.toBe('4k30');
  });

  it('falls back to the back camera when no front camera exists', async () => {
    mockUseCameraDevice.mockImplementation((position: string) =>
      position === 'back' ? backDevice : undefined,
    );

    await renderMainScreen();

    expect((mockCameraProps!.device as DeviceLike).id).toBe('back-camera');
    expect(cameraStyle().transform).toBeUndefined();
    expect(screen.getByTestId('flip-camera-button')).toBeDisabled();
  });

  it('shows a preparing state while waiting for a camera, then an unavailable message', async () => {
    mockUseCameraDevice.mockReturnValue(undefined);

    await renderScreen();
    expect(screen.getByTestId('camera-loading')).toBeOnTheScreen();
    expect(screen.getByText('Preparing camera…')).toBeOnTheScreen();

    await advance(6000);
    expect(screen.getByTestId('camera-unavailable')).toBeOnTheScreen();
    expect(screen.queryByTestId('camera-loading')).toBeNull();
  });

  it('restores saved settings and falls back when the stored quality is unsupported', async () => {
    await seedSettings({
      script: 'Saved script text',
      wpm: 175,
      fontSize: 44,
      qualityId: '4k30',
    });

    await renderMainScreen();
    await waitFor(() => expect(screen.getByTestId('script-text')).toBeOnTheScreen());

    expect(screen.getByTestId('script-text')).toHaveTextContent('Saved script text');
    expect(screen.getByTestId('script-text').props.style).toEqual(
      expect.arrayContaining([expect.objectContaining({ fontSize: 44 })]),
    );
    expect(screen.getByTestId('wpm-value')).toHaveTextContent(/^175/);

    // The front camera cannot do 4K, so the default 1080p preset is used.
    await expect(selectedQualityId()).resolves.toBe('1080p30');
    expect(mockCreateVideoOutput).toHaveBeenLastCalledWith(
      expect.objectContaining({
        targetResolution: { width: 1080, height: 1920 },
        targetBitRate: 12_000_000,
      }),
    );

    // Flipping to the back camera unlocks the stored 4K preference.
    await fireEvent.press(screen.getByTestId('flip-camera-button'));
    await expect(selectedQualityId()).resolves.toBe('4k30');
    expect(mockCreateVideoOutput).toHaveBeenLastCalledWith(
      expect.objectContaining({
        targetResolution: { width: 2160, height: 3840 },
        targetBitRate: 40_000_000,
        enableHigherResolutionCodecs: true,
      }),
    );
  });
});

// ---------------------------------------------------------------------------
// Script editor, font size and speed controls
// ---------------------------------------------------------------------------

describe('script, font size and speed', () => {
  it('edits and saves the script, showing it in the overlay and persisting it', async () => {
    await renderMainScreen();
    await advance(300); // let the initial hydration save settle
    (AsyncStorage.setItem as jest.Mock).mockClear();

    await fireEvent.press(screen.getByTestId('script-button'));
    expect(screen.getByTestId('script-sheet')).toBeOnTheScreen();
    expect(screen.getByTestId('script-word-count')).toHaveTextContent('0 words');
    expect(screen.getByTestId('script-save-button')).toBeDisabled();

    await fireEvent.changeText(
      screen.getByTestId('script-input'),
      'Hello world from the teleprompter',
    );
    expect(screen.getByTestId('script-word-count')).toHaveTextContent('5 words');
    expect(screen.getByTestId('script-save-button')).toBeEnabled();

    await fireEvent.press(screen.getByTestId('script-save-button'));

    expect(screen.queryByTestId('script-sheet')).toBeNull();
    expect(screen.queryByTestId('script-empty-state')).toBeNull();
    expect(screen.getByTestId('script-text')).toHaveTextContent(
      'Hello world from the teleprompter',
    );

    // Saving to storage is debounced.
    expect(AsyncStorage.setItem).not.toHaveBeenCalled();
    await advance(300);
    expect(AsyncStorage.setItem).toHaveBeenCalledWith(
      SETTINGS_STORAGE_KEY,
      expect.stringContaining('Hello world from the teleprompter'),
    );
  });

  it('discards an unsaved draft, keeps the saved script on close, and can clear it', async () => {
    await seedSettings({ script: 'Original script' });
    await renderMainScreen();
    await waitFor(() =>
      expect(screen.getByTestId('script-text')).toHaveTextContent('Original script'),
    );

    await fireEvent.press(screen.getByTestId('script-button'));
    expect(screen.getByTestId('script-word-count')).toHaveTextContent('2 words');

    await fireEvent.changeText(screen.getByTestId('script-input'), 'Changed but not saved');
    await fireEvent.press(screen.getByTestId('script-sheet-close'));

    expect(screen.queryByTestId('script-sheet')).toBeNull();
    expect(screen.getByTestId('script-text')).toHaveTextContent('Original script');

    await fireEvent.press(screen.getByTestId('script-button'));
    expect(screen.getByTestId('script-input').props.value).toBe('Original script');

    await fireEvent.press(screen.getByTestId('script-clear-button'));
    expect(screen.getByTestId('script-input').props.value).toBe('');
    expect(screen.getByTestId('script-clear-button')).toBeDisabled();

    await fireEvent.press(screen.getByTestId('script-save-button'));
    expect(screen.queryByTestId('script-text')).toBeNull();
    expect(screen.getByTestId('script-empty-state')).toBeOnTheScreen();
  });

  it('adjusts font size from the size sheet and reading speed with the −/+ buttons', async () => {
    await seedSettings({ script: 'Read this aloud', fontSize: 36, wpm: 140 });
    await renderMainScreen();
    await waitFor(() => expect(screen.getByTestId('script-text')).toBeOnTheScreen());
    await advance(300);
    (AsyncStorage.setItem as jest.Mock).mockClear();

    await fireEvent.press(screen.getByTestId('font-size-button'));
    expect(screen.getByTestId('font-size-sheet')).toBeOnTheScreen();
    expect(screen.getByTestId('font-size-value')).toHaveTextContent('36 pt');

    await fireEvent.press(screen.getByTestId('font-size-increase'));
    expect(screen.getByTestId('font-size-value')).toHaveTextContent('37 pt');
    expect(screen.getByTestId('script-text').props.style).toEqual(
      expect.arrayContaining([expect.objectContaining({ fontSize: 37 })]),
    );
    expect(screen.getByTestId('font-size-preview-text').props.style).toEqual(
      expect.arrayContaining([expect.objectContaining({ fontSize: 37 })]),
    );

    await fireEvent.press(screen.getByTestId('font-size-decrease'));
    await fireEvent.press(screen.getByTestId('font-size-decrease'));
    expect(screen.getByTestId('font-size-value')).toHaveTextContent('35 pt');

    await fireEvent.press(screen.getByTestId('font-size-sheet-close'));
    expect(screen.queryByTestId('font-size-sheet')).toBeNull();

    await fireEvent.press(screen.getByTestId('wpm-increase'));
    expect(screen.getByTestId('wpm-value')).toHaveTextContent(/^145/);
    await fireEvent.press(screen.getByTestId('wpm-decrease'));
    await fireEvent.press(screen.getByTestId('wpm-decrease'));
    expect(screen.getByTestId('wpm-value')).toHaveTextContent(/^135/);

    await advance(300);
    const saved = JSON.parse(
      (AsyncStorage.setItem as jest.Mock).mock.calls.at(-1)[1] as string,
    ) as Record<string, unknown>;
    expect(saved.fontSize).toBe(35);
    expect(saved.wpm).toBe(135);
  });
});

// ---------------------------------------------------------------------------
// Recording flow
// ---------------------------------------------------------------------------

describe('recording', () => {
  it('counts down, records, pauses on hold, and saves the take to the gallery', async () => {
    await seedSettings({ script: 'Hello there' });
    await renderMainScreen();
    await waitFor(() => expect(screen.getByTestId('record-button')).toBeEnabled());

    await fireEvent.press(screen.getByTestId('record-button'));

    // Countdown: 3, 2, 1 with camera and script controls locked. Speed and
    // font size stay adjustable (A−/A+ replace the Aa and Script buttons).
    expect(screen.getByTestId('countdown-overlay')).toBeOnTheScreen();
    expect(within(screen.getByTestId('countdown-overlay')).getByText('3')).toBeOnTheScreen();
    expect(screen.getByTestId('settings-button')).toBeDisabled();
    expect(screen.getByTestId('flip-camera-button')).toBeDisabled();
    expect(screen.queryByTestId('script-button')).toBeNull();
    expect(screen.queryByTestId('font-size-button')).toBeNull();
    expect(screen.getByTestId('font-decrease-button')).toBeEnabled();
    expect(screen.getByTestId('font-increase-button')).toBeEnabled();
    expect(screen.getByTestId('record-button')).toBeDisabled();
    expect(screen.getByTestId('wpm-increase')).toBeEnabled();
    expect(screen.getByTestId('wpm-decrease')).toBeEnabled();
    expect(mockCreateRecorder).not.toHaveBeenCalled();

    await advance(1000);
    expect(within(screen.getByTestId('countdown-overlay')).getByText('2')).toBeOnTheScreen();
    await advance(1000);
    expect(within(screen.getByTestId('countdown-overlay')).getByText('1')).toBeOnTheScreen();
    expect(mockCreateRecorder).not.toHaveBeenCalled();

    await advance(1000);

    // Recording is live.
    expect(screen.queryByTestId('countdown-overlay')).toBeNull();
    expect(mockCreateRecorder).toHaveBeenCalledWith({});
    expect(recorder.startRecording).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('status-chip')).toHaveTextContent('REC 0:00');
    expect(screen.getByTestId('record-button').props.accessibilityLabel).toBe('Stop recording');
    expect(screen.getByTestId('record-button')).toBeEnabled();
    expect(screen.getByTestId('settings-button')).toBeDisabled();
    expect(screen.getByTestId('control-hint')).toHaveTextContent(
      'Hold to pause · or tap ❚❚ on the script to stop it',
    );

    // Holding the screen pauses scrolling and shows paused feedback. (Wait
    // past the minimum recorded time so the video can pause too.)
    await advance(1000);
    const holdLayer = screen.getByTestId('hold-layer');
    await fireEvent(holdLayer, 'responderGrant');
    expect(screen.getByTestId('paused-badge')).toBeOnTheScreen();
    expect(screen.getByTestId('status-chip')).toHaveTextContent('Paused 0:01');
    expect(screen.getByTestId('control-hint')).toHaveTextContent(
      'Paused · video paused — release to resume scrolling',
    );
    expect(recorder.stopRecording).not.toHaveBeenCalled();

    await fireEvent(holdLayer, 'responderRelease');
    expect(screen.queryByTestId('paused-badge')).toBeNull();
    expect(screen.getByTestId('status-chip')).toHaveTextContent('REC 0:01');
    expect(screen.getByTestId('control-hint')).toHaveTextContent(
      'Hold to pause · or tap ❚❚ on the script to stop it',
    );

    // Stopping locks the controls and shows the saving state.
    mockSaveToGallery.mockResolvedValueOnce({ fileName: 'take-1.mp4', addedToAlbum: true });
    await fireEvent.press(screen.getByTestId('record-button'));
    expect(recorder.stopRecording).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('status-chip')).toHaveTextContent('Saving');
    expect(screen.getByTestId('record-button')).toBeDisabled();

    // The native recorder finishes; the file is saved and a toast confirms it.
    await act(async () => {
      recorder.finish('/cache/take-1.mp4');
    });

    expect(mockSaveToGallery).toHaveBeenCalledWith('/cache/take-1.mp4');
    expect(screen.getByTestId('toast')).toHaveTextContent('Saved to TeleprompterCam');
    expect(screen.queryByTestId('status-chip')).toBeNull();
    expect(screen.getByTestId('record-button').props.accessibilityLabel).toBe('Start recording');
    expect(screen.getByTestId('settings-button')).toBeEnabled();
    expect(screen.getByTestId('flip-camera-button')).toBeEnabled();
    expect(screen.getByTestId('script-button')).toBeEnabled();
    expect(Haptics.notificationAsync).toHaveBeenCalledWith('success');
  });

  it('cancels the countdown when the overlay is tapped', async () => {
    await renderMainScreen();
    await waitFor(() => expect(screen.getByTestId('record-button')).toBeEnabled());

    await fireEvent.press(screen.getByTestId('record-button'));
    expect(screen.getByTestId('countdown-overlay')).toBeOnTheScreen();

    await fireEvent.press(screen.getByTestId('countdown-overlay'));
    expect(screen.queryByTestId('countdown-overlay')).toBeNull();
    expect(screen.getByTestId('record-button').props.accessibilityLabel).toBe('Start recording');
    expect(screen.getByTestId('settings-button')).toBeEnabled();

    for (let second = 0; second < 5; second += 1) {
      await advance(1000);
    }
    expect(mockCreateRecorder).not.toHaveBeenCalled();
  });

  it('reports a gallery save failure as an error toast and returns to idle', async () => {
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    mockSaveToGallery.mockRejectedValueOnce(new Error('permission denied'));

    await renderMainScreen();
    await waitFor(() => expect(screen.getByTestId('record-button')).toBeEnabled());
    await pressRecordAndWaitForCountdownEnd();
    expect(screen.getByTestId('status-chip')).toHaveTextContent('REC 0:00');

    await fireEvent.press(screen.getByTestId('record-button'));
    await act(async () => {
      recorder.finish('/cache/take-1.mp4');
    });

    expect(screen.getByTestId('toast')).toHaveTextContent(
      'Couldn’t save the recording to your gallery.',
    );
    expect(screen.getByTestId('record-button').props.accessibilityLabel).toBe('Start recording');
    expect(screen.queryByTestId('paused-badge')).toBeNull();
  });

  it('recovers to idle when the native recorder fails mid-take', async () => {
    jest.spyOn(console, 'warn').mockImplementation(() => {});

    await renderMainScreen();
    await waitFor(() => expect(screen.getByTestId('record-button')).toBeEnabled());
    await pressRecordAndWaitForCountdownEnd();

    await act(async () => {
      recorder.fail(new Error('camera disconnected'));
    });

    expect(screen.getByTestId('toast')).toHaveTextContent(
      'Recording failed unexpectedly. Please try again.',
    );
    expect(screen.getByTestId('record-button').props.accessibilityLabel).toBe('Start recording');
    expect(screen.getByTestId('settings-button')).toBeEnabled();
    expect(mockSaveToGallery).not.toHaveBeenCalled();
  });

  it('allows a second take right after the first one is saved', async () => {
    await renderMainScreen();
    await waitFor(() => expect(screen.getByTestId('record-button')).toBeEnabled());

    await pressRecordAndWaitForCountdownEnd();
    expect(recorder.startRecording).toHaveBeenCalledTimes(1);
    await fireEvent.press(screen.getByTestId('record-button'));
    await act(async () => {
      recorder.finish('/cache/take-1.mp4');
    });
    expect(screen.getByTestId('record-button').props.accessibilityLabel).toBe('Start recording');
    expect(mockCreateRecorder).toHaveBeenCalledTimes(1);

    // Second take uses a fresh recorder.
    const secondRecorder = createFakeRecorder();
    mockCreateRecorder.mockImplementationOnce(async () => secondRecorder);
    await pressRecordAndWaitForCountdownEnd();

    expect(mockCreateRecorder).toHaveBeenCalledTimes(2);
    expect(secondRecorder.startRecording).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('status-chip')).toHaveTextContent('REC 0:00');
  });
});

// ---------------------------------------------------------------------------
// Overlay layout and gesture controls
// ---------------------------------------------------------------------------

describe('computeOverlayHeight', () => {
  it('returns 0 before the stage has been measured', () => {
    expect(computeOverlayHeight(0)).toBe(0);
    expect(computeOverlayHeight(-100)).toBe(0);
  });

  it('starts as a short card on a typical stage', () => {
    expect(computeOverlayHeight(560)).toBe(213);
    expect(computeOverlayHeight(460)).toBe(175);
  });

  it('keeps a few lines on short stages and never exceeds the stage', () => {
    expect(computeOverlayHeight(300)).toBe(120);
    expect(computeOverlayHeight(100)).toBe(100);
    expect(computeOverlayHeight(16)).toBe(16);
  });

  it('follows the saved size, within the minimum and the stage', () => {
    expect(computeOverlayHeight(560, 0.5)).toBe(280);
    expect(computeOverlayHeight(560, 1)).toBe(560);
    expect(computeOverlayHeight(560, 4)).toBe(560);
    expect(computeOverlayHeight(560, 0.01)).toBe(120);
    expect(computeOverlayHeight(2000, 0.5)).toBe(1000);
  });
});

describe('touch controls', () => {
  it('steps the speed with −/+, repeats while held, and saves on release', async () => {
    await seedSettings({ wpm: 140 });
    await renderMainScreen();
    await waitFor(() => expect(screen.getByTestId('wpm-value')).toHaveTextContent(/^140/));
    await advance(300); // let the hydrated settings flush
    (AsyncStorage.setItem as jest.Mock).mockClear();

    // A tap is one 5 WPM step, saved straight away.
    await fireEvent.press(screen.getByTestId('wpm-increase'));
    expect(screen.getByTestId('wpm-value')).toHaveTextContent(/^145/);
    await act(async () => {});
    expect(lastStored().wpm).toBe(145);
    expect(Haptics.selectionAsync).toHaveBeenCalled();

    // Holding repeats the step until the finger lifts.
    const minus = screen.getByTestId('wpm-decrease');
    await fireEvent(minus, 'pressIn');
    await fireEvent(minus, 'longPress');
    expect(screen.getByTestId('wpm-value')).toHaveTextContent(/^140/);
    await advance(STEP_REPEAT_INTERVAL_MS * 3);
    expect(screen.getByTestId('wpm-value')).toHaveTextContent(/^125/);
    (AsyncStorage.setItem as jest.Mock).mockClear();
    await fireEvent(minus, 'pressOut');
    await act(async () => {});
    expect(lastStored().wpm).toBe(125);
    await advance(STEP_REPEAT_INTERVAL_MS * 3);
    expect(screen.getByTestId('wpm-value')).toHaveTextContent(/^125/);

    // The value never leaves the allowed range and the button dims at the limit.
    for (let i = 0; i < 40; i += 1) await fireEvent.press(screen.getByTestId('wpm-decrease'));
    expect(screen.getByTestId('wpm-value')).toHaveTextContent(/^60/);
    expect(screen.getByTestId('wpm-decrease')).toBeDisabled();
  });

  it('stops a held −/+ repeat when the limit disables the button', async () => {
    await seedSettings({ wpm: 230 });
    await renderMainScreen();
    await waitFor(() => expect(screen.getByTestId('wpm-value')).toHaveTextContent(/^230/));
    await advance(300);
    (AsyncStorage.setItem as jest.Mock).mockClear();

    const plus = screen.getByTestId('wpm-increase');
    await fireEvent(plus, 'pressIn');
    await fireEvent(plus, 'longPress');
    await advance(STEP_REPEAT_INTERVAL_MS * 5);
    expect(screen.getByTestId('wpm-value')).toHaveTextContent(/^240/);
    expect(screen.getByTestId('wpm-increase')).toBeDisabled();
    await act(async () => {});
    expect(lastStored().wpm).toBe(240);
  });

  it('lets the overlay be dragged near the lens and persists the position', async () => {
    await seedSettings({ script: 'Drag me around', overlayPosition: 0 });
    await renderMainScreen();
    await waitFor(() => expect(screen.getByTestId('script-text')).toBeOnTheScreen());
    await advance(300);
    (AsyncStorage.setItem as jest.Mock).mockClear();

    const handle = screen.getByTestId('overlay-drag-handle');
    const shouldClaim = handle.props.onStartShouldSetResponder as () => boolean;
    expect(shouldClaim()).toBe(true);

    // Stage 560px tall, minus 50px for the top bar row under the card ->
    // 510px for the card, which defaults to 194px, so the draggable range is
    // 316px. Dragging 158px down places the overlay exactly halfway.
    await fireEvent(handle, 'responderGrant', { nativeEvent: { pageY: 200 } });
    await fireEvent(handle, 'responderMove', { nativeEvent: { pageY: 358 } });
    await fireEvent(handle, 'responderRelease', { nativeEvent: { pageY: 358 } });

    await advance(300);
    const saved = JSON.parse(
      (AsyncStorage.setItem as jest.Mock).mock.calls.at(-1)[1] as string,
    ) as Record<string, unknown>;
    expect(saved.overlayPosition).toBeCloseTo(0.5, 5);

    // The status row sits right under the card and follows it; settings
    // moved to the bottom-right of the controls.
    const footer = screen.getByTestId('stage-footer');
    expect(within(footer).queryByTestId('settings-button')).toBeNull();
    expect(screen.getByTestId('settings-button')).toBeOnTheScreen();
    expect(StyleSheet.flatten(footer.props.style as StyleProp<ViewStyle>)?.top).toBeCloseTo(
      158 + 194 + 6,
      5,
    );

    // Dragging beyond the stage clamps to the bottom (position 1).
    await fireEvent(handle, 'responderGrant', { nativeEvent: { pageY: 100 } });
    await fireEvent(handle, 'responderMove', { nativeEvent: { pageY: 5000 } });
    await fireEvent(handle, 'responderRelease', { nativeEvent: { pageY: 5000 } });
    await advance(300);
    const clamped = JSON.parse(
      (AsyncStorage.setItem as jest.Mock).mock.calls.at(-1)[1] as string,
    ) as Record<string, unknown>;
    expect(clamped.overlayPosition).toBe(1);
  });

  it('resizes the card from its bottom edge, keeps its top edge and saves the size', async () => {
    await seedSettings({ script: 'Resize me', overlayPosition: 0.5, layoutVersion: 2 });
    await renderMainScreen();
    await waitFor(() => expect(screen.getByTestId('script-text')).toBeOnTheScreen());
    await advance(300);
    (AsyncStorage.setItem as jest.Mock).mockClear();

    const overlayTop = () =>
      (
        StyleSheet.flatten(screen.getByTestId('script-overlay').props.style as StyleProp<ViewStyle>)
          ?.transform as { translateY: number }[]
      )[0].translateY;
    const overlayHeight = () =>
      StyleSheet.flatten(screen.getByTestId('script-overlay').props.style as StyleProp<ViewStyle>)
        ?.height;
    const lastSaved = () =>
      JSON.parse(
        (AsyncStorage.setItem as jest.Mock).mock.calls.at(-1)[1] as string,
      ) as Record<string, number>;

    // 510px for the card: 194px tall by default, halfway down at 158px.
    expect(overlayHeight()).toBe(194);
    expect(overlayTop()).toBe(158);

    const grip = screen.getByTestId('overlay-resize-handle');
    expect((grip.props.onStartShouldSetResponder as () => boolean)()).toBe(true);

    // Drag the bottom edge 50px down: taller, same top edge.
    await fireEvent(grip, 'responderGrant', { nativeEvent: { pageY: 400 } });
    await fireEvent(grip, 'responderMove', { nativeEvent: { pageY: 450 } });
    expect(overlayHeight()).toBe(244);
    expect(overlayTop()).toBe(158);
    await fireEvent(grip, 'responderRelease', { nativeEvent: { pageY: 450 } });
    await advance(300);

    expect(overlayHeight()).toBe(244);
    expect(overlayTop()).toBeCloseTo(158, 5);
    expect(lastSaved().overlaySize).toBeCloseTo(244 / 510, 5);
    expect(lastSaved().overlayPosition).toBeCloseTo(158 / (510 - 244), 5);
    const footer = screen.getByTestId('stage-footer');
    expect(StyleSheet.flatten(footer.props.style as StyleProp<ViewStyle>)?.top).toBeCloseTo(
      158 + 244 + 6,
      5,
    );

    // It cannot grow past the bottom of the space or shrink below a few lines.
    await fireEvent(grip, 'responderGrant', { nativeEvent: { pageY: 400 } });
    await fireEvent(grip, 'responderMove', { nativeEvent: { pageY: 5000 } });
    expect(overlayHeight()).toBe(510 - 158);
    await fireEvent(grip, 'responderMove', { nativeEvent: { pageY: -5000 } });
    expect(overlayHeight()).toBe(120);
    await fireEvent(grip, 'responderRelease', { nativeEvent: { pageY: -5000 } });
    await advance(300);
    expect(lastSaved().overlaySize).toBeCloseTo(120 / 510, 5);
    expect(overlayTop()).toBeCloseTo(158, 5);
  });

  it('keeps the saved card height after a restart', async () => {
    await seedSettings({ script: 'Tall card', overlayPosition: 0, overlaySize: 0.5 });
    await renderMainScreen();
    await waitFor(() => expect(screen.getByTestId('script-text')).toBeOnTheScreen());
    expect(
      StyleSheet.flatten(screen.getByTestId('script-overlay').props.style as StyleProp<ViewStyle>)
        ?.height,
    ).toBe(255);
  });

  it('locks the overlay resize grip while a take is in progress', async () => {
    await seedSettings({ script: 'Locked while recording' });
    await renderMainScreen();
    await waitFor(() => expect(screen.getByTestId('record-button')).toBeEnabled());
    await pressRecordAndWaitForCountdownEnd();

    const grip = screen.getByTestId('overlay-resize-handle');
    expect((grip.props.onStartShouldSetResponder as () => boolean)()).toBe(false);
    expect(grip.props.pointerEvents).toBe('none');
  });

  it('locks the overlay drag handle while a take is in progress', async () => {
    await seedSettings({ script: 'Locked while recording' });
    await renderMainScreen();
    await waitFor(() => expect(screen.getByTestId('record-button')).toBeEnabled());
    await pressRecordAndWaitForCountdownEnd();

    const handle = screen.getByTestId('overlay-drag-handle');
    const shouldClaim = handle.props.onStartShouldSetResponder as () => boolean;
    expect(shouldClaim()).toBe(false);
    expect(handle.props.pointerEvents).toBe('none');
  });

  it('keeps the speed buttons live while recording and locks them while saving', async () => {
    await renderMainScreen();
    await waitFor(() => expect(screen.getByTestId('record-button')).toBeEnabled());
    await pressRecordAndWaitForCountdownEnd();

    expect(screen.getByTestId('wpm-increase')).toBeEnabled();
    expect(screen.getByTestId('wpm-decrease')).toBeEnabled();

    await fireEvent.press(screen.getByTestId('record-button'));
    expect(screen.getByTestId('wpm-increase')).toBeDisabled();
    expect(screen.getByTestId('wpm-decrease')).toBeDisabled();
    expect(screen.getByTestId('font-decrease-button')).toBeDisabled();
    expect(screen.getByTestId('font-increase-button')).toBeDisabled();
  });
});

describe('scrolling during a take', () => {
  it('moves the script text while recording and freezes while held', async () => {
    await seedSettings({
      script: 'One two three four five six seven eight nine ten eleven twelve',
      wpm: 120,
      fontSize: 36,
    });
    await renderMainScreen();
    await waitFor(() => expect(screen.getByTestId('script-text')).toBeOnTheScreen());

    // Give the script text and the overlay viewport real measured sizes so the
    // engine has a scroll range (jsdom does not run layout).
    await fireEvent(screen.getByTestId('script-viewport'), 'layout', {
      nativeEvent: { layout: { x: 0, y: 0, width: 362, height: 300 } },
    });
    await fireEvent(screen.getByTestId('script-text'), 'layout', {
      nativeEvent: { layout: { x: 0, y: 0, width: 320, height: 1400 } },
    });

    const offsetNow = (): number => {
      const style = StyleSheet.flatten(
        screen.getByTestId('script-content').props.style as StyleProp<ViewStyle>,
      ) as { transform?: { translateY?: number }[] };
      return style.transform?.[0]?.translateY ?? 0;
    };

    // Idle: the script must not move, even as time passes.
    expect(offsetNow()).toBeCloseTo(0, 5);
    await advance(1000);
    expect(offsetNow()).toBeCloseTo(0, 5);

    await waitFor(() => expect(screen.getByTestId('record-button')).toBeEnabled());
    await pressRecordAndWaitForCountdownEnd();

    // Recording: elapsed time advances the text upwards (negative translateY).
    await advance(1000);
    const moved = offsetNow();
    expect(moved).toBeLessThan(0);
    // 12 words at 120 WPM = 6 s; about 1202 px of travel -> ~200 px/s.
    expect(moved).toBeCloseTo(-200, -1);

    // Holding the screen freezes the scroll where it is.
    await fireEvent(screen.getByTestId('hold-layer'), 'responderGrant');
    await advance(1000);
    expect(offsetNow()).toBeCloseTo(moved, 3);

    // Releasing resumes from the same point, without jumping ahead.
    await fireEvent(screen.getByTestId('hold-layer'), 'responderRelease');
    await advance(100);
    expect(offsetNow()).toBeLessThan(moved);
    expect(offsetNow()).toBeGreaterThan(moved - 50);
  });

  it('keeps the script at the top when a take is not running', async () => {
    await seedSettings({ script: 'Short script for the idle case', wpm: 140 });
    await renderMainScreen();
    await waitFor(() => expect(screen.getByTestId('script-text')).toBeOnTheScreen());
    await fireEvent(screen.getByTestId('script-viewport'), 'layout', {
      nativeEvent: { layout: { x: 0, y: 0, width: 362, height: 300 } },
    });
    await fireEvent(screen.getByTestId('script-text'), 'layout', {
      nativeEvent: { layout: { x: 0, y: 0, width: 320, height: 1200 } },
    });

    await advance(2000);

    const style = StyleSheet.flatten(
      screen.getByTestId('script-content').props.style as StyleProp<ViewStyle>,
    ) as { transform?: { translateY?: number }[] };
    expect(style.transform?.[0]?.translateY ?? 0).toBeCloseTo(0, 5);
  });

  it('still scrolls from an estimated text height when no text layout is reported', async () => {
    await seedSettings({ script: 'word '.repeat(120), wpm: 140, fontSize: 36 });
    await renderMainScreen();
    await waitFor(() => expect(screen.getByTestId('script-text')).toBeOnTheScreen());

    // Only the viewport reports a size; the Text layout event never arrives.
    await fireEvent(screen.getByTestId('script-viewport'), 'layout', {
      nativeEvent: { layout: { x: 0, y: 0, width: 362, height: 300 } },
    });

    await pressRecordAndWaitForCountdownEnd();
    await advance(1000);

    const style = StyleSheet.flatten(
      screen.getByTestId('script-content').props.style as StyleProp<ViewStyle>,
    ) as { transform?: { translateY?: number }[] };
    expect(style.transform?.[0]?.translateY ?? 0).toBeLessThan(0);
  });

  it('lays the script out at its full height so long text is never clamped', async () => {
    await seedSettings({ script: 'word '.repeat(120), wpm: 140, fontSize: 36 });
    await renderMainScreen();
    await waitFor(() => expect(screen.getByTestId('script-text')).toBeOnTheScreen());
    const style = StyleSheet.flatten(
      screen.getByTestId('script-content').props.style as StyleProp<ViewStyle>,
    ) as ViewStyle;
    expect(style.position).toBe('absolute');
  });

  it('scrolls a long unbroken token (hash) at a sensible pace', async () => {
    const hash = 'sha256:' + '04983c9a46ec24a00bbaeac0444c8f9d4e2ee20444c8f9d4e2ee2abcd1234';
    await seedSettings({ script: hash, wpm: 140, fontSize: 36 });
    await renderMainScreen();
    await waitFor(() => expect(screen.getByTestId('script-text')).toBeOnTheScreen());

    // Real device geometry from the diagnostics screenshot: overlay viewport
    // 330x257, five lines of 36px text = 245px tall.
    await fireEvent(screen.getByTestId('script-viewport'), 'layout', {
      nativeEvent: { layout: { x: 0, y: 0, width: 330, height: 257 } },
    });
    await fireEvent(screen.getByTestId('script-text'), 'layout', {
      nativeEvent: { layout: { x: 0, y: 0, width: 290, height: 245 } },
    });

    await pressRecordAndWaitForCountdownEnd();
    await advance(1000);

    const style = StyleSheet.flatten(
      screen.getByTestId('script-content').props.style as StyleProp<ViewStyle>,
    ) as { transform?: { translateY?: number }[] };
    const moved = style.transform?.[0]?.translateY ?? 0;
    // 76 px of travel over ~6.4 s of pacing (long token counted as ~15 words)
    // is a gentle ~12 px/s, not a single-frame jump to the end.
    expect(moved).toBeLessThan(0);
    expect(moved).toBeGreaterThan(-20);
  });

  it('ignores a clamped text measurement and scrolls using the estimate', async () => {
    const hash = 'sha256:' + '04983c9a46ec24a00bbaeac0444c8f9d4e2ee20444c8f9d4e2ee2abcd1234';
    await seedSettings({ script: hash, wpm: 140, fontSize: 36 });
    await renderMainScreen();
    await waitFor(() => expect(screen.getByTestId('script-text')).toBeOnTheScreen());

    await fireEvent(screen.getByTestId('script-viewport'), 'layout', {
      nativeEvent: { layout: { x: 0, y: 0, width: 330, height: 257 } },
    });
    // 185 === 257 - round(257*0.02) - round(257*0.26): the signature of text
    // constrained to the viewport inner height on device.
    await fireEvent(screen.getByTestId('script-text'), 'layout', {
      nativeEvent: { layout: { x: 0, y: 0, width: 290, height: 185 } },
    });

    await pressRecordAndWaitForCountdownEnd();
    await advance(1000);

    const style = StyleSheet.flatten(
      screen.getByTestId('script-content').props.style as StyleProp<ViewStyle>,
    ) as { transform?: { translateY?: number }[] };
    expect(style.transform?.[0]?.translateY ?? 0).toBeLessThan(0);
  });

  it('shows live scroll diagnostics from a long press on the brand mark', async () => {
    await seedSettings({
      script: 'One two three four five six seven eight nine ten eleven twelve',
      wpm: 120,
      fontSize: 36,
    });
    await renderMainScreen();
    await waitFor(() => expect(screen.getByTestId('script-text')).toBeOnTheScreen());
    await fireEvent(screen.getByTestId('script-viewport'), 'layout', {
      nativeEvent: { layout: { x: 0, y: 0, width: 362, height: 300 } },
    });
    await fireEvent(screen.getByTestId('script-text'), 'layout', {
      nativeEvent: { layout: { x: 0, y: 0, width: 320, height: 1400 } },
    });
    await pressRecordAndWaitForCountdownEnd();
    await advance(500);

    await fireEvent(screen.getByTestId('status-chip-button'), 'longPress');

    expect(screen.getByTestId('scroll-diagnostics')).toBeOnTheScreen();
    expect(screen.getByTestId('diag-status')).toHaveTextContent(
      'status recording · recording true',
    );
    expect(screen.getByTestId('diag-scroll')).toHaveTextContent(/offset [1-9]/);
    expect(screen.getByTestId('diag-scroll')).toHaveTextContent(/\/ 1184 px/);

    await fireEvent.press(screen.getByTestId('diagnostics-close'));
    expect(screen.queryByTestId('scroll-diagnostics')).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Live adjustments, tap-to-pause and saved settings during a take
// ---------------------------------------------------------------------------

describe('adjusting a take while recording', () => {
  const SCRIPT = 'One two three four five six seven eight nine ten eleven twelve';

  async function renderMeasuredScript(): Promise<void> {
    await seedSettings({ script: SCRIPT, wpm: 120, fontSize: 36 });
    await renderMainScreen();
    await waitFor(() => expect(screen.getByTestId('script-text')).toBeOnTheScreen());
    await fireEvent(screen.getByTestId('script-viewport'), 'layout', {
      nativeEvent: { layout: { x: 0, y: 0, width: 362, height: 300 } },
    });
    await fireEvent(screen.getByTestId('script-text'), 'layout', {
      nativeEvent: { layout: { x: 0, y: 0, width: 320, height: 1400 } },
    });
    await waitFor(() => expect(screen.getByTestId('record-button')).toBeEnabled());
  }

  function offsetNow(): number {
    const style = StyleSheet.flatten(
      screen.getByTestId('script-content').props.style as StyleProp<ViewStyle>,
    ) as { transform?: { translateY?: number }[] };
    return style.transform?.[0]?.translateY ?? 0;
  }

  function scriptFontSize(): number {
    const style = StyleSheet.flatten(
      screen.getByTestId('script-text').props.style as StyleProp<ViewStyle>,
    ) as { fontSize?: number };
    return style.fontSize ?? 0;
  }

  function lastSaved(): Record<string, unknown> {
    return JSON.parse((AsyncStorage.setItem as jest.Mock).mock.calls.at(-1)[1] as string) as Record<
      string,
      unknown
    >;
  }

  it('turns the play button into the take pause button and toggles the script until tapped again', async () => {
    await renderMeasuredScript();
    // Outside a take the same button offers a practice scroll.
    expect(screen.getByTestId('script-pause-button').props.accessibilityLabel).toBe(
      'Practice script',
    );

    await pressRecordAndWaitForCountdownEnd();
    await advance(1000);
    const pauseButton = screen.getByTestId('script-pause-button');
    expect(pauseButton.props.accessibilityLabel).toBe('Pause script');

    // Tap to stop the script: it stays frozen without holding the screen.
    await fireEvent.press(pauseButton);
    const frozen = offsetNow();
    expect(frozen).toBeLessThan(0);
    expect(screen.getByTestId('paused-badge')).toBeOnTheScreen();
    expect(screen.getByTestId('script-pause-button').props.accessibilityLabel).toBe(
      'Resume script',
    );
    expect(screen.getByTestId('control-hint')).toHaveTextContent(
      'Script stopped · video paused — tap ▶ on the script to resume',
    );
    await advance(2000);
    expect(offsetNow()).toBeCloseTo(frozen, 3);
    expect(recorder.stopRecording).not.toHaveBeenCalled();

    // A hold-and-release while stopped must not restart the script.
    await fireEvent(screen.getByTestId('hold-layer'), 'responderGrant');
    await fireEvent(screen.getByTestId('hold-layer'), 'responderRelease');
    await advance(1000);
    expect(offsetNow()).toBeCloseTo(frozen, 3);

    // Tapping again resumes from the same place.
    await fireEvent.press(screen.getByTestId('script-pause-button'));
    expect(screen.queryByTestId('paused-badge')).toBeNull();
    await advance(100);
    expect(offsetNow()).toBeLessThan(frozen);
    expect(offsetNow()).toBeGreaterThan(frozen - 50);

    // The hold gesture still works on its own.
    await fireEvent(screen.getByTestId('hold-layer'), 'responderGrant');
    const held = offsetNow();
    await advance(1000);
    expect(offsetNow()).toBeCloseTo(held, 3);
    await fireEvent(screen.getByTestId('hold-layer'), 'responderRelease');
  });

  it('does not carry a tapped pause into the next take', async () => {
    await renderMeasuredScript();
    await pressRecordAndWaitForCountdownEnd();
    await fireEvent.press(screen.getByTestId('script-pause-button'));
    expect(screen.getByTestId('paused-badge')).toBeOnTheScreen();

    mockSaveToGallery.mockResolvedValueOnce({ fileName: 'take-1.mp4', addedToAlbum: true });
    await fireEvent.press(screen.getByTestId('record-button'));
    await act(async () => {
      recorder.finish('/cache/take-1.mp4');
    });
    expect(screen.getByTestId('script-pause-button').props.accessibilityLabel).toBe(
      'Practice script',
    );

    recorder = createFakeRecorder();
    mockCreateRecorder.mockReturnValue(recorder);
    await pressRecordAndWaitForCountdownEnd();
    expect(screen.queryByTestId('paused-badge')).toBeNull();
    expect(screen.getByTestId('script-pause-button').props.accessibilityLabel).toBe('Pause script');
    await advance(500);
    expect(offsetNow()).toBeLessThan(0);
  });

  it('restarts a take: discards it, counts down 3-2-1 and records again from the top', async () => {
    await renderMeasuredScript();
    expect(screen.queryByTestId('restart-button')).toBeNull();
    await pressRecordAndWaitForCountdownEnd();
    await advance(1000);
    expect(offsetNow()).toBeLessThan(0);

    const next = createFakeRecorder();
    mockCreateRecorder.mockReturnValue(next);
    await fireEvent.press(screen.getByTestId('restart-button'));

    // Straight back to the countdown, with the script at its first line.
    expect(within(screen.getByTestId('countdown-overlay')).getByText('3')).toBeOnTheScreen();
    expect(offsetNow()).toBeCloseTo(0, 5);
    expect(recorder.stopRecording).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Take discarded — starting again')).toBeOnTheScreen();
    expect(screen.queryByTestId('restart-button')).toBeNull();

    // The thrown-away take never reaches the gallery.
    await act(async () => {
      recorder.finish('/cache/bad-take.mp4');
    });
    expect(mockSaveToGallery).not.toHaveBeenCalled();
    expect(mockDiscardRecording).toHaveBeenCalledWith('/cache/bad-take.mp4');

    await advance(1000);
    expect(within(screen.getByTestId('countdown-overlay')).getByText('2')).toBeOnTheScreen();
    await advance(1000);
    await advance(1000);
    expect(screen.queryByTestId('countdown-overlay')).toBeNull();
    expect(next.startRecording).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('script-pause-button').props.accessibilityLabel).toBe('Pause script');
    expect(screen.getByTestId('restart-button')).toBeOnTheScreen();
    await advance(500);
    expect(offsetNow()).toBeLessThan(0);
    expect(mockSaveToGallery).not.toHaveBeenCalled();
  });

  describe('dragging the record button onto the bin', () => {
    type Responder = (event: unknown) => unknown;
    const touch = (pageY: number, others: { identifier: number; pageY: number }[] = []) => ({
      nativeEvent: {
        identifier: 7,
        pageY,
        touches: [...others, { identifier: 7, pageY }],
      },
    });
    const send = async (handler: string, event: unknown = touch(700)): Promise<unknown> => {
      let result: unknown;
      await act(async () => {
        const target = screen.getByTestId('record-button-drag');
        result = (target.props[handler] as Responder)(event);
      });
      return result;
    };
    /** Finger down at 700 and dragged to `pageY`, the way React Native does it. */
    const dragTo = async (pageY: number) => {
      expect(await send('onStartShouldSetResponderCapture')).toBe(false);
      expect(await send('onMoveShouldSetResponderCapture', touch(732))).toBe(true);
      await send('onResponderGrant', touch(732));
      await send('onResponderMove', touch(pageY));
    };

    it('deletes the take: nothing saved, no new take', async () => {
      await renderMeasuredScript();
      await pressRecordAndWaitForCountdownEnd();
      await advance(1000);
      expect(screen.queryByTestId('record-delete-bin')).toBeNull();

      await dragTo(730);
      expect(screen.getByTestId('record-delete-bin')).toBeOnTheScreen();
      expect(screen.getByTestId('record-delete-label')).toHaveTextContent('Drag down to delete');
      await send('onResponderMove', touch(770));
      expect(screen.getByTestId('record-delete-label')).toHaveTextContent('Release to delete');
      expect(recorder.stopRecording).not.toHaveBeenCalled();
      await send('onResponderRelease', touch(770));

      expect(recorder.stopRecording).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId('toast')).toHaveTextContent('Recording deleted — not saved');
      expect(screen.getByTestId('record-button').props.accessibilityLabel).toBe('Start recording');
      expect(offsetNow()).toBeCloseTo(0, 5);
      await act(async () => recorder.finish('/cache/unwanted.mp4'));
      await advance(6000);
      expect(mockDiscardRecording).toHaveBeenCalledWith('/cache/unwanted.mp4');
      expect(mockSaveToGallery).not.toHaveBeenCalled();
      expect(screen.queryByTestId('countdown-overlay')).toBeNull();
      expect(recorder.startRecording).toHaveBeenCalledTimes(1);
      expect(screen.queryByTestId('record-delete-bin')).toBeNull();
    });

    it('keeps recording when let go before the bin, dragged back or interrupted', async () => {
      await renderMeasuredScript();
      await pressRecordAndWaitForCountdownEnd();
      await dragTo(740);
      await send('onResponderRelease');
      await dragTo(775);
      await send('onResponderMove', touch(720));
      expect(screen.getByTestId('record-delete-label')).toHaveTextContent('Drag down to delete');
      await send('onResponderRelease');
      await dragTo(775);
      await send('onResponderTerminate');
      // A second finger further down is not the one dragging.
      await dragTo(730);
      await send('onResponderMove', touch(730, [{ identifier: 8, pageY: 800 }]));
      await send('onResponderRelease');
      await advance(1000);
      expect(recorder.stopRecording).not.toHaveBeenCalled();
      expect(screen.queryByTestId('record-delete-bin')).toBeNull();
      expect(screen.getByTestId('record-button').props.accessibilityLabel).toBe('Stop recording');

      // And a tap still stops and saves.
      await fireEvent.press(screen.getByTestId('record-button'));
      await act(async () => recorder.finish());
      expect(mockSaveToGallery).toHaveBeenCalledTimes(1);
      expect(mockDiscardRecording).not.toHaveBeenCalled();
    });

    it('leaves a quick tap that slides a little to the stop button', async () => {
      await renderMeasuredScript();
      await pressRecordAndWaitForCountdownEnd();
      await send('onStartShouldSetResponderCapture');
      await fireEvent(screen.getByTestId('record-button'), 'pressIn');
      expect(await send('onMoveShouldSetResponderCapture', touch(725))).toBe(false);
      // Held until the bin shows, the same small move starts the drag.
      await advance(300);
      expect(await send('onMoveShouldSetResponderCapture', touch(705))).toBe(false);
      expect(await send('onMoveShouldSetResponderCapture', touch(725))).toBe(true);
    });

    it('shows the bin on a hold, and does nothing while not recording', async () => {
      await renderMeasuredScript();
      await send('onStartShouldSetResponderCapture');
      expect(await send('onMoveShouldSetResponderCapture', touch(780))).toBe(false);
      await pressRecordAndWaitForCountdownEnd();
      await fireEvent(screen.getByTestId('record-button'), 'pressIn');
      await advance(300);
      expect(screen.getByTestId('record-delete-bin')).toBeOnTheScreen();
      await fireEvent(screen.getByTestId('record-button'), 'pressOut');
      await advance(1000);
      expect(screen.queryByTestId('record-delete-bin')).toBeNull();
      expect(recorder.stopRecording).not.toHaveBeenCalled();
    });

    it('does not delete a take that ended while the finger was on the bin', async () => {
      await renderMeasuredScript();
      await pressRecordAndWaitForCountdownEnd();
      await dragTo(775);
      await fireEvent.press(screen.getByTestId('record-button'));
      await act(async () => recorder.finish());
      await send('onResponderRelease', touch(775));
      expect(mockSaveToGallery).toHaveBeenCalledTimes(1);
      expect(mockDiscardRecording).not.toHaveBeenCalled();
    });

    it('can be done from a screen reader', async () => {
      await renderMeasuredScript();
      await pressRecordAndWaitForCountdownEnd();
      await fireEvent(screen.getByTestId('record-button'), 'accessibilityAction', {
        nativeEvent: { actionName: 'delete' },
      });
      await act(async () => recorder.finish('/cache/unwanted.mp4'));
      expect(mockDiscardRecording).toHaveBeenCalledWith('/cache/unwanted.mp4');
      expect(mockSaveToGallery).not.toHaveBeenCalled();
    });
  });

  it('practices the script without recording: play, pause, hold and resume', async () => {
    await renderMeasuredScript();
    const button = () => screen.getByTestId('script-pause-button');

    // Idle and untouched: the script stays put.
    await advance(1000);
    expect(offsetNow()).toBeCloseTo(0, 5);

    await fireEvent.press(button());
    expect(button().props.accessibilityLabel).toBe('Pause practice');
    await advance(1000);
    const moved = offsetNow();
    expect(moved).toBeLessThan(0);
    expect(recorder.startRecording).not.toHaveBeenCalled();
    expect(screen.queryByTestId('rec-indicator')).toBeNull();

    // Holding the screen pauses practice like it pauses a take.
    await fireEvent(screen.getByTestId('hold-layer'), 'responderGrant');
    const held = offsetNow();
    expect(screen.getByTestId('paused-badge')).toBeOnTheScreen();
    await advance(1000);
    expect(offsetNow()).toBeCloseTo(held, 3);
    await fireEvent(screen.getByTestId('hold-layer'), 'responderRelease');
    await advance(500);
    expect(offsetNow()).toBeLessThan(held);

    // Pause keeps the place; play continues from it.
    await fireEvent.press(button());
    expect(button().props.accessibilityLabel).toBe('Practice script');
    const stopped = offsetNow();
    await advance(1000);
    expect(offsetNow()).toBeCloseTo(stopped, 3);
    await fireEvent.press(button());
    await advance(200);
    expect(offsetNow()).toBeLessThan(stopped);
    expect(offsetNow()).toBeGreaterThan(stopped - 50);
    expect(recorder.startRecording).not.toHaveBeenCalled();
  });

  it('stops practice at the end, plays it again from the top, and records from the top', async () => {
    await renderMeasuredScript();
    const button = () => screen.getByTestId('script-pause-button');
    await fireEvent.press(button());
    await advance(500);

    // Drag the script to its last line: practice ends there.
    const viewport = screen.getByTestId('script-viewport');
    await fireEvent(viewport, 'responderGrant', { nativeEvent: { pageY: 500 } });
    await fireEvent(viewport, 'responderMove', { nativeEvent: { pageY: 480 } });
    await fireEvent(viewport, 'responderMove', { nativeEvent: { pageY: -5000 } });
    await fireEvent(viewport, 'responderRelease', { nativeEvent: { pageY: -5000 } });
    expect(button().props.accessibilityLabel).toBe('Practice script');
    const end = offsetNow();
    expect(end).toBeLessThan(-500);
    // Reaching the end of a practice run is not announced as a take ending.
    expect(screen.queryByText(/still recording/)).toBeNull();
    await advance(1000);
    expect(offsetNow()).toBeCloseTo(end, 3);

    // Play again starts over from the first line.
    await fireEvent.press(button());
    await advance(200);
    expect(offsetNow()).toBeGreaterThan(-50);
    expect(offsetNow()).toBeLessThan(0);

    // Recording ends practice and the take starts from the first line.
    await advance(1000);
    expect(offsetNow()).toBeLessThan(-10);
    await fireEvent.press(screen.getByTestId('record-button'));
    expect(offsetNow()).toBeCloseTo(0, 5);
    await advance(1000);
    await advance(1000);
    await advance(1000);
    expect(button().props.accessibilityLabel).toBe('Pause script');
    expect(recorder.startRecording).toHaveBeenCalledTimes(1);
  });

  it('changes font size with A−/A+ during a take, updates the script, and saves it', async () => {
    await renderMeasuredScript();
    await pressRecordAndWaitForCountdownEnd();
    await advance(300);
    (AsyncStorage.setItem as jest.Mock).mockClear();

    await fireEvent.press(screen.getByTestId('font-increase-button'));
    expect(scriptFontSize()).toBe(38);
    expect(screen.getByTestId('font-increase-button')).toHaveTextContent(/38/);
    // Saved straight away, without waiting for the debounce.
    await act(async () => {});
    expect(lastSaved().fontSize).toBe(38);

    await fireEvent.press(screen.getByTestId('font-decrease-button'));
    await fireEvent.press(screen.getByTestId('font-decrease-button'));
    expect(scriptFontSize()).toBe(34);
    await act(async () => {});
    expect(lastSaved().fontSize).toBe(34);

    // Recording keeps going the whole time.
    expect(recorder.stopRecording).not.toHaveBeenCalled();
    expect(screen.getByTestId('status-chip')).toHaveTextContent(/REC/);
  });

  it('rescales the reading position in the same render as an A+ tap, before re-measuring', async () => {
    await renderMeasuredScript();
    await pressRecordAndWaitForCountdownEnd();
    await advance(1000);
    const before = offsetNow();
    expect(before).toBeLessThan(0);

    // No new layout event yet: the offset must already move with the font so
    // the same line stays at the reading position (no flicker back).
    await fireEvent.press(screen.getByTestId('font-increase-button'));
    expect(scriptFontSize()).toBe(38);
    expect(offsetNow()).toBeLessThan(before);
  });

  it('stops taps on a dimmed size button from reaching the hold-to-pause layer', async () => {
    await seedSettings({ script: SCRIPT, fontSize: 60 });
    await renderMainScreen();
    await waitFor(() => expect(screen.getByTestId('record-button')).toBeEnabled());
    await pressRecordAndWaitForCountdownEnd();

    expect(screen.getByTestId('font-increase-button')).toBeDisabled();
    const guard = screen.getByTestId('font-increase-button-guard');
    expect((guard.props.onStartShouldSetResponder as () => boolean)()).toBe(true);
    expect(screen.queryByTestId('paused-badge')).toBeNull();
  });

  it('changes the speed during a take, scrolls at the new pace, and saves it', async () => {
    await renderMeasuredScript();
    await pressRecordAndWaitForCountdownEnd();
    await advance(1000);
    const atOldSpeed = offsetNow();
    (AsyncStorage.setItem as jest.Mock).mockClear();

    for (let step = 0; step < 4; step += 1) {
      await fireEvent.press(screen.getByTestId('wpm-decrease'));
    }
    expect(screen.getByTestId('wpm-value')).toHaveTextContent(/^100/);

    // 1 s at 100 WPM covers 100/120 of what 1 s at 120 WPM covered.
    const before = offsetNow();
    await advance(1000);
    const travelled = before - offsetNow();
    expect(travelled).toBeCloseTo((-atOldSpeed * 100) / 120, -1);

    await advance(300);
    expect(lastSaved().wpm).toBe(100);
    expect(recorder.stopRecording).not.toHaveBeenCalled();
  });

  it('restores the saved speed and font size on the next launch', async () => {
    await renderMeasuredScript();
    await pressRecordAndWaitForCountdownEnd();
    await fireEvent.press(screen.getByTestId('font-increase-button'));
    await fireEvent.press(screen.getByTestId('wpm-increase'));
    await advance(300);
    screen.unmount();
    const stored = JSON.parse((await AsyncStorage.getItem(SETTINGS_STORAGE_KEY)) ?? '{}') as Record<
      string,
      unknown
    >;
    expect(stored).toEqual(expect.objectContaining({ wpm: 125, fontSize: 38, script: SCRIPT }));

    await renderMainScreen();
    await waitFor(() => expect(screen.getByTestId('wpm-value')).toHaveTextContent(/^125/));
    await waitFor(() => expect(screen.getByTestId('script-text')).toBeOnTheScreen());
    expect(scriptFontSize()).toBe(38);
  });
});

// ---------------------------------------------------------------------------
// Settings: reversed hold gesture and pausing the video with the script
// ---------------------------------------------------------------------------

describe('settings sheet', () => {
  const SCRIPT = 'One two three four five six seven eight nine ten eleven twelve';

  async function renderMeasured(extra: Record<string, unknown> = {}): Promise<void> {
    await seedSettings({ script: SCRIPT, wpm: 120, fontSize: 36, ...extra });
    await renderMainScreen();
    await waitFor(() => expect(screen.getByTestId('script-text')).toBeOnTheScreen());
    await fireEvent(screen.getByTestId('script-viewport'), 'layout', {
      nativeEvent: { layout: { x: 0, y: 0, width: 362, height: 300 } },
    });
    await fireEvent(screen.getByTestId('script-text'), 'layout', {
      nativeEvent: { layout: { x: 0, y: 0, width: 320, height: 1400 } },
    });
    await waitFor(() => expect(screen.getByTestId('record-button')).toBeEnabled());
  }

  function offsetNow(): number {
    const style = StyleSheet.flatten(
      screen.getByTestId('script-content').props.style as StyleProp<ViewStyle>,
    ) as { transform?: { translateY?: number }[] };
    return style.transform?.[0]?.translateY ?? 0;
  }

  function stored(): Record<string, unknown> {
    return JSON.parse((AsyncStorage.setItem as jest.Mock).mock.calls.at(-1)[1] as string) as Record<
      string,
      unknown
    >;
  }

  it('opens from the gear, shows the defaults, and saves changes straight away', async () => {
    await renderMeasured();
    await fireEvent.press(screen.getByTestId('settings-button'));
    expect(screen.getByTestId('settings-sheet')).toBeOnTheScreen();

    // Defaults: hold to pause, video pauses with the script.
    expect(screen.getByTestId('hold-mode-holdToPause').props.accessibilityState).toEqual(
      expect.objectContaining({ selected: true }),
    );
    expect(screen.getByTestId('pause-video-switch').props.value).toBe(true);

    (AsyncStorage.setItem as jest.Mock).mockClear();
    await fireEvent.press(screen.getByTestId('hold-mode-holdToScroll'));
    await act(async () => {});
    expect(stored().holdMode).toBe('holdToScroll');
    expect(screen.getByTestId('hold-mode-holdToScroll').props.accessibilityState).toEqual(
      expect.objectContaining({ selected: true }),
    );

    await fireEvent(screen.getByTestId('pause-video-switch'), 'valueChange', false);
    await act(async () => {});
    expect(stored().pauseVideoWithScript).toBe(false);
    expect(screen.getByTestId('pause-video-switch').props.value).toBe(false);
  });

  it('shows the saved choices when the app starts again', async () => {
    await renderMeasured({ holdMode: 'holdToScroll', pauseVideoWithScript: false });
    await fireEvent.press(screen.getByTestId('settings-button'));
    expect(screen.getByTestId('hold-mode-holdToScroll').props.accessibilityState).toEqual(
      expect.objectContaining({ selected: true }),
    );
    expect(screen.getByTestId('pause-video-switch').props.value).toBe(false);
  });

  it('locks the settings button during a take', async () => {
    await renderMeasured();
    await pressRecordAndWaitForCountdownEnd();
    expect(screen.getByTestId('settings-button')).toBeDisabled();
  });

  it('by default pauses and resumes the video together with the script', async () => {
    await renderMeasured();
    await pressRecordAndWaitForCountdownEnd();
    await advance(1000);
    expect(recorder.pauseRecording).not.toHaveBeenCalled();

    // Hold: script and video pause.
    await fireEvent(screen.getByTestId('hold-layer'), 'responderGrant');
    await act(async () => {});
    expect(recorder.pauseRecording).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('control-hint')).toHaveTextContent(/video paused/);

    // Release: both resume.
    await fireEvent(screen.getByTestId('hold-layer'), 'responderRelease');
    await act(async () => {});
    expect(recorder.resumeRecording).toHaveBeenCalledTimes(1);

    // The ❚❚ button pauses the video as well.
    await fireEvent.press(screen.getByTestId('script-pause-button'));
    await act(async () => {});
    expect(recorder.pauseRecording).toHaveBeenCalledTimes(2);
    await fireEvent.press(screen.getByTestId('script-pause-button'));
    await act(async () => {});
    expect(recorder.resumeRecording).toHaveBeenCalledTimes(2);
    expect(recorder.stopRecording).not.toHaveBeenCalled();
  });

  it('freezes the REC timer while the video is paused', async () => {
    await renderMeasured();
    await pressRecordAndWaitForCountdownEnd();
    await advance(2000);
    expect(screen.getByTestId('status-chip')).toHaveTextContent('REC 0:02');

    await fireEvent.press(screen.getByTestId('script-pause-button'));
    await act(async () => {});
    await advance(5000);
    expect(screen.getByTestId('status-chip')).toHaveTextContent('Paused 0:02');

    await fireEvent.press(screen.getByTestId('script-pause-button'));
    await act(async () => {});
    await advance(1000);
    expect(screen.getByTestId('status-chip')).toHaveTextContent('REC 0:03');
  });

  it('only stops the script when "pause the video too" is off', async () => {
    await renderMeasured({ pauseVideoWithScript: false });
    await pressRecordAndWaitForCountdownEnd();

    await fireEvent(screen.getByTestId('hold-layer'), 'responderGrant');
    await act(async () => {});
    expect(screen.getByTestId('paused-badge')).toBeOnTheScreen();
    await fireEvent(screen.getByTestId('hold-layer'), 'responderRelease');
    await fireEvent.press(screen.getByTestId('script-pause-button'));
    await act(async () => {});

    expect(recorder.pauseRecording).not.toHaveBeenCalled();
    expect(recorder.resumeRecording).not.toHaveBeenCalled();
  });

  it('in hold-to-scroll mode only scrolls while the screen is held', async () => {
    await renderMeasured({ holdMode: 'holdToScroll', pauseVideoWithScript: false });
    await pressRecordAndWaitForCountdownEnd();

    // Not holding: the script stays put.
    await advance(1000);
    expect(offsetNow()).toBeCloseTo(0, 5);
    expect(screen.getByTestId('paused-badge')).toBeOnTheScreen();

    // Holding: it scrolls.
    await fireEvent(screen.getByTestId('hold-layer'), 'responderGrant');
    await advance(1000);
    const moved = offsetNow();
    expect(moved).toBeLessThan(0);
    expect(screen.queryByTestId('paused-badge')).toBeNull();

    // Releasing stops it again.
    await fireEvent(screen.getByTestId('hold-layer'), 'responderRelease');
    await advance(1000);
    expect(offsetNow()).toBeCloseTo(moved, 3);
  });

  it('in hold-to-scroll mode pauses the video while not held, after a first second of video', async () => {
    await renderMeasured({ holdMode: 'holdToScroll' });
    await pressRecordAndWaitForCountdownEnd();
    await act(async () => {});
    // Not right away: a recording paused before any frame can fail to save.
    expect(recorder.pauseRecording).not.toHaveBeenCalled();
    await advance(1000);
    expect(recorder.pauseRecording).toHaveBeenCalledTimes(1);

    await fireEvent(screen.getByTestId('hold-layer'), 'responderGrant');
    await act(async () => {});
    expect(recorder.resumeRecording).toHaveBeenCalledTimes(1);
  });
});

describe('video pause safeguards', () => {
  const SCRIPT = 'One two three four five six seven eight nine ten eleven twelve';

  it('gives up after repeated pause failures instead of retrying forever', async () => {
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    await seedSettings({ script: SCRIPT });
    await renderMainScreen();
    await waitFor(() => expect(screen.getByTestId('record-button')).toBeEnabled());
    recorder.pauseRecording.mockRejectedValue(new Error('only available on iOS 18'));
    await pressRecordAndWaitForCountdownEnd();
    await advance(1000);

    await fireEvent.press(screen.getByTestId('script-pause-button'));
    for (let i = 0; i < 40; i += 1) await advance(400);
    const calls = recorder.pauseRecording.mock.calls.length;
    expect(calls).toBeGreaterThan(1);
    expect(calls).toBeLessThanOrEqual(9);
    await advance(10000);
    expect(recorder.pauseRecording.mock.calls.length).toBe(calls);
    // The script itself still pauses.
    expect(screen.getByTestId('paused-badge')).toBeOnTheScreen();
  });

  it('keeps recording after the end of the script in hold-to-scroll mode', async () => {
    await seedSettings({ script: SCRIPT, wpm: 240, holdMode: 'holdToScroll' });
    await renderMainScreen();
    await waitFor(() => expect(screen.getByTestId('script-text')).toBeOnTheScreen());
    await fireEvent(screen.getByTestId('script-viewport'), 'layout', {
      nativeEvent: { layout: { x: 0, y: 0, width: 362, height: 300 } },
    });
    await fireEvent(screen.getByTestId('script-text'), 'layout', {
      nativeEvent: { layout: { x: 0, y: 0, width: 320, height: 400 } },
    });
    await waitFor(() => expect(screen.getByTestId('record-button')).toBeEnabled());
    await pressRecordAndWaitForCountdownEnd();

    // Hold through the whole (short) script, then let go at the end.
    await fireEvent(screen.getByTestId('hold-layer'), 'responderGrant');
    for (let i = 0; i < 6; i += 1) await advance(1000);
    await fireEvent(screen.getByTestId('hold-layer'), 'responderRelease');
    await advance(2000);

    expect(screen.queryByTestId('paused-badge')).toBeNull();
    expect(screen.getByTestId('finished-badge')).toBeOnTheScreen();
    expect(recorder.resumeRecording.mock.calls.length).toBe(
      recorder.pauseRecording.mock.calls.length,
    );
  });
});

describe('isVideoPauseSupported', () => {
  it('supports Android, iOS 18+, and unknown versions, but not older iOS', () => {
    const { isVideoPauseSupported } = require('../hooks/useVideoRecording') as {
      isVideoPauseSupported: (os: string, version: unknown) => boolean;
    };
    expect(isVideoPauseSupported('android', 30)).toBe(true);
    expect(isVideoPauseSupported('ios', '18.1')).toBe(true);
    expect(isVideoPauseSupported('ios', '17.5')).toBe(false);
    expect(isVideoPauseSupported('ios', undefined)).toBe(true);
  });
});

describe('video pause timing', () => {
  it('still pauses the video when the recorder is created instantly', async () => {
    jest.spyOn(console, 'log').mockImplementation(() => {});
    // A recorder that is ready before React commits the "starting" state is
    // the race that used to leave the pause waiting forever.
    mockCreateRecorder.mockImplementation(() => recorder);
    await seedSettings({ script: 'One two three four five six seven eight nine ten' });
    await renderMainScreen();
    await waitFor(() => expect(screen.getByTestId('record-button')).toBeEnabled());
    await pressRecordAndWaitForCountdownEnd();
    await advance(1500);

    await fireEvent.press(screen.getByTestId('script-pause-button'));
    await advance(100);
    expect(recorder.pauseRecording).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('control-hint')).toHaveTextContent(/video paused/);
  });

  it('pauses the video after a grace period when the native start never confirms', async () => {
    jest.spyOn(console, 'log').mockImplementation(() => {});
    // Some devices never settle the start promise.
    recorder.startRecording.mockImplementation(() => new Promise(() => {}));
    await seedSettings({ script: 'One two three four five six seven eight nine ten' });
    await renderMainScreen();
    await waitFor(() => expect(screen.getByTestId('record-button')).toBeEnabled());
    await pressRecordAndWaitForCountdownEnd();

    await fireEvent.press(screen.getByTestId('script-pause-button'));
    await advance(500);
    expect(recorder.pauseRecording).not.toHaveBeenCalled();
    await advance(2000);
    expect(recorder.pauseRecording).toHaveBeenCalledTimes(1);
  });
});

// ---------------------------------------------------------------------------
// Flipping the camera during a take
// ---------------------------------------------------------------------------

describe('flipping the camera while recording', () => {
  it('switches cameras mid-take without ending or recreating the recording', async () => {
    await seedSettings({ script: 'Hello there' });
    await renderMainScreen();
    await waitFor(() => expect(screen.getByTestId('record-button')).toBeEnabled());
    await pressRecordAndWaitForCountdownEnd();
    expect(screen.getByTestId('status-chip')).toHaveTextContent(/^REC/);

    const outputsBefore = mockCreateVideoOutput.mock.calls.length;
    expect(screen.getByTestId('flip-camera-button')).toBeEnabled();
    await fireEvent.press(screen.getByTestId('flip-camera-button'));
    expect((mockCameraProps!.device as DeviceLike).id).toBe('back-camera');

    await fireEvent.press(screen.getByTestId('flip-camera-button'));
    expect((mockCameraProps!.device as DeviceLike).id).toBe('front-camera');

    expect(mockCreateVideoOutput.mock.calls.length).toBe(outputsBefore);
    expect(recorder.startRecording).toHaveBeenCalledTimes(1);
    expect(recorder.stopRecording).not.toHaveBeenCalled();
    expect(screen.getByTestId('status-chip')).toHaveTextContent(/^REC/);
  });

  it('keeps flip locked during the countdown and while saving', async () => {
    await seedSettings({ script: 'Hello there' });
    await renderMainScreen();
    await waitFor(() => expect(screen.getByTestId('record-button')).toBeEnabled());
    await fireEvent.press(screen.getByTestId('record-button'));
    expect(screen.getByTestId('flip-camera-button')).toBeDisabled();
    await advance(1000);
    await advance(1000);
    await advance(1000);
    expect(screen.getByTestId('flip-camera-button')).toBeEnabled();
    await fireEvent.press(screen.getByTestId('record-button'));
    expect(screen.getByTestId('flip-camera-button')).toBeDisabled();
  });

  it('does not offer a flip when the other camera cannot record at the take quality', async () => {
    // Back camera at 1080p 60 fps; the front camera only does 30 fps.
    await seedSettings({ script: 'Hello there', qualityId: '1080p60' });
    await renderMainScreen();
    await fireEvent.press(screen.getByTestId('flip-camera-button'));
    expect((mockCameraProps!.device as DeviceLike).id).toBe('back-camera');
    expect(mockCameraProps!.constraints).toEqual([{ fps: 60 }, { binned: true }]);
    await waitFor(() => expect(screen.getByTestId('record-button')).toBeEnabled());

    await pressRecordAndWaitForCountdownEnd();
    expect(screen.getByTestId('flip-camera-button')).toBeDisabled();
    await fireEvent.press(screen.getByTestId('flip-camera-button'));
    expect((mockCameraProps!.device as DeviceLike).id).toBe('back-camera');
  });
});

// ---------------------------------------------------------------------------
// Overlay colours and opacity
// ---------------------------------------------------------------------------

describe('overlay appearance', () => {
  function overlayStyle(): { backgroundColor?: string } {
    return StyleSheet.flatten(
      screen.getByTestId('script-overlay').props.style as StyleProp<ViewStyle>,
    ) as { backgroundColor?: string };
  }

  function textColor(): unknown {
    return (
      StyleSheet.flatten(screen.getByTestId('script-text').props.style as StyleProp<ViewStyle>) as {
        color?: string;
      }
    ).color;
  }

  it('changes the background colour, opacity and text colour and saves them', async () => {
    await seedSettings({ script: 'Read this aloud' });
    await renderMainScreen();
    await waitFor(() => expect(screen.getByTestId('script-text')).toBeOnTheScreen());
    expect(overlayStyle().backgroundColor).toBe('rgba(8, 9, 14, 0.68)');
    expect(textColor()).toBe('#FFFFFF');

    await fireEvent.press(screen.getByTestId('settings-button'));
    expect(screen.getByTestId('overlay-opacity-value')).toHaveTextContent('68%');
    (AsyncStorage.setItem as jest.Mock).mockClear();

    await fireEvent.press(screen.getByTestId('overlay-color-Navy'));
    await act(async () => {});
    expect(overlayStyle().backgroundColor).toBe('rgba(11, 31, 58, 0.68)');
    expect(lastStored().overlayColor).toBe('#0B1F3A');
    expect(screen.getByTestId('overlay-color-Navy').props.accessibilityState).toEqual(
      expect.objectContaining({ selected: true }),
    );

    await fireEvent.press(screen.getByTestId('overlay-opacity-decrease'));
    await act(async () => {});
    expect(screen.getByTestId('overlay-opacity-value')).toHaveTextContent('58%');
    expect(overlayStyle().backgroundColor).toBe('rgba(11, 31, 58, 0.58)');
    expect(lastStored().overlayOpacity).toBe(0.58);

    for (let i = 0; i < 6; i += 1) {
      await fireEvent.press(screen.getByTestId('overlay-opacity-increase'));
    }
    expect(screen.getByTestId('overlay-opacity-value')).toHaveTextContent('100%');
    expect(screen.getByTestId('overlay-opacity-increase')).toBeDisabled();

    await fireEvent.press(screen.getByTestId('text-color-Yellow'));
    await act(async () => {});
    expect(textColor()).toBe('#FFE066');
    expect(lastStored().textColor).toBe('#FFE066');
  });

  it('restores the saved look on the next launch', async () => {
    await seedSettings({
      script: 'Read this aloud',
      overlayColor: '#FFFFFF',
      overlayOpacity: 0.3,
      textColor: '#111111',
    });
    await renderMainScreen();
    await waitFor(() => expect(screen.getByTestId('script-text')).toBeOnTheScreen());
    expect(overlayStyle().backgroundColor).toBe('rgba(255, 255, 255, 0.3)');
    expect(textColor()).toBe('#111111');
  });
});

// ---------------------------------------------------------------------------
// Scrolling the script by hand
// ---------------------------------------------------------------------------

describe('scrolling the script with a finger', () => {
  const SCRIPT = 'One two three four five six seven eight nine ten eleven twelve';

  async function renderMeasured(extra: Record<string, unknown> = {}): Promise<void> {
    await seedSettings({ script: SCRIPT, wpm: 120, fontSize: 36, ...extra });
    await renderMainScreen();
    await waitFor(() => expect(screen.getByTestId('script-text')).toBeOnTheScreen());
    await fireEvent(screen.getByTestId('script-viewport'), 'layout', {
      nativeEvent: { layout: { x: 0, y: 0, width: 362, height: 300 } },
    });
    await fireEvent(screen.getByTestId('script-text'), 'layout', {
      nativeEvent: { layout: { x: 0, y: 0, width: 320, height: 1400 } },
    });
    await waitFor(() => expect(screen.getByTestId('record-button')).toBeEnabled());
  }

  function offsetNow(): number {
    const style = StyleSheet.flatten(
      screen.getByTestId('script-content').props.style as StyleProp<ViewStyle>,
    ) as { transform?: { translateY?: number }[] };
    return style.transform?.[0]?.translateY ?? 0;
  }

  async function drag(from: number, to: number, release = true): Promise<void> {
    const viewport = screen.getByTestId('script-viewport');
    await fireEvent(viewport, 'responderGrant', { nativeEvent: { pageY: from } });
    // First move crosses the threshold; later moves scroll.
    await fireEvent(viewport, 'responderMove', { nativeEvent: { pageY: from - 10 } });
    await fireEvent(viewport, 'responderMove', { nativeEvent: { pageY: to } });
    if (release) await fireEvent(viewport, 'responderRelease', { nativeEvent: { pageY: to } });
  }

  it('scrolls by hand while idle, within the script, and records from the top', async () => {
    await renderMeasured();
    expect(offsetNow()).toBe(-0);

    // Finger moves up 200px past the threshold → text moves up 200px.
    await drag(500, 290);
    expect(offsetNow()).toBeCloseTo(-200, 0);

    // Dragging far down stops at the top; far up stops at the end.
    await drag(300, 2000);
    expect(offsetNow()).toBeCloseTo(0, 5);
    await drag(3000, 0);
    const end = offsetNow();
    expect(end).toBeLessThan(-900);
    await drag(3000, 0);
    expect(offsetNow()).toBe(end);

    await pressRecordAndWaitForCountdownEnd();
    expect(offsetNow()).toBeCloseTo(0, 5);
  });

  it('a press on the script still counts as holding the screen', async () => {
    await renderMeasured();
    await pressRecordAndWaitForCountdownEnd();
    await advance(1000);
    const viewport = screen.getByTestId('script-viewport');
    await fireEvent(viewport, 'responderGrant', { nativeEvent: { pageY: 300 } });
    // Not a hold yet: the touch might still become a scroll.
    expect(screen.queryByTestId('paused-badge')).toBeNull();
    await advance(SCRIPT_HOLD_DELAY_MS);
    expect(screen.getByTestId('paused-badge')).toBeOnTheScreen();
    const held = offsetNow();
    await advance(1000);
    expect(offsetNow()).toBe(held);
    await fireEvent(viewport, 'responderRelease', { nativeEvent: { pageY: 300 } });
    expect(screen.queryByTestId('paused-badge')).toBeNull();
    await advance(1000);
    expect(offsetNow()).toBeLessThan(held);
  });

  it('drags while recording, pauses the auto scroll under the finger, then continues', async () => {
    // Hold-to-scroll: holding normally scrolls, but a drag takes over.
    await renderMeasured({ holdMode: 'holdToScroll' });
    await pressRecordAndWaitForCountdownEnd();

    await drag(600, 300, false);
    const dragged = offsetNow();
    expect(dragged).toBeLessThan(-250);
    await advance(1000);
    expect(offsetNow()).toBe(dragged);

    // Dragging back down rewinds.
    await fireEvent(screen.getByTestId('script-viewport'), 'responderMove', {
      nativeEvent: { pageY: 450 },
    });
    expect(offsetNow()).toBeCloseTo(dragged + 150, 0);
    await fireEvent(screen.getByTestId('script-viewport'), 'responderRelease', {
      nativeEvent: { pageY: 450 },
    });
    expect(recorder.stopRecording).not.toHaveBeenCalled();
  });

  it('scrolls by hand while the script is stopped with the pause button, and stays stopped', async () => {
    await renderMeasured();
    await pressRecordAndWaitForCountdownEnd();
    await advance(1000);
    await fireEvent.press(screen.getByTestId('script-pause-button'));
    const stopped = offsetNow();

    await drag(500, 400);
    expect(offsetNow()).toBeCloseTo(stopped - 90, 0);
    const moved = offsetNow();
    await advance(1000);
    expect(offsetNow()).toBe(moved);
    expect(screen.getByTestId('paused-badge')).toBeOnTheScreen();

    await fireEvent.press(screen.getByTestId('script-pause-button'));
    await advance(1000);
    expect(offsetNow()).toBeLessThan(moved);
  });

  it('resumes the automatic scroll after dragging back from the end', async () => {
    await renderMeasured({ wpm: 240 });
    await pressRecordAndWaitForCountdownEnd();
    await drag(3000, 0);
    await waitFor(() => expect(screen.getByTestId('finished-badge')).toBeOnTheScreen());
    const end = offsetNow();

    await drag(100, 500);
    expect(screen.queryByTestId('finished-badge')).toBeNull();
    const rewound = offsetNow();
    expect(rewound).toBeGreaterThan(end);
    await advance(1000);
    expect(offsetNow()).toBeLessThan(rewound);
  });
});

// ---------------------------------------------------------------------------
// Review follow-ups
// ---------------------------------------------------------------------------

describe('leaving the app and hand-scroll edge cases', () => {
  const SCRIPT = 'One two three four five six seven eight nine ten eleven twelve';

  async function renderMeasured(): Promise<void> {
    await seedSettings({ script: SCRIPT, wpm: 120, fontSize: 36 });
    await renderMainScreen();
    await waitFor(() => expect(screen.getByTestId('script-text')).toBeOnTheScreen());
    await fireEvent(screen.getByTestId('script-viewport'), 'layout', {
      nativeEvent: { layout: { x: 0, y: 0, width: 362, height: 300 } },
    });
    await fireEvent(screen.getByTestId('script-text'), 'layout', {
      nativeEvent: { layout: { x: 0, y: 0, width: 320, height: 1400 } },
    });
    await waitFor(() => expect(screen.getByTestId('record-button')).toBeEnabled());
  }

  function offsetNow(): number {
    const style = StyleSheet.flatten(
      screen.getByTestId('script-content').props.style as StyleProp<ViewStyle>,
    ) as { transform?: { translateY?: number }[] };
    return style.transform?.[0]?.translateY ?? 0;
  }

  function sendAppState(next: 'active' | 'background'): void {
    const listeners = (AppState.addEventListener as unknown as jest.Mock | undefined)?.mock;
    if (listeners) {
      for (const call of listeners.calls) {
        if (call[0] === 'change') (call[1] as (state: string) => void)(next);
      }
    }
  }

  // Record AppState listeners so a test can send app-state changes. The
  // listener keeps returning a removable subscription afterwards, because
  // restoring jest-expo's own AppState mock leaves it returning undefined.
  beforeEach(() => {
    jest
      .spyOn(AppState, 'addEventListener')
      .mockImplementation(() => ({ remove: jest.fn() }) as never);
  });

  it('ends and saves the take when the app goes to the background', async () => {
    await renderMeasured();
    await pressRecordAndWaitForCountdownEnd();
    expect(recorder.startRecording).toHaveBeenCalledTimes(1);

    await act(async () => sendAppState('background'));
    expect(recorder.stopRecording).toHaveBeenCalledTimes(1);
  });

  it('cancels a countdown when the app goes to the background', async () => {
    await renderMeasured();
    await fireEvent.press(screen.getByTestId('record-button'));
    expect(screen.getByTestId('countdown-overlay')).toBeOnTheScreen();
    await act(async () => sendAppState('background'));
    expect(screen.queryByTestId('countdown-overlay')).toBeNull();
    await advance(4000);
    expect(mockCreateRecorder).not.toHaveBeenCalled();
  });

  it('shows the first line during the countdown after scrolling by hand', async () => {
    await renderMeasured();
    const viewport = screen.getByTestId('script-viewport');
    await fireEvent(viewport, 'responderGrant', { nativeEvent: { pageY: 500 } });
    await fireEvent(viewport, 'responderMove', { nativeEvent: { pageY: 490 } });
    await fireEvent(viewport, 'responderMove', { nativeEvent: { pageY: 290 } });
    await fireEvent(viewport, 'responderRelease', { nativeEvent: { pageY: 290 } });
    expect(offsetNow()).toBeLessThan(-150);

    await fireEvent.press(screen.getByTestId('record-button'));
    expect(offsetNow()).toBeCloseTo(0, 5);
  });

  it('shows the end-of-script toast when the script is dragged to the end', async () => {
    await renderMeasured();
    await pressRecordAndWaitForCountdownEnd();
    const viewport = screen.getByTestId('script-viewport');
    await fireEvent(viewport, 'responderGrant', { nativeEvent: { pageY: 3000 } });
    await fireEvent(viewport, 'responderMove', { nativeEvent: { pageY: 2990 } });
    await fireEvent(viewport, 'responderMove', { nativeEvent: { pageY: 0 } });
    await fireEvent(viewport, 'responderRelease', { nativeEvent: { pageY: 0 } });
    expect(screen.getByTestId('toast')).toHaveTextContent(/^End of script/);
    expect(screen.getByTestId('finished-badge')).toBeOnTheScreen();
  });
});

// ---------------------------------------------------------------------------
// Face centre guide
// ---------------------------------------------------------------------------

describe('battery saving', () => {
  it('puts the camera to sleep after a while with nothing happening, and wakes it on a tap', async () => {
    await seedSettings({ script: 'Hello there' });
    await renderMainScreen();
    expect(mockCameraProps!.isActive).toBe(true);

    // A touch restarts the idle countdown.
    await advance(CAMERA_IDLE_SLEEP_MS - 1000);
    await fireEvent(screen.getByTestId('camera-sleep-touch-root'), 'touchStart');
    await advance(2000);
    expect(screen.queryByTestId('camera-sleep-overlay')).toBeNull();
    expect(mockCameraProps!.isActive).toBe(true);

    await advance(CAMERA_IDLE_SLEEP_MS);
    expect(screen.getByTestId('camera-sleep-overlay')).toBeOnTheScreen();
    expect(mockCameraProps!.isActive).toBe(false);

    await fireEvent.press(screen.getByTestId('camera-sleep-overlay'));
    expect(screen.queryByTestId('camera-sleep-overlay')).toBeNull();
    expect(mockCameraProps!.isActive).toBe(true);
  });

  it('never sleeps during a take, and a remote press wakes it and starts the take', async () => {
    await seedSettings({ script: 'Hello there' });
    await renderMainScreen();
    await waitFor(() => expect(screen.getByTestId('record-button')).toBeEnabled());
    await pressRecordAndWaitForCountdownEnd();
    await advance(CAMERA_IDLE_SLEEP_MS * 2);
    expect(screen.queryByTestId('camera-sleep-overlay')).toBeNull();
    await fireEvent.press(screen.getByTestId('record-button'));
    await act(async () => {
      recorder.finish('/cache/take.mp4');
    });
    await waitFor(() => expect(screen.getByTestId('record-button')).toBeEnabled());

    await advance(CAMERA_IDLE_SLEEP_MS + 1000);
    expect(screen.getByTestId('camera-sleep-overlay')).toBeOnTheScreen();
    const startsBefore = recorder.startRecording.mock.calls.length;
    await act(async () => {
      mockRemoteListener?.({ action: 'down', keyCode: 24, repeatCount: 0 });
      mockRemoteListener?.({ action: 'up', keyCode: 24, repeatCount: 0 });
    });
    await advance(400);
    expect(screen.queryByTestId('camera-sleep-overlay')).toBeNull();
    expect(screen.getByTestId('countdown-overlay')).toBeOnTheScreen();
    expect(mockCameraProps!.isActive).toBe(true);
    await advance(1000);
    await advance(1000);
    await advance(1000);
    expect(recorder.startRecording.mock.calls.length).toBe(startsBefore + 1);
  });

  it('does not count time spent outside the app, so you come back to a live camera', async () => {
    const spy = jest
      .spyOn(AppState, 'addEventListener')
      .mockImplementation(() => ({ remove: jest.fn() }) as never);
    const send = (next: 'active' | 'background') => {
      for (const call of spy.mock.calls) {
        if (call[0] === 'change') (call[1] as (state: string) => void)(next);
      }
    };
    await seedSettings({ script: 'Hello there' });
    await renderMainScreen();
    await advance(CAMERA_IDLE_SLEEP_MS - 1000);
    await act(async () => send('background'));
    await advance(CAMERA_IDLE_SLEEP_MS * 2);
    await act(async () => send('active'));
    await advance(1000);
    expect(screen.queryByTestId('camera-sleep-overlay')).toBeNull();
    expect(mockCameraProps!.isActive).toBe(true);
    // A fresh countdown starts on return.
    await advance(CAMERA_IDLE_SLEEP_MS);
    expect(screen.getByTestId('camera-sleep-overlay')).toBeOnTheScreen();
    // Not restored: jest-expo's own AppState mock would then return no
    // subscription and break later tests (see the app-state tests below).
    spy.mockClear();
  });

  it('pauses the camera while the script editor covers it', async () => {
    await renderMainScreen();
    expect(mockCameraProps!.isActive).toBe(true);
    await fireEvent.press(screen.getByTestId('script-button'));
    expect(mockCameraProps!.isActive).toBe(false);
  });

  it('shows a steady ring while recording instead of an endless animation', async () => {
    await seedSettings({ script: 'Hello there' });
    await renderMainScreen();
    expect(screen.queryByTestId('record-ring')).toBeNull();
    await waitFor(() => expect(screen.getByTestId('record-button')).toBeEnabled());
    await pressRecordAndWaitForCountdownEnd();
    expect(screen.getByTestId('record-ring')).toBeOnTheScreen();
  });
});

describe('face centre guide', () => {
  it('shows a centred line and face outline by default, during a take too', async () => {
    await seedSettings({ script: 'Hello there' });
    await renderMainScreen();
    const guide = screen.getByTestId('center-guide');
    expect(guide.props.pointerEvents).toBe('none');
    const face = StyleSheet.flatten(
      screen.getByTestId('center-guide-face').props.style as StyleProp<ViewStyle>,
    ) as { left: number; width: number };
    // Horizontally centred on the screen.
    expect(face.left * 2 + face.width).toBeCloseTo(Dimensions.get('window').width, 5);

    await waitFor(() => expect(screen.getByTestId('record-button')).toBeEnabled());
    await pressRecordAndWaitForCountdownEnd();
    expect(screen.getByTestId('center-guide')).toBeOnTheScreen();
  });

  it('turns off from Settings, saves the choice and stays off next launch', async () => {
    await renderMainScreen();
    await fireEvent.press(screen.getByTestId('settings-button'));
    expect(screen.getByTestId('center-guide-switch').props.value).toBe(true);
    (AsyncStorage.setItem as jest.Mock).mockClear();

    await fireEvent(screen.getByTestId('center-guide-switch'), 'valueChange', false);
    await act(async () => {});
    expect(screen.queryByTestId('center-guide')).toBeNull();
    expect(lastStored().showCenterGuide).toBe(false);

    await fireEvent.press(screen.getByTestId('center-guide-row'));
    await act(async () => {});
    expect(screen.getByTestId('center-guide')).toBeOnTheScreen();
    expect(lastStored().showCenterGuide).toBe(true);
  });

  it('draws a level line that follows the tilt and turns green when straight', async () => {
    await renderMainScreen();
    await waitFor(() => expect(mockAccelListener).not.toBeNull());
    // Nothing until the sensor reports.
    expect(screen.queryByTestId('level-line')).toBeNull();

    // Android reading for a phone turned 10° clockwise (smoothing settles).
    const tilt = (degrees: number) => {
      const r = (degrees * Math.PI) / 180;
      return { x: -Math.sin(r), y: Math.cos(r), z: 0 };
    };
    await act(async () => {
      for (let i = 0; i < 60; i += 1) mockAccelListener?.(tilt(10));
    });
    const lineStyle = () =>
      StyleSheet.flatten(screen.getByTestId('level-line').props.style as StyleProp<ViewStyle>) as {
        transform: { rotate: string }[];
        backgroundColor: string;
      };
    // The horizon turns the other way to the phone.
    expect(parseFloat(lineStyle().transform[0].rotate)).toBeCloseTo(-10, 1);
    expect(screen.getByTestId('level-label')).toHaveTextContent('10°');

    await act(async () => {
      for (let i = 0; i < 60; i += 1) mockAccelListener?.(tilt(0.4));
    });
    expect(lineStyle().transform[0].rotate).toBe('0deg');
    expect(lineStyle().backgroundColor).toBe('#22C55E');
    expect(screen.getByTestId('level-label')).toHaveTextContent('Level');

    // Lying flat: no meaningful tilt, so no line.
    await act(async () => {
      mockAccelListener?.({ x: 0, y: 0.05, z: 1 });
    });
    expect(screen.queryByTestId('level-line')).toBeNull();
  });

  it('switches the level line on and off on its own, and saves the choice', async () => {
    await renderMainScreen();
    await waitFor(() => expect(mockAccelListener).not.toBeNull());
    await act(async () => {
      mockAccelListener?.({ x: 0, y: 1, z: 0 });
    });
    expect(screen.getByTestId('level-line')).toBeOnTheScreen();

    await fireEvent.press(screen.getByTestId('settings-button'));
    expect(screen.getByTestId('level-line-switch').props.value).toBe(true);
    (AsyncStorage.setItem as jest.Mock).mockClear();
    await fireEvent(screen.getByTestId('level-line-switch'), 'valueChange', false);
    await act(async () => {});
    expect(screen.queryByTestId('level-line')).toBeNull();
    // The sensor is no longer read.
    expect(mockAccelListener).toBeNull();
    expect(screen.getByTestId('center-guide')).toBeOnTheScreen();
    expect(lastStored().showLevelLine).toBe(false);

    // The level line works without the face guide too.
    await fireEvent(screen.getByTestId('center-guide-switch'), 'valueChange', false);
    await fireEvent(screen.getByTestId('level-line-switch'), 'valueChange', true);
    await act(async () => {});
    await waitFor(() => expect(mockAccelListener).not.toBeNull());
    await act(async () => {
      mockAccelListener?.({ x: 0, y: 1, z: 0 });
    });
    expect(screen.queryByTestId('center-guide')).toBeNull();
    expect(screen.getByTestId('level-line')).toBeOnTheScreen();
    expect(lastStored().showLevelLine).toBe(true);
  });

  it('stays hidden when it was turned off before', async () => {
    await seedSettings({ showCenterGuide: false });
    await renderMainScreen();
    expect(screen.queryByTestId('center-guide')).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Scrolling never pauses the take; latest recording shortcut
// ---------------------------------------------------------------------------

describe('scrolling while recording does not pause', () => {
  const SCRIPT = 'One two three four five six seven eight nine ten eleven twelve';

  async function renderMeasured(): Promise<void> {
    await seedSettings({ script: SCRIPT, wpm: 120, fontSize: 36 });
    await renderMainScreen();
    await waitFor(() => expect(screen.getByTestId('script-text')).toBeOnTheScreen());
    await fireEvent(screen.getByTestId('script-viewport'), 'layout', {
      nativeEvent: { layout: { x: 0, y: 0, width: 362, height: 300 } },
    });
    await fireEvent(screen.getByTestId('script-text'), 'layout', {
      nativeEvent: { layout: { x: 0, y: 0, width: 320, height: 1400 } },
    });
    await waitFor(() => expect(screen.getByTestId('record-button')).toBeEnabled());
  }

  it('drags the script without pausing the script state or the video', async () => {
    await renderMeasured();
    await pressRecordAndWaitForCountdownEnd();
    await advance(1500);
    const viewport = screen.getByTestId('script-viewport');
    await fireEvent(viewport, 'responderGrant', { nativeEvent: { pageY: 500 } });
    await fireEvent(viewport, 'responderMove', { nativeEvent: { pageY: 490 } });
    await fireEvent(viewport, 'responderMove', { nativeEvent: { pageY: 300 } });
    await advance(1500);
    expect(screen.queryByTestId('paused-badge')).toBeNull();
    expect(screen.getByTestId('status-chip')).toHaveTextContent(/^REC/);
    expect(recorder.pauseRecording).not.toHaveBeenCalled();
    await fireEvent(viewport, 'responderRelease', { nativeEvent: { pageY: 300 } });
    await advance(1500);
    expect(recorder.pauseRecording).not.toHaveBeenCalled();
  });

  it('ends a still hold as soon as the finger starts scrolling', async () => {
    await renderMeasured();
    await pressRecordAndWaitForCountdownEnd();
    await advance(1500);
    const viewport = screen.getByTestId('script-viewport');
    await fireEvent(viewport, 'responderGrant', { nativeEvent: { pageY: 500 } });
    await advance(SCRIPT_HOLD_DELAY_MS);
    expect(screen.getByTestId('paused-badge')).toBeOnTheScreen();
    await fireEvent(viewport, 'responderMove', { nativeEvent: { pageY: 480 } });
    expect(screen.queryByTestId('paused-badge')).toBeNull();
    await fireEvent(viewport, 'responderRelease', { nativeEvent: { pageY: 480 } });
  });
});

describe('latest recording shortcut', () => {
  const ASSET = 'content://media/external/video/media/42';

  it('shows the saved take, opens it, and remembers it for next launch', async () => {
    const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(true as never);
    await seedSettings({ script: 'Hello there' });
    await renderMainScreen();
    await waitFor(() => expect(screen.getByTestId('record-button')).toBeEnabled());
    expect(screen.getByTestId('last-recording-empty')).toBeOnTheScreen();

    await pressRecordAndWaitForCountdownEnd();
    mockSaveToGallery.mockResolvedValueOnce({
      fileName: 'take-1.mp4',
      addedToAlbum: true,
      assetId: ASSET,
    });
    await fireEvent.press(screen.getByTestId('record-button'));
    await act(async () => {
      recorder.finish('/cache/take-1.mp4');
    });

    expect(screen.getByTestId('last-recording-thumbnail').props.source).toEqual({ uri: ASSET });
    expect(screen.getByTestId('last-recording-button')).toBeEnabled();
    expect(lastStored().lastRecordingId).toBe(ASSET);

    openURL.mockClear();
    await fireEvent.press(screen.getByTestId('last-recording-button'));
    await act(async () => {});
    // jest runs as iOS, which opens the Photos app (Android opens the video itself).
    expect(openURL).toHaveBeenCalledWith('photos-redirect://');
    openURL.mockRestore();
  });

  it('is shown from the saved id, locked in the countdown and swapped for restart while recording', async () => {
    await seedSettings({ script: 'Hello there', lastRecordingId: ASSET });
    await renderMainScreen();
    await waitFor(() => expect(screen.getByTestId('record-button')).toBeEnabled());
    expect(screen.getByTestId('last-recording-thumbnail')).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId('record-button'));
    expect(screen.getByTestId('last-recording-button')).toBeDisabled();
    await advance(1000);
    await advance(1000);
    await advance(1000);
    expect(screen.queryByTestId('last-recording-button')).toBeNull();
    expect(screen.getByTestId('restart-button')).toBeOnTheScreen();
  });

  it('falls back to a play icon if the video can no longer be loaded', async () => {
    await seedSettings({ lastRecordingId: ASSET });
    await renderMainScreen();
    await fireEvent(screen.getByTestId('last-recording-thumbnail'), 'error');
    expect(screen.getByTestId('last-recording-icon')).toBeOnTheScreen();
  });
});

describe('camera exposure', () => {
  it('does not touch exposure before the camera has started', async () => {
    mockSetExposureBias.mockClear();
    await renderMainScreen();
    expect(mockSetExposureBias).not.toHaveBeenCalled();
    expect(mockCameraProps!.enableLowLightBoost).toBeUndefined();
  });

  it('meters exposure on the face guide once the camera starts', async () => {
    await renderMainScreen();
    mockFocusTo.mockClear();
    await fireEvent(screen.getByTestId('camera-stage'), 'layout', {
      nativeEvent: { layout: { x: 0, y: 0, width: 400, height: 800 } },
    });
    await act(async () => {
      (mockCameraProps!.onStarted as () => void)();
    });
    expect(mockFocusTo).toHaveBeenCalledWith(
      { x: 200, y: 800 * 0.47 },
      expect.objectContaining({
        // The front camera here has no focus metering, so only AE + AWB.
        modes: ['AE', 'AWB'],
        adaptiveness: 'continuous',
        responsiveness: 'steady',
        autoResetAfter: null,
      }),
    );
  });

  it('brightens from Settings, limited to the device range, and remembers it', async () => {
    await renderMainScreen();
    mockSetExposureBias.mockClear();
    await act(async () => {
      (mockCameraProps!.onStarted as () => void)();
    });
    // Applied once the camera is running, starting at 0.
    expect(mockSetExposureBias).toHaveBeenLastCalledWith(0);

    await fireEvent.press(screen.getByTestId('settings-button'));
    expect(screen.getByTestId('brightness-value')).toHaveTextContent('0');
    await fireEvent.press(screen.getByTestId('brightness-increase'));
    await act(async () => {});
    expect(screen.getByTestId('brightness-value')).toHaveTextContent('+0.5');
    expect(mockSetExposureBias).toHaveBeenLastCalledWith(0.5);

    for (let i = 0; i < 4; i += 1) {
      await fireEvent.press(screen.getByTestId('brightness-increase'));
    }
    await act(async () => {});
    expect(screen.getByTestId('brightness-value')).toHaveTextContent('+2');
    expect(screen.getByTestId('brightness-increase')).toBeDisabled();
    // The device tops out at +1.5 EV.
    expect(mockSetExposureBias).toHaveBeenLastCalledWith(1.5);
    expect(lastStored().brightness).toBe(2);
  });
});

describe('camera zoom', () => {
  it('frames at 1.3x like the phone camera once the camera starts', async () => {
    mockSetZoom.mockClear();
    await renderMainScreen();
    expect(mockSetZoom).not.toHaveBeenCalled();
    await act(async () => {
      (mockCameraProps!.onStarted as () => void)();
    });
    expect(mockSetZoom).toHaveBeenLastCalledWith(1.3);
  });

  it('changes from Settings, limited to the device range, and remembers it', async () => {
    await renderMainScreen();
    await act(async () => {
      (mockCameraProps!.onStarted as () => void)();
    });
    await fireEvent.press(screen.getByTestId('settings-button'));
    expect(screen.getByTestId('zoom-value')).toHaveTextContent('1.3×');

    await fireEvent.press(screen.getByTestId('zoom-decrease'));
    await act(async () => {});
    expect(screen.getByTestId('zoom-value')).toHaveTextContent('1.2×');
    expect(mockSetZoom).toHaveBeenLastCalledWith(1.2);

    for (let i = 0; i < 9; i += 1) {
      await fireEvent.press(screen.getByTestId('zoom-increase'));
    }
    await act(async () => {});
    expect(screen.getByTestId('zoom-value')).toHaveTextContent('2.0×');
    expect(screen.getByTestId('zoom-increase')).toBeDisabled();
    // This test device tops out at 1.8x.
    expect(mockSetZoom).toHaveBeenLastCalledWith(1.8);
    expect(lastStored().zoom).toBe(2);
  });

  it('turns off the low-noise mode for 4K', async () => {
    await seedSettings({ qualityId: '4k30' });
    mockUseCameraDevice.mockImplementation(() => backDevice);
    await renderMainScreen();
    expect(mockCameraProps!.constraints).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Bluetooth shutter remote
// ---------------------------------------------------------------------------

describe('bluetooth remote', () => {
  const VOLUME_UP = 24;

  async function renderWithScript(extra: Record<string, unknown> = {}): Promise<void> {
    await seedSettings({ script: 'Remote controlled script '.repeat(40), wpm: 120, ...extra });
    await renderMainScreen();
    await waitFor(() => expect(screen.getByTestId('script-text')).toBeOnTheScreen());
    await fireEvent(screen.getByTestId('script-viewport'), 'layout', {
      nativeEvent: { layout: { x: 0, y: 0, width: 362, height: 300 } },
    });
    await fireEvent(screen.getByTestId('script-text'), 'layout', {
      nativeEvent: { layout: { x: 0, y: 0, width: 320, height: 1400 } },
    });
    await waitFor(() => expect(screen.getByTestId('record-button')).toBeEnabled());
  }

  async function remoteClick(settleMs = 400): Promise<void> {
    await act(async () => {
      mockRemoteListener?.({ action: 'down', keyCode: VOLUME_UP, repeatCount: 0 });
      mockRemoteListener?.({ action: 'up', keyCode: VOLUME_UP, repeatCount: 0 });
    });
    await advance(settleMs);
  }

  async function remoteHold(ms = 700): Promise<void> {
    await act(async () => {
      mockRemoteListener?.({ action: 'down', keyCode: VOLUME_UP, repeatCount: 0 });
    });
    await advance(ms);
    await act(async () => {
      mockRemoteListener?.({ action: 'up', keyCode: VOLUME_UP, repeatCount: 0 });
    });
    await advance(300);
  }

  it('press starts a take with the countdown and press again stops and saves it', async () => {
    await renderWithScript();
    expect(mockRemoteListener).not.toBeNull();
    expect(mockSetRemoteKeysEnabled).toHaveBeenLastCalledWith(true);

    await remoteClick();
    expect(screen.getByTestId('countdown-overlay')).toBeOnTheScreen();
    await advance(1000);
    await advance(1000);
    await advance(1000);
    expect(recorder.startRecording).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('record-button').props.accessibilityLabel).toBe('Stop recording');

    await remoteClick();
    expect(recorder.stopRecording).toHaveBeenCalledTimes(1);
  });

  it('press during the countdown cancels it', async () => {
    await renderWithScript();
    await remoteClick();
    expect(screen.getByTestId('countdown-overlay')).toBeOnTheScreen();
    await remoteClick();
    expect(screen.queryByTestId('countdown-overlay')).toBeNull();
    await advance(3000);
    expect(recorder.startRecording).not.toHaveBeenCalled();
  });

  it('holding for 2 seconds during a take throws it away and counts down to a new one', async () => {
    await renderWithScript();
    await remoteClick();
    await advance(1000);
    await advance(1000);
    await advance(1000);
    expect(recorder.startRecording).toHaveBeenCalledTimes(1);

    const next = createFakeRecorder();
    mockCreateRecorder.mockReturnValue(next);
    await remoteHold(2000);
    expect(within(screen.getByTestId('countdown-overlay')).getByText('3')).toBeOnTheScreen();
    expect(screen.getByText('Take discarded — starting again')).toBeOnTheScreen();
    expect(recorder.stopRecording).toHaveBeenCalledTimes(1);

    await act(async () => {
      recorder.finish('/cache/remote-bad-take.mp4');
    });
    expect(mockSaveToGallery).not.toHaveBeenCalled();
    expect(mockDiscardRecording).toHaveBeenCalledWith('/cache/remote-bad-take.mp4');

    await advance(1000);
    await advance(1000);
    await advance(1000);
    expect(next.startRecording).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('record-button').props.accessibilityLabel).toBe('Stop recording');
  });

  it('holding on to 4 seconds deletes the take without recording a new one', async () => {
    await renderWithScript();
    await pressRecordAndWaitForCountdownEnd();
    await act(async () => {
      mockRemoteListener?.({ action: 'down', keyCode: VOLUME_UP, repeatCount: 0 });
    });
    await advance(700);
    await advance(1300);
    expect(screen.getByTestId('countdown-overlay')).toBeOnTheScreen();
    expect(screen.getByText(/Keep holding to only delete/)).toBeOnTheScreen();
    await advance(1000);
    await advance(1000);
    expect(screen.queryByTestId('countdown-overlay')).toBeNull();
    expect(screen.getByTestId('toast')).toHaveTextContent('Recording deleted — not saved');
    await act(async () => {
      mockRemoteListener?.({ action: 'up', keyCode: VOLUME_UP, repeatCount: 0 });
      recorder.finish('/cache/unwanted.mp4');
    });
    await advance(5000);
    expect(mockDiscardRecording).toHaveBeenCalledWith('/cache/unwanted.mp4');
    expect(mockSaveToGallery).not.toHaveBeenCalled();
    expect(recorder.startRecording).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('countdown-overlay')).toBeNull();

    // The next press records as usual, with the normal countdown text.
    await remoteClick();
    expect(screen.getByText('Tap anywhere to cancel')).toBeOnTheScreen();
  });

  it('a 4 second hold that began before the take never deletes it', async () => {
    await renderMainScreen(); // no script: a hold counts as a press
    await waitFor(() => expect(screen.getByTestId('record-button')).toBeEnabled());
    await act(async () => {
      mockRemoteListener?.({ action: 'down', keyCode: VOLUME_UP, repeatCount: 0 });
    });
    for (let step = 0; step < 10; step += 1) await advance(500);
    expect(recorder.startRecording).toHaveBeenCalledTimes(1);
    expect(recorder.stopRecording).not.toHaveBeenCalled();
  });

  it('a shorter hold never restarts, and quick clicks only stop and save the take', async () => {
    await renderWithScript();
    await pressRecordAndWaitForCountdownEnd();
    await remoteHold(1900);
    expect(screen.queryByTestId('countdown-overlay')).toBeNull();
    expect(recorder.stopRecording).not.toHaveBeenCalled();

    // The old double click: one stop, no discarded take and no new one.
    await remoteClick(150);
    await remoteClick(150);
    expect(recorder.stopRecording).toHaveBeenCalledTimes(1);
    await act(async () => recorder.finish());
    await remoteClick(150);
    expect(mockSaveToGallery).toHaveBeenCalledTimes(1);
    expect(mockDiscardRecording).not.toHaveBeenCalled();
    expect(screen.queryByTestId('countdown-overlay')).toBeNull();
    // A second later a click starts the next take as usual.
    await advance(1000);
    await remoteClick();
    expect(screen.getByTestId('countdown-overlay')).toBeOnTheScreen();
  });

  it('remembers a press made while the last take is still saving', async () => {
    await renderWithScript();
    await pressRecordAndWaitForCountdownEnd();
    await remoteClick(1500);
    expect(recorder.stopRecording).toHaveBeenCalledTimes(1);
    await remoteClick();
    expect(screen.getByTestId('toast')).toHaveTextContent('Saving — the next take starts right after');
    expect(screen.queryByTestId('countdown-overlay')).toBeNull();

    const next = createFakeRecorder();
    mockCreateRecorder.mockReturnValue(next);
    await act(async () => recorder.finish());
    expect(mockSaveToGallery).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('countdown-overlay')).toBeOnTheScreen();
    await advance(1000);
    await advance(1000);
    await advance(1000);
    expect(next.startRecording).toHaveBeenCalledTimes(1);
  });

  it('counts a slow press as a press wherever holding has no meaning', async () => {
    await renderMainScreen(); // no script
    await waitFor(() => expect(screen.getByTestId('record-button')).toBeEnabled());
    await remoteHold(700);
    expect(screen.getByTestId('countdown-overlay')).toBeOnTheScreen();
    await remoteHold(700);
    expect(screen.queryByTestId('countdown-overlay')).toBeNull();
    await advance(4000);
    expect(recorder.startRecording).not.toHaveBeenCalled();
  });

  it('a press while the take is still starting calls it off, and the next one works', async () => {
    await renderWithScript();
    let deliver: (value: FakeRecorder) => void = () => {};
    mockCreateRecorder.mockReturnValueOnce(
      new Promise<FakeRecorder>((resolve) => {
        deliver = resolve;
      }),
    );
    await pressRecordAndWaitForCountdownEnd();
    await remoteClick();
    // A new take is already counting down when the old recorder turns up.
    await remoteClick();
    expect(screen.getByTestId('countdown-overlay')).toBeOnTheScreen();
    const late = createFakeRecorder();
    await act(async () => deliver(late));
    expect(late.startRecording).not.toHaveBeenCalled();
    await advance(1000);
    await advance(1000);
    await advance(1000);
    expect(recorder.startRecording).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('record-button').props.accessibilityLabel).toBe('Stop recording');
  });

  it('does not start the next take when saving the last one failed', async () => {
    await renderWithScript();
    await pressRecordAndWaitForCountdownEnd();
    await remoteClick(1500);
    await remoteClick();
    mockSaveToGallery.mockRejectedValueOnce(new Error('disk full'));
    await act(async () => recorder.finish());
    await advance(500);
    expect(screen.queryByTestId('countdown-overlay')).toBeNull();
    expect(screen.getByTestId('toast')).toHaveTextContent(/save the recording/);
  });

  it('hold stops the script during a take and hold again resumes it', async () => {
    await renderWithScript();
    await pressRecordAndWaitForCountdownEnd();

    await remoteHold();
    expect(screen.getByTestId('paused-badge')).toBeOnTheScreen();
    expect(screen.getByTestId('toast')).toHaveTextContent('Script stopped — keep holding to restart');
    // A hold is not a press: the take keeps recording.
    expect(recorder.stopRecording).not.toHaveBeenCalled();

    await remoteHold();
    expect(screen.queryByTestId('paused-badge')).toBeNull();
    expect(screen.getByTestId('toast')).toHaveTextContent('Script resumed — keep holding to restart');
    expect(recorder.stopRecording).not.toHaveBeenCalled();
  });

  describe('the "Good take?" question', () => {
    const TAKE = 'content://media/external/video/media/7';
    const storedTakes = async () =>
      (
        JSON.parse((await AsyncStorage.getItem('teleprompter.reels.v1'))!) as {
          takes: { assetId: string; best: boolean }[];
        }
      ).takes;

    async function takeStopped(byRemote = true): Promise<void> {
      mockSaveToGallery.mockResolvedValue({ fileName: 'a', addedToAlbum: true, assetId: TAKE });
      await renderWithScript();
      await pressRecordAndWaitForCountdownEnd();
      if (byRemote) await remoteClick(1200);
      else await fireEvent.press(screen.getByTestId('record-button'));
    }
    const saved = () => act(async () => recorder.finish('/cache/take-7.mp4'));

    it('a hold marks the take as best and does not start practice', async () => {
      await takeStopped();
      await saved();
      expect(screen.getByTestId('best-take-popup')).toHaveTextContent(/Good take\?/);
      await remoteHold();
      expect(screen.getByTestId('best-take-popup')).toHaveTextContent('Saved to best takes');
      expect(await storedTakes()).toMatchObject([{ assetId: TAKE, best: true }]);
      expect(screen.getByTestId('script-pause-button').props.accessibilityLabel).toBe(
        'Practice script',
      );
      await advance(2100);
      expect(screen.queryByTestId('best-take-popup')).toBeNull();
      // From here on a hold is practice again.
      await remoteHold();
      expect(screen.getByTestId('script-pause-button').props.accessibilityLabel).toBe(
        'Pause practice',
      );
    });

    it('a click only closes it, and the next click records', async () => {
      await takeStopped();
      await saved();
      await remoteClick();
      expect(screen.queryByTestId('best-take-popup')).toBeNull();
      expect(screen.queryByTestId('countdown-overlay')).toBeNull();
      expect(await storedTakes()).toMatchObject([{ assetId: TAKE, best: false }]);
      await remoteClick();
      expect(screen.getByTestId('countdown-overlay')).toBeOnTheScreen();
    });

    it('counts a hold that began just before the time ran out', async () => {
      await takeStopped();
      await saved();
      await advance(BEST_ASK_MS - 300);
      await remoteHold();
      expect(await storedTakes()).toMatchObject([{ assetId: TAKE, best: true }]);
      expect(screen.getByTestId('script-pause-button').props.accessibilityLabel).toBe(
        'Practice script',
      );
    });

    it('does not ask when the next take was asked for, nor after cancelling that', async () => {
      await takeStopped();
      await remoteClick();
      await saved();
      expect(screen.getByTestId('countdown-overlay')).toBeOnTheScreen();
      expect(screen.getByTestId('toast')).toHaveTextContent(/Saved to/);
      await remoteClick();
      expect(screen.queryByTestId('countdown-overlay')).toBeNull();
      expect(screen.queryByTestId('best-take-popup')).toBeNull();
    });

    it('does not ask again after a take started on the screen is cancelled', async () => {
      await takeStopped();
      await saved();
      await fireEvent.press(screen.getByTestId('record-button'));
      expect(screen.queryByTestId('best-take-popup')).toBeNull();
      await remoteClick();
      expect(screen.queryByTestId('countdown-overlay')).toBeNull();
      expect(screen.queryByTestId('best-take-popup')).toBeNull();
    });

    it('goes away after 5 seconds and leaves the take as it is', async () => {
      await takeStopped();
      await saved();
      await advance(BEST_ASK_MS - 100);
      expect(screen.getByTestId('best-take-popup')).toBeOnTheScreen();
      await advance(200);
      expect(screen.queryByTestId('best-take-popup')).toBeNull();
      expect(await storedTakes()).toMatchObject([{ best: false }]);
    });

    it('a hold while the take is still saving counts too', async () => {
      await takeStopped();
      await remoteHold();
      expect(screen.getByTestId('toast')).toHaveTextContent('Saving as a best take');
      await saved();
      expect(screen.getByTestId('best-take-popup')).toHaveTextContent('Saved to best takes');
      expect(screen.queryByTestId('countdown-overlay')).toBeNull();
      expect(await storedTakes()).toMatchObject([{ assetId: TAKE, best: true }]);
    });

    it('is not asked when the take was stopped on the screen', async () => {
      await takeStopped(false);
      await saved();
      expect(screen.queryByTestId('best-take-popup')).toBeNull();
      expect(screen.getByTestId('toast')).toHaveTextContent(/Saved to/);
    });
  });

  it('hold when not recording starts and stops a practice scroll', async () => {
    await renderWithScript();
    await remoteHold();
    expect(screen.getByTestId('script-pause-button').props.accessibilityLabel).toBe(
      'Pause practice',
    );
    expect(screen.getByTestId('toast')).toHaveTextContent('Practice started — not recording');
    expect(recorder.startRecording).not.toHaveBeenCalled();

    await remoteHold();
    expect(screen.getByTestId('script-pause-button').props.accessibilityLabel).toBe(
      'Practice script',
    );
  });

  it('lets the keys work normally while Settings is open or the remote is switched off', async () => {
    await renderWithScript();
    await fireEvent.press(screen.getByTestId('settings-button'));
    expect(mockRemoteListener).toBeNull();
    expect(mockSetRemoteKeysEnabled).toHaveBeenLastCalledWith(false);

    await fireEvent(screen.getByTestId('remote-control-switch'), 'valueChange', false);
    await act(async () => {});
    expect(
      JSON.parse((AsyncStorage.setItem as jest.Mock).mock.calls.at(-1)[1] as string).remoteControl,
    ).toBe(false);
    await fireEvent.press(screen.getByTestId('settings-sheet-close'));
    await advance(500);
    expect(mockRemoteListener).toBeNull();

    await remoteClick();
    expect(screen.queryByTestId('countdown-overlay')).toBeNull();
  });

  it('in hold-to-scroll mode a hold scrolls the script until held again', async () => {
    await renderWithScript({ holdMode: 'holdToScroll' });
    await pressRecordAndWaitForCountdownEnd();
    const offset = () =>
      (
        StyleSheet.flatten(
          screen.getByTestId('script-content').props.style as StyleProp<ViewStyle>,
        ) as { transform?: { translateY?: number }[] }
      ).transform?.[0]?.translateY ?? 0;

    // Nobody touching the screen: stopped.
    await advance(1000);
    expect(offset()).toBeCloseTo(0, 5);

    await remoteHold();
    expect(screen.getByTestId('toast')).toHaveTextContent('Script scrolling — keep holding to restart');
    await advance(1000);
    const moved = offset();
    expect(moved).toBeLessThan(0);

    await remoteHold();
    expect(screen.getByTestId('toast')).toHaveTextContent('Script stopped — keep holding to restart');
    const stopped = offset();
    await advance(1000);
    expect(offset()).toBeCloseTo(stopped, 3);
    expect(recorder.stopRecording).not.toHaveBeenCalled();
  });

  it('stays off until the camera is ready (permission screen)', async () => {
    setPermissions({ hasPermission: false, canRequestPermission: true });
    await seedSettings({ script: 'Hello' });
    await renderScreen();
    expect(screen.getByTestId('permission-screen')).toBeOnTheScreen();
    expect(mockRemoteListener).toBeNull();
  });

  it('starts switched off when it was turned off before', async () => {
    await renderWithScript({ remoteControl: false });
    expect(mockRemoteListener).toBeNull();
  });
});

describe('script checkpoint', () => {
  // Ten one-line paragraphs, 100 px apart.
  const PARTS = Array.from({ length: 10 }, (_, i) => `Part ${i} words`);
  const SCRIPT = PARTS.join('\n');
  const indexOfPart = (part: number) => SCRIPT.indexOf(`Part ${part}`);

  async function layoutText(lineHeight = 100, parts = PARTS): Promise<void> {
    const text = screen.getByTestId('script-text');
    await fireEvent(text, 'layout', {
      nativeEvent: {
        layout: { x: 0, y: 0, width: 320, height: parts.length * lineHeight },
      },
    });
    await fireEvent(text, 'textLayout', {
      nativeEvent: {
        lines: parts.map((part, i) => ({
          text: i < parts.length - 1 ? `${part}\n` : part,
          y: i * lineHeight,
          height: lineHeight,
        })),
      },
    });
  }

  async function renderScript(extra: Record<string, unknown> = {}): Promise<void> {
    await seedSettings({ script: SCRIPT, wpm: 120, fontSize: 36, ...extra });
    await renderMainScreen();
    await fireEvent(screen.getByTestId('script-viewport'), 'layout', {
      nativeEvent: { layout: { x: 0, y: 0, width: 362, height: 300 } },
    });
    await layoutText();
    await waitFor(() => expect(screen.getByTestId('record-button')).toBeEnabled());
  }

  function offsetNow(): number {
    const style = StyleSheet.flatten(
      screen.getByTestId('script-content').props.style as StyleProp<ViewStyle>,
    ) as { transform?: { translateY?: number }[] };
    return -(style.transform?.[0]?.translateY ?? 0);
  }

  function markerTop(): number {
    return (
      StyleSheet.flatten(
        screen.getByTestId('checkpoint-marker').props.style as StyleProp<ViewStyle>,
      ) as { top: number }
    ).top;
  }

  /** Scroll the script by hand by `distance` px (down the script if positive). */
  async function scrollBy(distance: number): Promise<void> {
    const viewport = screen.getByTestId('script-viewport');
    const step = distance > 0 ? -10 : 10;
    await fireEvent(viewport, 'responderGrant', { nativeEvent: { pageY: 1000 } });
    await fireEvent(viewport, 'responderMove', { nativeEvent: { pageY: 1000 + step } });
    await fireEvent(viewport, 'responderMove', { nativeEvent: { pageY: 1000 + step - distance } });
    await fireEvent(viewport, 'responderRelease', { nativeEvent: { pageY: 1000 } });
  }

  const pressFlag = () => fireEvent.press(screen.getByTestId('checkpoint-button'));

  it('starts, restarts and stops at the checkpoint', async () => {
    await renderScript();
    expect(screen.queryByTestId('checkpoint-marker')).toBeNull();
    await scrollBy(320);
    await pressFlag();
    // Snapped to the start of the nearest line, marked, and saved.
    expect(offsetNow()).toBeCloseTo(300, 5);
    expect(markerTop()).toBeCloseTo(306, 5);
    expect(lastStored().checkpoint).toBe(indexOfPart(3));
    expect(screen.getByText('Checkpoint set — recording starts here')).toBeOnTheScreen();

    // Scrolled away by hand: the countdown brings it back.
    await scrollBy(-300);
    expect(offsetNow()).toBeCloseTo(0, 5);
    await fireEvent.press(screen.getByTestId('record-button'));
    expect(offsetNow()).toBeCloseTo(300, 5);
    await advance(1000);
    await advance(1000);
    await advance(1000);
    await advance(1000);
    expect(offsetNow()).toBeGreaterThan(310);

    const next = createFakeRecorder();
    mockCreateRecorder.mockReturnValue(next);
    await fireEvent.press(screen.getByTestId('restart-button'));
    expect(offsetNow()).toBeCloseTo(300, 5);
    await act(async () => recorder.finish('/cache/bad.mp4'));
    await advance(1000);
    await advance(1000);
    await advance(1000);
    await advance(1000);
    expect(next.startRecording).toHaveBeenCalledTimes(1);
    expect(offsetNow()).toBeGreaterThan(310);

    await fireEvent.press(screen.getByTestId('record-button'));
    await act(async () => next.finish());
    expect(offsetNow()).toBeCloseTo(300, 5);
  });

  it('marks the next part during a take without moving the script', async () => {
    await renderScript({ checkpoint: indexOfPart(2) });
    expect(offsetNow()).toBeCloseTo(200, 5);
    await pressRecordAndWaitForCountdownEnd();
    // Right after the start, a press keeps the checkpoint instead of removing it.
    await pressFlag();
    expect(lastStored().checkpoint).toBe(indexOfPart(2));

    await scrollBy(300);
    const reading = offsetNow();
    await pressFlag();
    expect(offsetNow()).toBeCloseTo(reading, 5);
    expect(lastStored().checkpoint).toBe(indexOfPart(5));
    expect(screen.getByText('Checkpoint set — the next take starts here')).toBeOnTheScreen();
    expect(screen.queryByTestId('paused-badge')).toBeNull();

    await fireEvent.press(screen.getByTestId('record-button'));
    await act(async () => recorder.finish());
    expect(offsetNow()).toBeCloseTo(500, 5);
  });

  it('removes the checkpoint when its line is flagged again', async () => {
    await renderScript({ checkpoint: indexOfPart(4) });
    await pressFlag();
    expect(screen.queryByTestId('checkpoint-marker')).toBeNull();
    expect(lastStored().checkpoint).toBeNull();
    expect(screen.getByText('Checkpoint removed — starting from the top')).toBeOnTheScreen();
    // Still showing that line, so a mistaken press can be undone.
    expect(offsetNow()).toBeCloseTo(400, 5);
    await pressRecordAndWaitForCountdownEnd();
    expect(offsetNow()).toBeLessThan(50);
  });

  it('can start from the very last line and reads it before the end', async () => {
    await renderScript();
    await scrollBy(5000);
    await pressFlag();
    expect(lastStored().checkpoint).toBe(indexOfPart(9));
    expect(offsetNow()).toBeCloseTo(900, 5);
    await pressRecordAndWaitForCountdownEnd();
    await advance(300);
    expect(offsetNow()).toBeGreaterThan(900);
    expect(screen.queryByTestId('finished-badge')).toBeNull();
    await advance(3000);
    expect(screen.getByTestId('finished-badge')).toBeOnTheScreen();
  });

  it('explains what to do at the top, and hides the flag while a take starts', async () => {
    await renderScript();
    await pressFlag();
    expect(
      screen.getByText('Scroll to the line to start from, then tap the flag'),
    ).toBeOnTheScreen();
    expect(screen.queryByTestId('checkpoint-marker')).toBeNull();
    await fireEvent.press(screen.getByTestId('record-button'));
    expect(screen.queryByTestId('checkpoint-button')).toBeNull();
  });

  it('stays on the same words when the font size changes', async () => {
    await renderScript({ checkpoint: indexOfPart(3) });
    await fireEvent.press(screen.getByTestId('font-size-button'));
    await fireEvent.press(screen.getByTestId('font-size-increase'));
    await layoutText(120);
    expect(offsetNow()).toBeCloseTo(360, 5);
    expect(markerTop()).toBeCloseTo(366, 5);
  });

  it('follows its words through a script edit, and goes when they are deleted', async () => {
    await renderScript({ checkpoint: indexOfPart(3) });
    const save = async (script: string) => {
      await fireEvent.press(screen.getByTestId('script-button'));
      await fireEvent.changeText(screen.getByTestId('script-input'), script);
      await fireEvent.press(screen.getByTestId('script-save-button'));
      await advance(500);
    };
    const edited = `New intro\n${SCRIPT}`;
    await save(edited);
    await layoutText(100, ['New intro', ...PARTS]);
    expect(lastStored().checkpoint).toBe(edited.indexOf('Part 3'));
    expect(offsetNow()).toBeCloseTo(400, 5);

    // Its line becomes the first one: that is the top, and nothing is "gone".
    await save(SCRIPT.slice(indexOfPart(3)));
    expect(lastStored().checkpoint).toBeNull();
    expect(screen.queryByText(/its line is gone/)).toBeNull();
    await save(SCRIPT);
    await layoutText();
    await scrollBy(300);
    await pressFlag();

    await save('Something completely different for the next video');
    expect(lastStored().checkpoint).toBeNull();
    expect(screen.getByText('Checkpoint removed — its line is gone')).toBeOnTheScreen();
  });
});

// ---------------------------------------------------------------------------
// Reels and best takes
// ---------------------------------------------------------------------------

describe('reels', () => {
  const uri = (n: number) => `content://media/external/video/media/${n}`;

  async function recordTake(n: number): Promise<void> {
    mockSaveToGallery.mockResolvedValue({
      fileName: `take-${n}.mp4`,
      addedToAlbum: true,
      assetId: uri(n),
    });
    await pressRecordAndWaitForCountdownEnd();
    await waitFor(() => expect(screen.getByTestId('status-chip')).toHaveTextContent(/REC/));
    await fireEvent.press(screen.getByTestId('record-button'));
    await act(async () => recorder.finish(`/cache/take-${n}.mp4`));
    await waitFor(() => expect(screen.getByTestId('reel-chip')).toBeOnTheScreen());
  }

  async function createReel(name: string): Promise<void> {
    await fireEvent.press(screen.getByTestId('reel-chip'));
    await fireEvent.press(screen.getByTestId('new-reel-button'));
    await fireEvent.changeText(screen.getByTestId('reel-name-input'), name);
    await fireEvent.press(screen.getByTestId('reel-name-save'));
  }

  const storedReels = async () =>
    JSON.parse((await AsyncStorage.getItem('teleprompter.reels.v1'))!) as {
      reels: { id: string; name: string }[];
      takes: { assetId: string; reelId: string | null; best: boolean }[];
    };

  it('records into the chosen reel and marks the last take as best', async () => {
    await renderMainScreen();
    expect(screen.getByTestId('reel-chip')).toHaveTextContent('Choose folder');
    expect(screen.queryByTestId('best-take-button')).toBeNull();

    await createReel('Day 4');
    expect(screen.queryByTestId('reels-page')).toBeNull();
    expect(screen.getByTestId('reel-chip')).toHaveTextContent('Day 4');

    await recordTake(1);
    await fireEvent.press(screen.getByTestId('best-take-button'));
    expect(screen.getByText('Added to best takes')).toBeOnTheScreen();
    // The next take gets its own, unmarked button.
    await recordTake(2);
    expect(screen.getByTestId('best-take-button').props.accessibilityState).toMatchObject({
      selected: false,
    });

    const { reels, takes } = await storedReels();
    expect(takes).toMatchObject([
      { assetId: uri(1), reelId: reels[0]!.id, best: true },
      { assetId: uri(2), reelId: reels[0]!.id, best: false },
    ]);
  });

  it('lets go of the folder with the cross, and records without one', async () => {
    await renderMainScreen();
    expect(screen.queryByTestId('reel-chip-clear')).toBeNull();
    await createReel('Day 4');
    await recordTake(1);
    await fireEvent.press(screen.getByTestId('reel-chip-clear'));
    expect(screen.getByTestId('reel-chip')).toHaveTextContent('Choose folder');
    expect(screen.queryByTestId('reel-chip-clear')).toBeNull();
    expect(screen.queryByTestId('reels-page')).toBeNull();
    await recordTake(2);
    // The folder and what is in it stay.
    const { reels, takes } = await storedReels();
    expect(reels).toMatchObject([{ name: 'Day 4' }]);
    expect(takes).toMatchObject([
      { assetId: uri(1), reelId: reels[0]!.id },
      { assetId: uri(2), reelId: null },
    ]);
  });

  it('lets go of the folder after a long time away, not after a short trip', async () => {
    const listeners: ((next: string) => void)[] = [];
    jest.spyOn(AppState, 'addEventListener').mockImplementation(((
      _name: string,
      listener: (next: string) => void,
    ) => {
      listeners.push(listener);
      return { remove: jest.fn() };
    }) as never);
    const away = async (ms: number) => {
      const start = Date.now();
      await act(async () => listeners.forEach((listener) => listener('background')));
      const now = jest.spyOn(Date, 'now').mockReturnValue(start + ms);
      await act(async () => listeners.forEach((listener) => listener('active')));
      now.mockRestore();
    };
    await renderMainScreen();
    await createReel('Day 4');
    await away(60_000);
    expect(screen.getByTestId('reel-chip')).toHaveTextContent('Day 4');
    await away(FOLDER_FORGET_MS + 1000);
    expect(screen.getByTestId('reel-chip')).toHaveTextContent('Choose folder');

    // A take cut off by leaving is still filed in its folder.
    await createReel('Day 5');
    mockSaveToGallery.mockResolvedValue({ fileName: 'a', addedToAlbum: true, assetId: uri(9) });
    await pressRecordAndWaitForCountdownEnd();
    await away(FOLDER_FORGET_MS + 1000);
    await act(async () => recorder.finish('/cache/take-9.mp4'));
    await waitFor(() =>
      expect(screen.getByTestId('reel-chip')).toHaveTextContent('Choose folder'),
    );
    const { reels, takes } = await storedReels();
    expect(takes).toMatchObject([{ reelId: reels.find((reel) => reel.name === 'Day 5')!.id }]);
  });

  it('opens the chosen folder from its button, and all folders from there', async () => {
    await renderMainScreen();
    await createReel('Day 8');
    await fireEvent.press(screen.getByTestId('reel-chip'));
    expect(screen.queryByTestId('new-reel-button')).toBeNull();
    expect(screen.getByRole('header', { name: 'Day 8' })).toBeOnTheScreen();

    await fireEvent.press(screen.getByTestId('reels-back-button'));
    expect(screen.getByTestId('reel-row-Day 8')).toBeOnTheScreen();
    expect(screen.getByTestId('new-reel-button')).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId('reels-back-button'));
    expect(screen.queryByTestId('reels-page')).toBeNull();
  });

  it('keeps a take recorded without a reel', async () => {
    await renderMainScreen();
    await recordTake(1);
    expect((await storedReels()).takes).toMatchObject([{ assetId: uri(1), reelId: null }]);
  });

  it('hides the reel and best-take buttons while recording', async () => {
    await renderMainScreen();
    await recordTake(1);
    await pressRecordAndWaitForCountdownEnd();
    await waitFor(() => expect(screen.getByTestId('status-chip')).toBeOnTheScreen());
    expect(screen.queryByTestId('reel-chip')).toBeNull();
    expect(screen.queryByTestId('best-take-button')).toBeNull();
  });

  it('turns off the camera and the remote while My Reels is open', async () => {
    await renderMainScreen();
    expect(mockCameraProps?.isActive).toBe(true);
    await fireEvent.press(screen.getByTestId('reel-chip'));
    expect(screen.getByTestId('reels-page')).toBeOnTheScreen();
    expect(mockCameraProps?.isActive).toBe(false);
    expect(mockSetRemoteKeysEnabled).toHaveBeenLastCalledWith(false);

    await fireEvent.press(screen.getByTestId('reels-back-button'));
    expect(mockCameraProps?.isActive).toBe(true);
    expect(mockSetRemoteKeysEnabled).toHaveBeenLastCalledWith(true);
  });
});
