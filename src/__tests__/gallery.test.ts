import { File } from 'expo-file-system';

import {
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
  Asset: {
    create: (...args: unknown[]) => mockAssetCreate(...args),
  },
  MediaLibrary: {
    requestPermissions: (...args: unknown[]) => mockRequestPermissions(...args),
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
