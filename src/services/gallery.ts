import { File } from 'expo-file-system';
import { Album, Asset, MediaLibrary } from 'expo-media-library';
import { Linking, Platform } from 'react-native';

/** Album that finished recordings are grouped into. */
export const GALLERY_ALBUM_NAME = 'TeleprompterCam';

export interface GallerySaveResult {
  fileName: string;
  /** False when the video reached the gallery but the album step failed. */
  addedToAlbum: boolean;
  /**
   * The gallery item's id: a `content://` URI on Android, a Photos
   * identifier on iOS. Used for the last-recording thumbnail.
   */
  assetId: string | null;
}

/**
 * Convert a native filesystem path (as returned by VisionCamera) into a
 * `file://` URI suitable for the media library.
 */
export function toFileUri(path: string): string {
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(path)) return path;
  const normalized = path.replace(/\\/g, '/');
  return normalized.startsWith('/') ? `file://${normalized}` : `file:///${normalized}`;
}

export function fileNameFromPath(path: string): string {
  const normalized = path.replace(/\\/g, '/');
  const index = normalized.lastIndexOf('/');
  return index >= 0 ? normalized.slice(index + 1) : normalized;
}

/**
 * Copy a finished recording into the system gallery, inside the
 * "TeleprompterCam" album, then delete the temporary recording file.
 *
 * Throws when the video could not be added to the gallery at all (for
 * example when photo access was denied). A failed album step is logged but
 * still treated as saved, because the video is already in the gallery.
 */
export async function saveRecordingToGallery(recordingPath: string): Promise<GallerySaveResult> {
  const permission = await MediaLibrary.requestPermissions(false, ['video']);
  if (!permission.granted) {
    throw new Error('Photo library permission was not granted.');
  }

  const uri = toFileUri(recordingPath);
  let addedToAlbum = false;
  let assetId: string | null = null;

  const existingAlbum = await Album.get(GALLERY_ALBUM_NAME).catch(() => null);
  if (existingAlbum) {
    const asset = await Asset.create(uri, existingAlbum);
    assetId = asset?.id ?? null;
    addedToAlbum = true;
  } else {
    const asset = await Asset.create(uri);
    assetId = asset?.id ?? null;
    try {
      const album = await Album.create(GALLERY_ALBUM_NAME, [asset]);
      addedToAlbum = true;
      if (Platform.OS === 'android' && Number(Platform.Version) < 30) {
        assetId = await movedAssetId(album, assetId);
      }
    } catch (error) {
      console.warn('[gallery] Video saved, but the album could not be created.', error);
    }
  }

  // Remove the temporary file only after the library copy exists.
  try {
    new File(uri).delete();
  } catch (error) {
    console.warn('[gallery] Could not remove the temporary recording.', error);
  }

  return { fileName: fileNameFromPath(recordingPath), addedToAlbum, assetId };
}

/**
 * Before Android 11, making the album moves the video and gives it a new id;
 * `asset.id` keeps the old one. The album was just made for this one video.
 */
async function movedAssetId(album: Album, previousId: string | null): Promise<string | null> {
  try {
    const [moved] = await album.getAssets();
    return moved?.id ?? previousId;
  } catch (error) {
    console.warn('[gallery] Could not look up the moved video.', error);
    return previousId;
  }
}

/**
 * Delete a recording that should never reach the gallery (a restarted take).
 * Failures are logged, not thrown: the file is only temporary.
 */
export function discardRecordingFile(recordingPath: string): void {
  try {
    new File(toFileUri(recordingPath)).delete();
  } catch (error) {
    console.warn('[gallery] Could not remove the discarded recording.', error);
  }
}

/** True when the id can be shown and opened directly (an Android media URI). */
export function isContentUri(assetId: string | null | undefined): assetId is string {
  return typeof assetId === 'string' && assetId.startsWith('content://');
}

/**
 * Open a saved recording in the phone's gallery / video player. On Android
 * the media `content://` URI opens straight in the gallery app; iOS cannot
 * deep-link to one item, so it opens the Photos app. Returns false if nothing
 * could be opened.
 */
export async function openRecordingInGallery(assetId: string | null): Promise<boolean> {
  try {
    if (Platform.OS === 'android' && isContentUri(assetId)) {
      await Linking.openURL(assetId);
      return true;
    }
    if (Platform.OS === 'ios') {
      await Linking.openURL('photos-redirect://');
      return true;
    }
  } catch (error) {
    console.warn('[gallery] Could not open the recording.', error);
  }
  return false;
}

export interface RecordingCheck {
  /**
   * True only when the video is certainly gone from the gallery (deleted, or
   * in the phone's bin). Any other problem leaves it false, so a take is never
   * hidden because of a passing error or missing gallery access.
   */
  missing: boolean;
  /** Length in seconds, when known. */
  duration: number | null;
}

/** expo-media-library's answers for an item that no longer exists. */
const MISSING_CODES = ['ERR_ASSET_PROPERTY_NOT_FOUND', 'ERR_ASSET_NOT_FOUND'];

/** Android renames a video in the bin to `.trashed-<expiry>-<name>`. */
const IN_BIN = /\/\.trashed-[^/]*$/;

/**
 * Android also answers "not found" for videos the app may not see, such as
 * takes from before a reinstall, so that only counts with full access.
 */
async function hasFullVideoAccess(): Promise<boolean> {
  try {
    return (await MediaLibrary.getPermissions(false, ['video'])).accessPrivileges === 'all';
  } catch {
    return false;
  }
}

function isMissingError(error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === 'string' && MISSING_CODES.includes(code);
}

/** Looks a saved take up in the gallery. Never throws. */
export async function checkRecording(assetId: string): Promise<RecordingCheck> {
  let asset: Asset;
  try {
    asset = new Asset(assetId);
    await asset.getFilename();
  } catch (error) {
    return { missing: isMissingError(error) && (await hasFullVideoAccess()), duration: null };
  }
  if (Platform.OS === 'android') {
    const path = await asset.getUri().catch(() => '');
    if (IN_BIN.test(path)) return { missing: true, duration: null };
  }
  try {
    const duration = await asset.getDuration();
    if (duration === null || !Number.isFinite(duration)) return { missing: false, duration: null };
    // Android hands back the gallery's own milliseconds, iOS seconds.
    return { missing: false, duration: Platform.OS === 'android' ? duration / 1000 : duration };
  } catch {
    return { missing: false, duration: null };
  }
}

/** Before Android 11 nothing but the app itself asks before deleting. */
export const systemAsksBeforeDeleting = Platform.OS !== 'android' || Number(Platform.Version) >= 30;

export interface DeleteRecordingsResult {
  /** The videos that are gone now. */
  deleted: string[];
  /** Something went wrong, other than the user saying no. */
  failed: boolean;
}

/**
 * Permanently delete saved videos from the phone. From Android 11 the phone
 * shows its own question first, one for all of them. Never throws.
 */
export async function deleteRecordings(assetIds: string[]): Promise<DeleteRecordingsResult> {
  let declined = false;
  try {
    await Asset.delete(assetIds.map((id) => new Asset(id)));
    // Older Android versions do not report a video that could not be deleted.
    if (systemAsksBeforeDeleting) return { deleted: assetIds, failed: false };
  } catch (error) {
    declined = (error as { code?: unknown } | null)?.code === 'ERR_PERMISSIONS';
    if (!declined) console.warn('[gallery] Could not delete the recordings.', error);
  }
  const checks = await Promise.all(assetIds.map(checkRecording));
  const deleted = assetIds.filter((_, index) => checks[index]!.missing);
  return { deleted, failed: !declined && deleted.length < assetIds.length };
}
