import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Alert } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { EMPTY_DRIVE, type DriveState } from '../engine/drive';
import type { UseDriveResult } from '../hooks/useDrive';
import { useReels } from '../hooks/useReels';
import { ReelsPage } from '../screens/ReelsPage';
import { REELS_STORAGE_KEY } from '../services/reelsStorage';

const mockCheck = jest.fn();
const mockOpenInGallery = jest.fn();
jest.mock('../services/gallery', () => ({
  isContentUri: () => true,
  openRecordingInGallery: (...args: unknown[]) => mockOpenInGallery(...args),
  checkRecording: (...args: unknown[]) => mockCheck(...args),
}));

let mockStatusListener: ((event: { status: string }) => void) | null = null;
const mockPlay = jest.fn();
// Only the player asks for this module here.
jest.mock('expo-modules-core', () => ({ requireOptionalNativeModule: () => ({}) }));
jest.mock('expo-video', () => {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const ReactLib = require('react');
  const { View } = require('react-native');
  return {
    useVideoPlayer: (source: unknown, setup: (player: unknown) => void) => {
      const [player] = ReactLib.useState(() => {
        const created = {
          play: () => mockPlay(source),
          addListener: (_name: string, listener: typeof mockStatusListener) => {
            mockStatusListener = listener;
            return { remove: () => (mockStatusListener = null) };
          },
        };
        setup(created);
        return created;
      });
      return player;
    },
    VideoView: ({ testID }: { testID: string }) => ReactLib.createElement(View, { testID }),
  };
});

const onClose = jest.fn();
const onRecordIn = jest.fn();
const uri = (n: number) => `content://media/external/video/media/${n}`;

let drive: UseDriveResult;
const driveWith = (state: Partial<DriveState>, extra: Partial<UseDriveResult> = {}) => {
  drive = {
    supported: true,
    state: { ...EMPTY_DRIVE, ...state },
    status: { phase: 'idle' },
    waitingCount: 0,
    connecting: false,
    connect: jest.fn().mockResolvedValue('connected'),
    disconnect: jest.fn(),
    setWifiOnly: jest.fn(),
    retry: jest.fn(),
    ...extra,
  };
};

function Page({ appIsActive = true }: { appIsActive?: boolean }) {
  const reels = useReels();
  return (
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 47, left: 0, right: 0, bottom: 34 },
      }}
    >
      <ReelsPage
        visible
        reels={reels}
        drive={drive}
        appIsActive={appIsActive}
        onClose={onClose}
        onRecordIn={onRecordIn}
      />
    </SafeAreaProvider>
  );
}

const take = (n: number, extra: object = {}) => ({
  assetId: uri(n),
  reelId: 'a',
  number: n,
  createdAt: n,
  best: false,
  ...extra,
});

async function open(takes: object[] = [take(1), take(2, { best: true }), take(3)]) {
  await AsyncStorage.setItem(
    REELS_STORAGE_KEY,
    JSON.stringify({
      reels: [
        { id: 'a', name: 'Day 4', createdAt: 1 },
        { id: 'b', name: 'Day 5', createdAt: 2 },
      ],
      takes,
      currentReelId: 'a',
    }),
  );
  const view = await render(<Page />);
  await waitFor(() => expect(screen.getByTestId('reel-row-Day 4')).toBeOnTheScreen());
  await act(async () => {});
  return view;
}

/** Android's back button. */
const pressBack = () => fireEvent(screen.getByTestId('reels-page'), 'requestClose');

beforeEach(async () => {
  jest.clearAllMocks();
  driveWith({});
  await AsyncStorage.clear();
  mockCheck.mockResolvedValue({ missing: false, duration: 42 });
  mockOpenInGallery.mockResolvedValue(true);
});

it('lists the reels with their counts and opens one on its best takes', async () => {
  await open();
  expect(screen.getByText('1 best · 3 takes')).toBeOnTheScreen();
  expect(screen.getByText('No takes yet')).toBeOnTheScreen();

  await fireEvent.press(screen.getByTestId('reel-row-Day 4'));
  expect(screen.getByTestId('take-2')).toBeOnTheScreen();
  expect(screen.queryByTestId('take-1')).toBeNull();
  expect(screen.getByText('0:42')).toBeOnTheScreen();

  await fireEvent.press(screen.getByTestId('reel-tab-all'));
  expect(screen.getByTestId('take-1')).toBeOnTheScreen();
  await fireEvent.press(screen.getByTestId('take-1-star'));
  await fireEvent.press(screen.getByTestId('take-2-star'));
  await fireEvent.press(screen.getByTestId('reel-tab-best'));
  expect(screen.getByTestId('take-1')).toBeOnTheScreen();
  expect(screen.queryByTestId('take-2')).toBeNull();
});

