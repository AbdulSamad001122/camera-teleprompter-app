import { File } from 'expo-file-system';

import { Platform } from 'react-native';

import {
  checkRecording,
  deleteRecordings,
  fileNameFromPath,
  GALLERY_ALBUM_NAME,
  isContentUri,
  saveRecordingToGallery,
  toFileUri,
} from '../services/gallery';

const mockDelete = jest.fn();
const mockRequestPermissions = jest.fn();
const mockAlbumGet = jest.fn();
const mockAlbumCreate = jest.fn();
const mockAssetCreate = jest.fn();
const mockAssetDelete = jest.fn();
const mockGetFilename = jest.fn();
const mockGetDuration = jest.fn();
const mockGetUri = jest.fn();
const mockGetPermissions = jest.fn();

jest.mock('expo-file-system', () => ({
  File: jest.fn().mockImplementation(() => ({
    delete: (...args: unknown[]) => mockDelete(...args),
  })),
}));

jest.mock('expo-media-library', () => ({
  Album: {
    get: (...args: unknown[]) => mockAlbumGet(...args),
    create: (...args: unknown[]) => mockAlbumCreate(...args),
  },
  Asset: class {
    static create(...args: unknown[]): unknown {
      return mockAssetCreate(...args);
    }
    static delete(...args: unknown[]): unknown {
      return mockAssetDelete(...args);
    }
    getFilename = () => mockGetFilename();
    getDuration = () => mockGetDuration();
    getUri = () => mockGetUri();
  },
  MediaLibrary: {
    requestPermissions: (...args: unknown[]) => mockRequestPermissions(...args),
    getPermissions: (...args: unknown[]) => mockGetPermissions(...args),
  },
}));

const RECORDING_PATH = '/data/user/0/app/cache/recording-123.mp4';
const RECORDING_URI = `file://${RECORDING_PATH}`;

describe('toFileUri', () => {
  it('prefixes absolute POSIX paths', () => {
    expect(toFileUri('/tmp/video.mp4')).toBe('file:///tmp/video.mp4');
  });

  it('normalises Windows-style separators', () => {
    expect(toFileUri('C:\\Users\\me\\video.mp4')).toBe('file:///C:/Users/me/video.mp4');
    expect(toFileUri('relative/video.mp4')).toBe('file:///relative/video.mp4');
  });

  it('leaves existing URIs untouched', () => {
    expect(toFileUri('file:///tmp/video.mp4')).toBe('file:///tmp/video.mp4');
    expect(toFileUri('content://media/external/video/1')).toBe('content://media/external/video/1');
  });
});

describe('fileNameFromPath', () => {
  it('extracts the final path segment', () => {
    expect(fileNameFromPath('/a/b/c/video.mp4')).toBe('video.mp4');
    expect(fileNameFromPath('C:\\videos\\clip.mov')).toBe('clip.mov');
    expect(fileNameFromPath('video.mp4')).toBe('video.mp4');
  });
});

