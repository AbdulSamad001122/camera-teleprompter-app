import { renderHook, waitFor } from '@testing-library/react-native';

// The real, patched library hook (patches/react-native-vision-camera). If the
// patch goes missing, the preview would silently lose its own mirror setting.
import { useCameraController } from 'react-native-vision-camera/src/hooks/internal/useCameraController';

type Args = Parameters<typeof useCameraController>;

const preview = { name: 'preview' } as unknown as Args[2][number];
const video = { name: 'video' } as unknown as Args[2][number];
const device = { id: 'front' } as unknown as Args[1];

async function configuredModes(options: Partial<Args[3]>) {
  const configure = jest.fn().mockResolvedValue([{ dispose: jest.fn() }]);
  const session = { configure } as unknown as Args[0];
  const outputs = [preview, video];
  const onError = jest.fn();
  await renderHook(() => useCameraController(session, device, outputs, { onError, ...options }));
  await waitFor(() => expect(configure).toHaveBeenCalled());
  expect(onError).not.toHaveBeenCalled();
  const connections = configure.mock.calls[0][0] as {
    outputs: { output: unknown; mirrorMode: string }[];
  }[];
  return connections[0].outputs.map(({ output, mirrorMode }) => [output, mirrorMode]);
}

describe('patched VisionCamera mirroring', () => {
  it('mirrors the preview without mirroring the recording', async () => {
    await expect(
      configuredModes({ mirrorMode: 'off', previewOutput: preview, previewMirrorMode: 'auto' }),
    ).resolves.toEqual([
      [preview, 'auto'],
      [video, 'off'],
    ]);
  });

  it('keeps the library behaviour when no preview mode is given', async () => {
    await expect(
      configuredModes({ mirrorMode: 'off', previewOutput: preview }),
    ).resolves.toEqual([
      [preview, 'off'],
      [video, 'off'],
    ]);
  });
});
