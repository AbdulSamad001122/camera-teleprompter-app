import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Alert, Dimensions, Linking } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { EMPTY_DRIVE, type DriveState } from '../engine/drive';
import type { UseDriveResult } from '../hooks/useDrive';
import { useReels } from '../hooks/useReels';
import { ReelsPage } from '../screens/ReelsPage';
import { REELS_STORAGE_KEY } from '../services/reelsStorage';

const mockCheck = jest.fn();
const mockOpenInGallery = jest.fn();
const mockDeleteRecordings = jest.fn();
let mockSystemAsks = true;
jest.mock('../services/gallery', () => ({
  isContentUri: () => true,
  openRecordingInGallery: (...args: unknown[]) => mockOpenInGallery(...args),
  checkRecording: (...args: unknown[]) => mockCheck(...args),
  deleteRecordings: (...args: unknown[]) => mockDeleteRecordings(...args),
  get systemAsksBeforeDeleting() {
    return mockSystemAsks;
  },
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
const onTakesDeleted = jest.fn();
const uri = (n: number) => `content://media/external/video/media/${n}`;

let drive: UseDriveResult;
const driveWith = (state: Partial<DriveState>, extra: Partial<UseDriveResult> = {}) => {
  drive = {
    supported: true,
    canChooseFolder: true,
    state: { ...EMPTY_DRIVE, ...state },
    status: { phase: 'idle' },
    waitingCount: 0,
    connecting: false,
    connect: jest.fn().mockResolvedValue('connected'),
    disconnect: jest.fn(),
    setWifiOnly: jest.fn(),
    retry: jest.fn(),
    upload: jest.fn(),
    cancelUploads: jest.fn(),
    chooseMainFolder: jest.fn().mockResolvedValue('done'),
    ...extra,
  };
};

function Page({ appIsActive = true, visible = true }: { appIsActive?: boolean; visible?: boolean }) {
  const reels = useReels();
  return (
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 47, left: 0, right: 0, bottom: 34 },
      }}
    >
      <ReelsPage
        visible={visible}
        reels={reels}
        drive={drive}
        appIsActive={appIsActive}
        onClose={onClose}
        onRecordIn={onRecordIn}
        onTakesDeleted={onTakesDeleted}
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
  mockSystemAsks = true;
  mockDeleteRecordings.mockImplementation(async (ids: string[]) => ({ deleted: ids, failed: false }));
});

