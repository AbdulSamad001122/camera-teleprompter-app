import { render, waitFor } from '@testing-library/react-native';

// The real, patched <Camera> and useCamera; only the native edges are faked.
import { Camera } from 'react-native-vision-camera/src/views/Camera';

const mockConfigure = jest.fn();
const mockPreviewOutput = { name: 'preview' };

jest.mock('react-native-nitro-modules', () => ({ callback: (fn: unknown) => fn }));
jest.mock('react-native-vision-camera/src/views/NativePreviewView', () => ({
  NativePreviewView: () => null,
}));
jest.mock('react-native-vision-camera/src/hooks/usePreviewOutput', () => ({
  usePreviewOutput: () => mockPreviewOutput,
}));
jest.mock('react-native-vision-camera/src/hooks/internal/useCameraSession', () => {
  const session = new Proxy(
    // Looked up late: this runs before mockConfigure is assigned.
    { configure: (...args: unknown[]) => mockConfigure(...args) },
    {
      get: (target, key) =>
        key === 'configure' ? target.configure : jest.fn(() => ({ remove: jest.fn() })),
    },
  );
  return { useCameraSession: () => session };
});
jest.mock('react-native-vision-camera/src/hooks/internal/useCameraSessionIsRunning', () => ({
  useCameraSessionIsRunning: () => {},
}));
jest.mock('react-native-vision-camera/src/hooks/internal/useGestureControllers', () => ({
  useGestureControllers: () => [],
}));
jest.mock('react-native-vision-camera/src/hooks/useOrientation', () => ({
  useOrientation: () => 'up',
}));
jest.mock('react-native-vision-camera/src/devices/getCameraDevice', () => ({
  getCameraDevice: jest.fn(),
}));

it('passes the preview mirroring from <Camera> to the session, for the preview only', async () => {
  // Never settles, so no controller appears and nothing else needs faking.
  mockConfigure.mockReturnValue(new Promise(() => {}));
  const video = { name: 'video' };
  const props = {
    device: { id: 'front' },
    outputs: [video],
    isActive: true,
    mirrorMode: 'off',
    previewMirrorMode: 'auto',
    onError: jest.fn(),
  } as unknown as React.ComponentProps<typeof Camera>;
  await render(<Camera {...props} />);

  await waitFor(() => expect(mockConfigure).toHaveBeenCalled());
  const connections = mockConfigure.mock.calls[0][0] as {
    outputs: { output: { name: string }; mirrorMode: string }[];
  }[];
  expect(connections[0].outputs.map((o) => [o.output.name, o.mirrorMode])).toEqual([
    ['preview', 'auto'],
    ['video', 'off'],
  ]);
});