it('plays a take, and goes back one step at a time', async () => {
  await open();
  await fireEvent.press(screen.getByTestId('reel-row-Day 4'));
  await fireEvent.press(screen.getByTestId('take-2'));
  expect(screen.getByTestId('clip-player')).toBeOnTheScreen();
  expect(mockPlay).toHaveBeenCalledWith({ uri: uri(2) });
  expect(screen.getByText('Day 4 · Take 2')).toBeOnTheScreen();

  await fireEvent.press(screen.getByTestId('player-open-gallery'));
  expect(mockOpenInGallery).toHaveBeenCalledWith(uri(2));

  await pressBack();
  expect(screen.queryByTestId('take-player')).toBeNull();
  expect(screen.getByTestId('take-2')).toBeOnTheScreen();
  await pressBack();
  expect(screen.getByTestId('reel-row-Day 4')).toBeOnTheScreen();
  expect(onClose).not.toHaveBeenCalled();
  await pressBack();
  expect(onClose).toHaveBeenCalledTimes(1);
});

it('offers the gallery when a clip cannot be played', async () => {
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  await open();
  await fireEvent.press(screen.getByTestId('reel-row-Day 4'));
  await fireEvent.press(screen.getByTestId('take-2'));
  await act(async () => {
    mockStatusListener?.({ status: 'error' });
  });
  expect(screen.queryByTestId('clip-player')).toBeNull();
  expect(screen.getByText('This clip could not be played here')).toBeOnTheScreen();
  expect(screen.getByTestId('player-open-gallery')).toBeOnTheScreen();
});

it('hides a video deleted from the gallery, and shows it again if restored', async () => {
  mockCheck.mockImplementation(async (id: string) => ({ missing: id === uri(2), duration: null }));
  const view = await open();
  await waitFor(() => expect(screen.getByText('0 best · 2 takes')).toBeOnTheScreen());

  mockCheck.mockResolvedValue({ missing: false, duration: null });
  await view.rerender(<Page appIsActive={false} />);
  await view.rerender(<Page />);
  await waitFor(() => expect(screen.getByText('1 best · 3 takes')).toBeOnTheScreen());
});

it('creates the next reel by name and goes back to record in it', async () => {
  await open();
  await fireEvent.press(screen.getByTestId('new-reel-button'));
  expect(screen.getByTestId('reel-name-input').props.value).toBe('Day 6');
  await fireEvent.changeText(screen.getByTestId('reel-name-input'), 'day 4');
  expect(screen.getByTestId('reel-name-save')).toBeDisabled();
  await fireEvent.changeText(screen.getByTestId('reel-name-input'), 'Launch');
  await fireEvent.press(screen.getByTestId('reel-name-save'));
  expect(onRecordIn).toHaveBeenCalledWith('Launch');
  const saved = JSON.parse((await AsyncStorage.getItem(REELS_STORAGE_KEY))!) as {
    reels: { id: string; name: string }[];
    currentReelId: string;
  };
  expect(saved.reels.find((reel) => reel.id === saved.currentReelId)?.name).toBe('Launch');
});

it('switches the reel to record in', async () => {
  await open();
  await fireEvent.press(screen.getByTestId('reel-row-Day 5-record'));
  expect(onRecordIn).toHaveBeenCalledWith('Day 5');
});

it('renames a reel, and deletes it only after asking', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  await open();
  await fireEvent.press(screen.getByTestId('reel-row-Day 4'));
  await fireEvent.press(screen.getByTestId('reel-rename-button'));
  await fireEvent.changeText(screen.getByTestId('reel-name-input'), 'Day four');
  await fireEvent.press(screen.getByTestId('reel-name-save'));
  expect(onRecordIn).not.toHaveBeenCalled();
  expect(screen.getByText('Day four')).toBeOnTheScreen();

  await fireEvent.press(screen.getByTestId('reel-delete-button'));
  const buttons = alert.mock.calls[0]![2]!;
  expect(screen.getByText('Day four')).toBeOnTheScreen();
  await act(async () => buttons.find((button) => button.style === 'destructive')!.onPress!());
  expect(screen.queryByText('Day four')).toBeNull();
  expect(screen.getByTestId('reel-row-Day 5')).toBeOnTheScreen();
});