describe('saveRecordingToGallery', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    mockRequestPermissions.mockResolvedValue({ granted: true });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('creates the asset inside the existing TeleprompterCam album and removes the temp file', async () => {
    const album = { id: 'album-1' };
    const asset = { id: 'asset-1' };
    mockAlbumGet.mockResolvedValue(album);
    mockAssetCreate.mockResolvedValue(asset);

    const result = await saveRecordingToGallery(RECORDING_PATH);

    expect(mockRequestPermissions).toHaveBeenCalledWith(false, ['video']);
    expect(mockAlbumGet).toHaveBeenCalledWith(GALLERY_ALBUM_NAME);
    expect(mockAssetCreate).toHaveBeenCalledWith(RECORDING_URI, album);
    expect(mockAlbumCreate).not.toHaveBeenCalled();
    expect(result).toEqual({ fileName: 'recording-123.mp4', addedToAlbum: true, assetId: 'asset-1' });

    expect(File).toHaveBeenCalledWith(RECORDING_URI);
    expect(mockDelete).toHaveBeenCalledTimes(1);
  });

  it('creates the album when it does not exist yet', async () => {
    const asset = { id: 'asset-1' };
    mockAlbumGet.mockResolvedValue(null);
    mockAssetCreate.mockResolvedValue(asset);
    mockAlbumCreate.mockResolvedValue({ id: 'album-new' });

    const result = await saveRecordingToGallery(RECORDING_PATH);

    expect(mockAssetCreate).toHaveBeenCalledWith(RECORDING_URI);
    expect(mockAlbumCreate).toHaveBeenCalledWith(GALLERY_ALBUM_NAME, [asset]);
    expect(result).toEqual({ fileName: 'recording-123.mp4', addedToAlbum: true, assetId: 'asset-1' });
    expect(mockDelete).toHaveBeenCalledTimes(1);
  });

  it('remembers the new id when an older Android moves the video into the album', async () => {
    const { OS, Version } = Platform;
    const set = (os: string, version: unknown) => {
      const plain = { configurable: true, writable: true };
      Object.defineProperty(Platform, 'OS', { ...plain, value: os });
      Object.defineProperty(Platform, 'Version', { ...plain, value: version });
    };
    mockAlbumGet.mockResolvedValue(null);
    mockAssetCreate.mockResolvedValue({ id: 'old' });
    const getAssets = jest.fn().mockResolvedValue([{ id: 'moved' }]);
    mockAlbumCreate.mockResolvedValue({ getAssets });
    set('android', 29);
    expect((await saveRecordingToGallery(RECORDING_PATH)).assetId).toBe('moved');
    set('android', 34);
    expect((await saveRecordingToGallery(RECORDING_PATH)).assetId).toBe('old');
    expect(getAssets).toHaveBeenCalledTimes(1);
    set(OS, Version);
  });

  it('still counts the video as saved when creating the album fails', async () => {
    const asset = { id: 'asset-1' };
    mockAlbumGet.mockResolvedValue(null);
    mockAssetCreate.mockResolvedValue(asset);
    mockAlbumCreate.mockRejectedValue(new Error('album not supported'));

    const result = await saveRecordingToGallery(RECORDING_PATH);

    expect(result).toEqual(
      expect.objectContaining({ fileName: 'recording-123.mp4', addedToAlbum: false }),
    );
    expect(mockDelete).toHaveBeenCalledTimes(1);
  });

  it('treats a failing album lookup like a missing album', async () => {
    const asset = { id: 'asset-1' };
    mockAlbumGet.mockRejectedValue(new Error('lookup failed'));
    mockAssetCreate.mockResolvedValue(asset);
    mockAlbumCreate.mockResolvedValue({ id: 'album-new' });

    await expect(saveRecordingToGallery(RECORDING_PATH)).resolves.toEqual(
      expect.objectContaining({ fileName: 'recording-123.mp4', addedToAlbum: true }),
    );
    expect(mockAssetCreate).toHaveBeenCalledWith(RECORDING_URI);
  });

  it('rejects without touching the library when photo permission is denied', async () => {
    mockRequestPermissions.mockResolvedValue({ granted: false });

    await expect(saveRecordingToGallery(RECORDING_PATH)).rejects.toThrow(/permission/i);

    expect(mockAlbumGet).not.toHaveBeenCalled();
    expect(mockAssetCreate).not.toHaveBeenCalled();
    expect(mockDelete).not.toHaveBeenCalled();
  });

  it('propagates asset creation failures and keeps the temporary file', async () => {
    mockAlbumGet.mockResolvedValue({ id: 'album-1' });
    mockAssetCreate.mockRejectedValue(new Error('unsupported format'));

    await expect(saveRecordingToGallery(RECORDING_PATH)).rejects.toThrow('unsupported format');
    expect(mockDelete).not.toHaveBeenCalled();
  });

  it('does not fail the save when deleting the temp file fails', async () => {
    mockAlbumGet.mockResolvedValue({ id: 'album-1' });
    mockAssetCreate.mockResolvedValue({ id: 'asset-1' });
    mockDelete.mockImplementationOnce(() => {
      throw new Error('file busy');
    });

    await expect(saveRecordingToGallery(RECORDING_PATH)).resolves.toEqual(
      expect.objectContaining({ fileName: 'recording-123.mp4', addedToAlbum: true }),
    );
  });
});