it('lists the reels with their counts and opens one on its best takes', async () => {
  await open();
  // The app starts without a chosen folder.
  expect(screen.getByLabelText('Day 4, 3 takes, 1 best')).toBeOnTheScreen();
  expect(screen.getByLabelText('Day 5, Empty')).toBeOnTheScreen();
  expect(screen.queryByTestId('record-current-button')).toBeNull();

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
  expect(screen.getByText('Take 2 · Day 4')).toBeOnTheScreen();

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

it('opens the chosen folder on all takes when its best take was deleted', async () => {
  const view = await open([take(1), take(2, { best: true })]);
  await fireEvent.press(screen.getByTestId('reel-row-Day 4'));
  await fireEvent.press(screen.getByTestId('reel-record-button'));
  await view.rerender(<Page visible={false} />);
  mockCheck.mockImplementation(async (id: string) => ({ missing: id === uri(2), duration: 42 }));
  await view.rerender(<Page />);
  await waitFor(() => expect(screen.getByTestId('take-1')).toBeOnTheScreen());
  expect(screen.queryByTestId('take-2')).toBeNull();
  expect(screen.queryByTestId('new-reel-button')).toBeNull();
});

it('swipes to the other takes, and keeps one there when its star is removed', async () => {
  await open([take(1, { best: true }), take(2, { best: true }), take(3)]);
  await fireEvent.press(screen.getByTestId('reel-row-Day 4'));
  await fireEvent.press(screen.getByTestId('take-2'));
  // Only the best takes are listed here, newest first.
  expect(screen.getByTestId('player-place')).toHaveTextContent('1 / 2');
  const { width } = Dimensions.get('window');
  const swipeTo = async (page: number) => {
    await fireEvent(screen.getByTestId('take-pages'), 'momentumScrollEnd', {
      nativeEvent: { contentOffset: { x: page * width, y: 0 } },
    });
  };
  await swipeTo(1);
  expect(screen.getByText('Take 1 · Day 4')).toBeOnTheScreen();
  expect(screen.getAllByTestId('clip-player')).toHaveLength(1);
  expect(mockPlay).toHaveBeenLastCalledWith({ uri: uri(1) });

  await fireEvent.press(screen.getByTestId('player-star'));
  expect(screen.getByTestId('player-place')).toHaveTextContent('2 / 2');
  await fireEvent.press(screen.getByTestId('player-open-gallery'));
  expect(mockOpenInGallery).toHaveBeenLastCalledWith(uri(1));
  await swipeTo(0);
  expect(screen.getByText('Take 2 · Day 4')).toBeOnTheScreen();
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
  expect(screen.getByText('This take could not be played here')).toBeOnTheScreen();
  expect(screen.getByTestId('player-open-gallery')).toBeOnTheScreen();
});

it('hides a video deleted from the gallery, and shows it again if restored', async () => {
  mockCheck.mockImplementation(async (id: string) => ({ missing: id === uri(2), duration: null }));
  const view = await open();
  await waitFor(() => expect(screen.getByLabelText('Day 4, 2 takes')).toBeOnTheScreen());

  mockCheck.mockResolvedValue({ missing: false, duration: null });
  await view.rerender(<Page appIsActive={false} />);
  await view.rerender(<Page />);
  await waitFor(() => expect(screen.getByLabelText('Day 4, 3 takes, 1 best')).toBeOnTheScreen());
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
  expect(screen.getByLabelText('Day 5, recording here, Empty')).toBeOnTheScreen();
  await fireEvent.press(screen.getByTestId('record-current-button'));
  expect(onRecordIn).toHaveBeenCalledTimes(2);
});

it('opens a folder without best takes on all its takes', async () => {
  await open([take(1)]);
  await fireEvent.press(screen.getByTestId('reel-row-Day 4'));
  expect(screen.getByTestId('take-1')).toBeOnTheScreen();
});

it('tells waiting takes from the ones being sent on the folder', async () => {
  const queue = [uri(1), uri(2)];
  driveWith({ ...online, queue }, { waitingCount: 2, status: { phase: 'waiting', reason: 'wifi' } });
  const view = await open();
  expect(screen.getByTestId('reel-row-Day 4-drive')).toHaveTextContent('2 waiting');
  const status = { phase: 'uploading', assetId: uri(1), progress: 0.1 } as const;
  driveWith({ ...online, queue }, { waitingCount: 2, status });
  await view.rerender(<Page />);
  expect(screen.getByTestId('reel-row-Day 4-drive')).toHaveTextContent('2 uploading');
});

it('shows on the folder what is in Google Drive, and offers no upload in its menu', async () => {
  driveWith({ ...online, uploads: { [uri(1)]: { fileId: 'f' } } });
  await open();
  expect(screen.getByLabelText('Day 4, 3 takes, 1 best, 1/3 in Drive')).toBeOnTheScreen();
  expect(screen.getByTestId('reel-row-Day 4-drive')).toHaveTextContent('1/3 in Drive');
  await fireEvent.press(screen.getByTestId('reel-row-Day 4-menu'));
  expect(screen.getByTestId('reel-rename-button')).toBeOnTheScreen();
  expect(screen.queryByText(/Upload/)).toBeNull();
});

it('renames a reel, and deletes it only after asking', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  await open();
  await fireEvent.press(screen.getByTestId('reel-row-Day 4'));
  await fireEvent.press(screen.getByTestId('reel-menu-button'));
  await fireEvent.press(screen.getByTestId('reel-rename-button'));
  await fireEvent.changeText(screen.getByTestId('reel-name-input'), 'Day four');
  await fireEvent.press(screen.getByTestId('reel-name-save'));
  expect(onRecordIn).not.toHaveBeenCalled();
  expect(screen.getByText('Day four')).toBeOnTheScreen();

  await fireEvent.press(screen.getByTestId('reel-menu-button'));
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
  expect(screen.queryByTestId('reel-menu-button')).toBeNull();
});

const online = {
  connected: true,
  account: 'me@example.com',
  rootId: 'root',
  rootName: 'All Reels',
};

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
  [{}, 'Main folder: All Reels'],
  [
    { waitingCount: 3, status: { phase: 'uploading', assetId: 'x', progress: 0.459 } },
    'Uploading 45% · 2 more',
  ],
  [
    { waitingCount: 1, status: { phase: 'uploading', assetId: 'x', progress: 0 } },
    'Starting upload',
  ],
  [
    { waitingCount: 1, status: { phase: 'waiting', reason: 'wifi' } },
    '1 take waiting for Wi-Fi',
  ],
  [
    { waitingCount: 2, status: { phase: 'waiting', reason: 'offline' } },
    '2 takes waiting for internet',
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

it('chooses the main folder in Google Drive, or opens Drive to make one', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  driveWith(online);
  await open();
  await fireEvent.press(screen.getByTestId('drive-card'));
  await fireEvent.press(screen.getByTestId('drive-folder-row'));
  const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(true as never);
  await fireEvent.press(screen.getByTestId('drive-folder-new'));
  expect(openURL).toHaveBeenCalledWith('https://drive.google.com/drive/my-drive');
  expect(drive.chooseMainFolder).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByTestId('drive-folder-choose'));
  expect(drive.chooseMainFolder).toHaveBeenCalledTimes(1);
  expect(screen.getByTestId('drive-sheet')).toBeOnTheScreen();

  (drive.chooseMainFolder as jest.Mock).mockResolvedValue('notAFolder');
  await fireEvent.press(screen.getByTestId('drive-folder-row'));
  await fireEvent.press(screen.getByTestId('drive-folder-choose'));
  expect(alert).toHaveBeenCalledWith('Main folder not set', expect.stringContaining('file'));
  expect(screen.getByTestId('drive-folder-choose')).toBeOnTheScreen();
});