it('shows takes recorded without a reel', async () => {
  await open([take(1, { reelId: null })]);
  await fireEvent.press(screen.getByTestId('reel-row-none'));
  await fireEvent.press(screen.getByTestId('reel-tab-all'));
  expect(screen.getByTestId('take-1')).toBeOnTheScreen();
  expect(screen.queryByTestId('reel-delete-button')).toBeNull();
});

const online = { connected: true, account: 'me@example.com' };

it('connects Google Drive, and explains a failure but not a cancel', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  const connect = jest.fn().mockResolvedValueOnce('cancelled').mockResolvedValueOnce('setup');
  driveWith({}, { connect });
  await open();
  await fireEvent.press(screen.getByTestId('drive-card'));
  expect(connect).toHaveBeenCalledTimes(1);
  expect(alert).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByTestId('drive-card'));
  expect(alert).toHaveBeenCalledWith(
    'Could not connect Google Drive',
    expect.stringContaining('setup'),
  );
});

it('says when the installed app is too old for Drive', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  driveWith({}, { supported: false });
  await open();
  await fireEvent.press(screen.getByTestId('drive-card'));
  expect(alert).toHaveBeenCalledWith('Install the newest version', expect.any(String));
  expect(drive.connect).not.toHaveBeenCalled();
});

it.each<[Partial<UseDriveResult>, string]>([
  [{}, 'All best takes are in Drive'],
  [
    { waitingCount: 3, status: { phase: 'uploading', assetId: 'x', progress: 0.459 } },
    'Uploading 45% · 2 more',
  ],
  [
    { waitingCount: 1, status: { phase: 'waiting', reason: 'wifi' } },
    '1 best take waiting for Wi-Fi',
  ],
  [
    { waitingCount: 2, status: { phase: 'waiting', reason: 'offline' } },
    '2 best takes waiting for internet',
  ],
  [{ waitingCount: 2, status: { phase: 'stopped', reason: 'full' } }, 'Your Google Drive is full'],
])('shows what Drive is doing (%#)', async (extra, text) => {
  driveWith(online, extra);
  await open();
  expect(screen.getByTestId('drive-status')).toHaveTextContent(text);
});

it('changes the Wi-Fi rule and disconnects from the Drive sheet', async () => {
  driveWith(online);
  await open();
  await fireEvent.press(screen.getByTestId('drive-card'));
  expect(screen.getByText('me@example.com')).toBeOnTheScreen();
  expect(screen.queryByTestId('drive-fix-button')).toBeNull();
  await fireEvent(screen.getByTestId('drive-wifi-switch'), 'valueChange', false);
  expect(drive.setWifiOnly).toHaveBeenCalledWith(false);
  await fireEvent.press(screen.getByTestId('drive-disconnect-button'));
  expect(drive.disconnect).toHaveBeenCalled();
  expect(screen.queryByTestId('drive-disconnect-button')).toBeNull();
});

it.each([
  ['auth', 'Connect again', 'connect'],
  ['full', 'Try again', 'retry'],
] as const)('offers the right fix after %s', async (reason, label, action) => {
  driveWith(online, { waitingCount: 1, status: { phase: 'stopped', reason } });
  await open();
  await fireEvent.press(screen.getByTestId('drive-card'));
  await fireEvent.press(screen.getByText(label));
  expect(drive[action]).toHaveBeenCalledTimes(1);
});

it('marks which best takes are in Drive', async () => {
  driveWith({ ...online, uploads: { [uri(2)]: { fileId: 'f' } } });
  await open([take(1), take(2, { best: true }), take(3, { best: true })]);
  await fireEvent.press(screen.getByTestId('reel-row-Day 4'));
  await fireEvent.press(screen.getByTestId('reel-tab-all'));
  expect(screen.getByTestId('take-2-in-drive')).toBeOnTheScreen();
  expect(screen.getByTestId('take-3-not-in-drive')).toBeOnTheScreen();
  expect(screen.queryByTestId('take-1-not-in-drive')).toBeNull();
});