describe('opening a recording', () => {
  it('recognises Android media URIs', () => {
    expect(isContentUri('content://media/external/video/media/1')).toBe(true);
    expect(isContentUri('ph://ABC')).toBe(false);
    expect(isContentUri(null)).toBe(false);
  });
});

describe('checkRecording', () => {
  const ID = 'content://media/external/video/media/7';
  const withCode = (code: string) => Object.assign(new Error(code), { code });

  it('reports the length in seconds (Android answers in milliseconds)', async () => {
    const original = Platform.OS;
    Platform.OS = 'android';
    mockGetFilename.mockResolvedValue('take.mp4');
    mockGetUri.mockRejectedValue(new Error('no path'));
    mockGetDuration.mockResolvedValue(42_500);
    expect(await checkRecording(ID)).toEqual({ missing: false, duration: 42.5 });
    mockGetDuration.mockResolvedValue(null);
    expect(await checkRecording(ID)).toEqual({ missing: false, duration: null });
    Platform.OS = original;
  });

  it('treats a video in the phone\'s bin as missing', async () => {
    const original = Platform.OS;
    Platform.OS = 'android';
    mockGetFilename.mockResolvedValue('take.mp4');
    mockGetDuration.mockResolvedValue(1000);
    mockGetUri.mockResolvedValue('file:///storage/DCIM/TeleprompterCam/.trashed-1799-take.mp4');
    expect((await checkRecording(ID)).missing).toBe(true);
    mockGetUri.mockResolvedValue('file:///storage/DCIM/TeleprompterCam/take.mp4');
    expect((await checkRecording(ID)).missing).toBe(false);
    Platform.OS = original;
  });

  it('keeps a take it may simply not be allowed to see', async () => {
    mockGetFilename.mockRejectedValue(withCode('ERR_ASSET_PROPERTY_NOT_FOUND'));
    mockGetPermissions.mockResolvedValue({ accessPrivileges: 'limited' });
    expect((await checkRecording(ID)).missing).toBe(false);
    mockGetPermissions.mockRejectedValue(new Error('unavailable'));
    expect((await checkRecording(ID)).missing).toBe(false);
  });

  it('calls a video missing only when the gallery says so', async () => {
    mockGetPermissions.mockResolvedValue({ accessPrivileges: 'all' });
    mockGetFilename.mockRejectedValueOnce(withCode('ERR_ASSET_PROPERTY_NOT_FOUND'));
    expect(await checkRecording(ID)).toEqual({ missing: true, duration: null });
    mockGetFilename.mockRejectedValueOnce(withCode('ERR_PERMISSION'));
    expect(await checkRecording(ID)).toEqual({ missing: false, duration: null });
  });
});

describe('deleteRecordings', () => {
  const ids = ['content://a', 'content://b'];
  const gone = Object.assign(new Error('gone'), { code: 'ERR_ASSET_NOT_FOUND' });

  beforeEach(() => {
    mockAssetDelete.mockReset();
    mockGetPermissions.mockResolvedValue({ accessPrivileges: 'all' });
    jest.spyOn(console, 'warn').mockImplementation(() => {});
  });

  it('deletes all videos with one question', async () => {
    mockAssetDelete.mockResolvedValue(undefined);
    expect(await deleteRecordings(ids)).toEqual({ deleted: ids, failed: false });
    expect(mockAssetDelete).toHaveBeenCalledTimes(1);
    expect(mockAssetDelete.mock.calls[0][0]).toHaveLength(2);
  });

  it('keeps everything when the user says no', async () => {
    mockAssetDelete.mockRejectedValue(Object.assign(new Error('no'), { code: 'ERR_PERMISSIONS' }));
    mockGetFilename.mockResolvedValue('v.mp4');
    mockGetUri.mockResolvedValue('file:///v.mp4');
    mockGetDuration.mockResolvedValue(1);
    expect(await deleteRecordings(ids)).toEqual({ deleted: [], failed: false });
  });

  it('reports a failure, but counts videos that are gone anyway', async () => {
    mockAssetDelete.mockRejectedValue(new Error('broken'));
    mockGetFilename.mockRejectedValueOnce(gone).mockResolvedValue('v.mp4');
    expect(await deleteRecordings(ids)).toEqual({ deleted: ['content://a'], failed: true });
  });
});