it('asks for the newest version when the app cannot open the folder chooser', async () => {
  driveWith({ connected: true, account: 'me@example.com' }, { canChooseFolder: false });
  await open();
  await fireEvent.press(screen.getByTestId('drive-card'));
  expect(screen.getByTestId('drive-folder-old-app')).toBeOnTheScreen();
  expect(screen.queryByTestId('drive-folder-choose')).toBeNull();
});

const openUpload = async () => {
  await fireEvent.press(screen.getByTestId('reel-row-Day 4'));
  await fireEvent.press(screen.getByTestId('reel-upload-button'));
};

it('never uploads by marking a take as best', async () => {
  driveWith(online);
  await open();
  await fireEvent.press(screen.getByTestId('reel-row-Day 4'));
  await fireEvent.press(screen.getByTestId('reel-tab-all'));
  await fireEvent.press(screen.getByTestId('take-1-star'));
  expect(drive.upload).not.toHaveBeenCalled();
});

it('walks through connecting and the main folder before the first upload', async () => {
  driveWith({});
  const view = await open();
  await openUpload();
  await fireEvent.press(screen.getByTestId('drive-connect-button'));
  expect(drive.connect).toHaveBeenCalled();

  driveWith({ connected: true, account: 'me@example.com' });
  await view.rerender(<Page />);
  await fireEvent.press(screen.getByTestId('drive-folder-choose'));
  expect(drive.chooseMainFolder).toHaveBeenCalledTimes(1);

  driveWith(online);
  await view.rerender(<Page />);
  expect(screen.getByTestId('drive-path')).toHaveTextContent('All Reels › Day 4');
  await fireEvent.press(screen.getByTestId('upload-all'));
  expect(drive.upload).toHaveBeenCalledWith([uri(1), uri(2), uri(3)]);
  expect(screen.queryByTestId('upload-sheet')).toBeNull();
});

