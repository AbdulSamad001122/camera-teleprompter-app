import AsyncStorage from '@react-native-async-storage/async-storage';

import { EMPTY_REELS, sanitizeReels, type ReelsState } from '../engine/reels';

export const REELS_STORAGE_KEY = 'teleprompter.reels.v1';
/** Unreadable data is set aside here instead of being overwritten. */
export const REELS_BACKUP_KEY = 'teleprompter.reels.v1.unreadable';

export interface LoadedReels {
  state: ReelsState;
  /**
   * False when the phone could not read the saved list this time. Saving then
   * would replace a good list with an empty one, so nothing is written.
   */
  canSave: boolean;
}

/** Load the saved reels. Never throws. */
export async function loadReels(): Promise<LoadedReels> {
  let raw: string | null;
  try {
    raw = await AsyncStorage.getItem(REELS_STORAGE_KEY);
  } catch (error) {
    console.warn('[reels] Could not read the saved reels.', error);
    return { state: EMPTY_REELS, canSave: false };
  }
  if (!raw) return { state: EMPTY_REELS, canSave: true };
  try {
    return { state: sanitizeReels(JSON.parse(raw) as unknown), canSave: true };
  } catch (error) {
    console.warn('[reels] The saved reels are damaged; starting a new list.', error);
    try {
      await AsyncStorage.setItem(REELS_BACKUP_KEY, raw);
    } catch {
      return { state: EMPTY_REELS, canSave: false };
    }
    return { state: EMPTY_REELS, canSave: true };
  }
}

/** Persist the reels. Storage failures are logged and otherwise ignored. */
export async function saveReels(state: ReelsState): Promise<void> {
  try {
    await AsyncStorage.setItem(REELS_STORAGE_KEY, JSON.stringify(state));
  } catch (error) {
    console.warn('[reels] Could not save the reels.', error);
  }
}
