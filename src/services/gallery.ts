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
      await Album.create(GALLERY_ALBUM_NAME, [asset]);
      addedToAlbum = true;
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