it('uploads only what is new, or only the best takes', async () => {
  driveWith({ ...online, uploads: { [uri(1)]: { fileId: 'f' } } });
  await open();
  await openUpload();
  expect(screen.getByText('2 takes · 1 already in Drive')).toBeOnTheScreen();
  await fireEvent.press(screen.getByTestId('upload-best'));
  expect(drive.upload).toHaveBeenCalledWith([uri(2)]);
});

it('asks before uploading a finished reel again', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  driveWith({ ...online, uploads: { [uri(1)]: { fileId: 'f' } } });
  await open([take(1)]);
  await openUpload();
  await fireEvent.press(screen.getByTestId('upload-all'));
  expect(drive.upload).not.toHaveBeenCalled();
  await act(async () => alert.mock.calls.at(-1)![2]![1]!.onPress!());
  expect(drive.upload).toHaveBeenCalledWith([uri(1)]);
});

it('uploads the clips that are ticked', async () => {
  driveWith({ ...online, uploads: { [uri(2)]: { fileId: 'f' } } });
  await open([1, 2, 3, 4].map((n) => take(n)));
  await openUpload();
  await fireEvent.press(screen.getByTestId('upload-choose'));
  expect(screen.getByTestId('upload-selected')).toBeDisabled();
  await fireEvent.press(screen.getByTestId('take-4'));
  await fireEvent.press(screen.getByTestId('take-1'));
  expect(screen.getByText('2 selected')).toBeOnTheScreen();
  await fireEvent.press(screen.getByText('Upload 2'));
  expect(drive.upload).toHaveBeenCalledWith([uri(1), uri(4)]);
  expect(screen.queryByTestId('upload-selected')).toBeNull();
});

it('warns when a ticked clip is in Drive already, and can skip it', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  driveWith({ ...online, uploads: { [uri(2)]: { fileId: 'f' } } });
  await open();
  await fireEvent.press(screen.getByTestId('reel-row-Day 4'));
  await fireEvent(screen.getByTestId('take-2'), 'longPress');
  await fireEvent.press(screen.getByTestId('reel-tab-all'));
  await fireEvent.press(screen.getByTestId('take-1'));
  await fireEvent.press(screen.getByTestId('upload-selected'));
  expect(drive.upload).not.toHaveBeenCalled();
  const buttons = alert.mock.calls.at(-1)![2]!;
  await act(async () => buttons.find((button) => button.text === 'Only new takes')!.onPress!());
  expect(drive.upload).toHaveBeenCalledWith([uri(1)]);
});

it('warns about copies also when Drive was only connected on the way', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  const known = { ...online, uploads: { [uri(2)]: { fileId: 'f' } } };
  driveWith({ ...known, connected: false });
  const view = await open();
  await fireEvent.press(screen.getByTestId('reel-row-Day 4'));
  await fireEvent.press(screen.getByTestId('take-2'));
  await fireEvent.press(screen.getByTestId('player-upload'));
  driveWith(known);
  await view.rerender(<Page />);
  await fireEvent.press(screen.getByTestId('upload-chosen'));
  expect(alert).toHaveBeenCalledWith('1 take is already in Drive', expect.any(String), expect.any(Array));
  expect(drive.upload).not.toHaveBeenCalled();
});

it('can switch account or disconnect before choosing a main folder', async () => {
  driveWith({ connected: true, account: 'wrong@example.com' });
  await open();
  await fireEvent.press(screen.getByTestId('drive-card'));
  expect(screen.getByText('wrong@example.com')).toBeOnTheScreen();
  await fireEvent.press(screen.getByTestId('drive-other-account'));
  expect(drive.connect).toHaveBeenCalledTimes(1);
  await fireEvent.press(screen.getByTestId('drive-disconnect-button'));
  expect(drive.disconnect).toHaveBeenCalledTimes(1);
  expect(screen.queryByTestId('drive-setup-sheet')).toBeNull();
});

