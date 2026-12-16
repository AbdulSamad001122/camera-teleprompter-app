import { File } from 'expo-file-system';
import { Album, Asset, MediaLibrary } from 'expo-media-library';

/** Album that finished recordings are grouped into. */
export const GALLERY_ALBUM_NAME = 'TeleprompterCam';

export interface GallerySaveResult {
  fileName: string;
  /** False when the video reached the gallery but the album step failed. */
  addedToAlbum: boolean;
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

  const existingAlbum = await Album.get(GALLERY_ALBUM_NAME).catch(() => null);
  if (existingAlbum) {
    await Asset.create(uri, existingAlbum);
    addedToAlbum = true;
  } else {
    const asset = await Asset.create(uri);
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

  return { fileName: fileNameFromPath(recordingPath), addedToAlbum };
}