it('starts choosing with a long press, and back stops choosing', async () => {
  driveWith(online);
  await open();
  await fireEvent.press(screen.getByTestId('reel-row-Day 4'));
  await fireEvent(screen.getByTestId('take-2'), 'longPress');
  expect(screen.getByText('1 selected')).toBeOnTheScreen();
  await fireEvent.press(screen.getByTestId('reel-tab-all'));
  await fireEvent.press(screen.getByTestId('select-all'));
  expect(screen.getByText('3 selected')).toBeOnTheScreen();
  await fireEvent.press(screen.getByText('Clear'));
  expect(screen.getByText('Choose takes')).toBeOnTheScreen();
  await pressBack();
  expect(screen.getByTestId('reel-upload-button')).toBeOnTheScreen();
  expect(drive.upload).not.toHaveBeenCalled();
});

it('keeps the Drive sheet open when the clip in the player finishes', async () => {
  const queued = { waitingCount: 1, status: { phase: 'uploading', assetId: uri(2), progress: 0 } };
  driveWith({ ...online, queue: [uri(2)] }, queued as Partial<UseDriveResult>);
  const view = await open();
  await fireEvent.press(screen.getByTestId('reel-row-Day 4'));
  await fireEvent.press(screen.getByTestId('take-2'));
  await fireEvent.press(screen.getAllByTestId('upload-strip').at(-1)!);
  expect(screen.getByTestId('drive-sheet')).toBeOnTheScreen();
  driveWith({ ...online, uploads: { [uri(2)]: { fileId: 'f' } } });
  await view.rerender(<Page />);
  expect(screen.getByTestId('drive-sheet')).toBeOnTheScreen();
  expect(screen.queryByTestId('upload-strip')).toBeNull();
});

it('uploads one clip from the player', async () => {
  driveWith(online);
  await open();
  await fireEvent.press(screen.getByTestId('reel-row-Day 4'));
  await fireEvent.press(screen.getByTestId('take-2'));
  await fireEvent.press(screen.getByTestId('player-upload'));
  expect(drive.upload).toHaveBeenCalledWith([uri(2)]);
});

it('shows an upload in the reel, and can cancel it', async () => {
  driveWith(
    { ...online, queue: [uri(2)], uploads: { [uri(1)]: { fileId: 'f' } } },
    { waitingCount: 1, status: { phase: 'uploading', assetId: uri(2), progress: 0.5 } },
  );
  await open();
  await fireEvent.press(screen.getByTestId('reel-row-Day 4'));
  await fireEvent.press(screen.getByTestId('reel-tab-all'));
  expect(screen.getByTestId('take-1-done')).toBeOnTheScreen();
  expect(screen.getByTestId('take-2-queued')).toBeOnTheScreen();
  expect(screen.getByText('Uploading 50%')).toBeOnTheScreen();
  expect(screen.getByTestId('upload-bar')).toBeOnTheScreen();
  await fireEvent.press(screen.getByTestId('upload-strip-cancel'));
  expect(drive.cancelUploads).toHaveBeenCalled();
});

const savedTakes = async () =>
  JSON.parse((await AsyncStorage.getItem(REELS_STORAGE_KEY))!).takes.map(
    (saved: { number: number }) => saved.number,
  );

it('deletes the take in the player and goes on with the next one', async () => {
  await open();
  await fireEvent.press(screen.getByTestId('reel-row-Day 4'));
  await fireEvent.press(screen.getByTestId('reel-tab-all'));
  await fireEvent.press(screen.getByTestId('take-2'));
  await fireEvent.press(screen.getByTestId('player-delete'));
  expect(mockDeleteRecordings).toHaveBeenCalledWith([uri(2)]);
  expect(onTakesDeleted).toHaveBeenCalledWith([uri(2)]);
  expect(screen.getByText('Take 1 · Day 4')).toBeOnTheScreen();
  await fireEvent.press(screen.getByTestId('player-delete'));
  // Nothing after it, so the one before.
  expect(screen.getByText('Take 3 · Day 4')).toBeOnTheScreen();
  await fireEvent.press(screen.getByTestId('player-delete'));
  expect(screen.queryByTestId('take-player')).toBeNull();
  expect(screen.getByText('No takes yet')).toBeOnTheScreen();
  expect(await savedTakes()).toEqual([]);
});

it('deletes the ticked takes, also one that is waiting to upload', async () => {
  driveWith({ ...online, queue: [uri(1)] }, { waitingCount: 1 });
  await open();
  await fireEvent.press(screen.getByTestId('reel-row-Day 4'));
  await fireEvent.press(screen.getByTestId('reel-tab-all'));
  await fireEvent(screen.getByTestId('take-1'), 'longPress');
  expect(screen.getByTestId('upload-selected')).toBeDisabled();
  await fireEvent.press(screen.getByTestId('take-3'));
  expect(screen.getByText('Upload 1')).toBeOnTheScreen();
  await fireEvent.press(screen.getByText('Delete 2'));
  expect(mockDeleteRecordings).toHaveBeenCalledWith([uri(3), uri(1)]);
  expect(screen.queryByTestId('delete-selected')).toBeNull();
  expect(await savedTakes()).toEqual([2]);
});

it('deletes all takes of the folder, and only of that folder', async () => {
  await open([take(1), take(2), take(3, { reelId: 'b' })]);
  await fireEvent.press(screen.getByTestId('reel-row-Day 4'));
  await fireEvent(screen.getByTestId('take-1'), 'longPress');
  await fireEvent.press(screen.getByTestId('select-all'));
  await fireEvent.press(screen.getByTestId('delete-selected'));
  expect(mockDeleteRecordings).toHaveBeenCalledWith([uri(2), uri(1)]);
  expect(screen.getByText('No takes yet')).toBeOnTheScreen();
  expect(await savedTakes()).toEqual([3]);
});

it('keeps the takes when the phone is told not to delete them, and says when it failed', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  mockDeleteRecordings.mockResolvedValueOnce({ deleted: [], failed: false });
  await open();
  await fireEvent.press(screen.getByTestId('reel-row-Day 4'));
  await fireEvent(screen.getByTestId('take-2'), 'longPress');
  await fireEvent.press(screen.getByTestId('delete-selected'));
  // Still choosing, with the same take ticked.
  expect(screen.getByText('1 selected')).toBeOnTheScreen();
  expect(alert).not.toHaveBeenCalled();
  expect(onTakesDeleted).not.toHaveBeenCalled();

  mockDeleteRecordings.mockResolvedValueOnce({ deleted: [], failed: true });
  await fireEvent.press(screen.getByTestId('delete-selected'));
  expect(alert).toHaveBeenCalledWith('Could not delete', expect.any(String));
  expect(screen.getByTestId('take-2')).toBeOnTheScreen();
});

it('asks by itself on older phones, which do not', async () => {
  mockSystemAsks = false;
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  await open();
  await fireEvent.press(screen.getByTestId('reel-row-Day 4'));
  await fireEvent.press(screen.getByTestId('take-2'));
  await fireEvent.press(screen.getByTestId('player-delete'));
  expect(mockDeleteRecordings).not.toHaveBeenCalled();
  const [title, , buttons] = alert.mock.calls.at(-1)!;
  expect(title).toBe('Delete 1 take?');
  await act(async () => buttons!.find((button) => button.style === 'destructive')!.onPress!());
  expect(mockDeleteRecordings).toHaveBeenCalledWith([uri(2)]);
});

/** A real finger: down, held past the long press, then up. */
async function hold(testID: string) {
  const touch = { persist: () => {}, nativeEvent: { pageX: 5, pageY: 5, touches: [], timestamp: 0 } };
  await fireEvent(screen.getByTestId(testID), 'responderGrant', touch);
  await act(async () => new Promise((resolve) => setTimeout(resolve, 650)));
  await fireEvent(screen.getByTestId(testID), 'responderRelease', touch);
}

it('ticks a take by holding it, also while choosing', async () => {
  await open();
  await fireEvent.press(screen.getByTestId('reel-row-Day 4'));
  await fireEvent.press(screen.getByTestId('reel-tab-all'));
  await hold('take-1');
  expect(screen.getByText('1 selected')).toBeOnTheScreen();
  await hold('take-2');
  expect(screen.getByText('2 selected')).toBeOnTheScreen();
});
