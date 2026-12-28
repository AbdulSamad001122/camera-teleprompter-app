import AsyncStorage from '@react-native-async-storage/async-storage';

import { EMPTY_DRIVE, sanitizeDrive, type DriveState } from '../engine/drive';

export const DRIVE_STORAGE_KEY = 'teleprompter.drive.v1';

/** Load the Drive connection. Never throws; null when it could not be read. */
export async function loadDrive(): Promise<DriveState | null> {
  try {
    const raw = await AsyncStorage.getItem(DRIVE_STORAGE_KEY);
    return raw ? sanitizeDrive(JSON.parse(raw) as unknown) : EMPTY_DRIVE;
  } catch (error) {
    console.warn('[drive] Could not read the saved connection.', error);
    return error instanceof SyntaxError ? EMPTY_DRIVE : null;
  }
}

export async function saveDrive(state: DriveState): Promise<void> {
  try {
    await AsyncStorage.setItem(DRIVE_STORAGE_KEY, JSON.stringify(state));
  } catch (error) {
    console.warn('[drive] Could not save the connection.', error);
  }
}

/** The Drive state, shared by the screen and the uploader and saved on change. */
export class DriveStore {
  private state = EMPTY_DRIVE;
  /** Off until reading worked, so a failed read never wipes what is stored. */
  private canSave = false;
  private writes: Promise<void> = Promise.resolve();
  private readonly listeners = new Set<() => void>();

  readonly get = (): DriveState => this.state;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  readonly update = (change: (current: DriveState) => DriveState): void => {
    const next = change(this.state);
    this.set(next);
    if (this.canSave) this.writes = this.writes.then(() => saveDrive(next));
  };

  async load(): Promise<void> {
    const saved = await loadDrive();
    this.canSave = saved !== null;
    if (saved) this.set(saved);
  }

  private set(next: DriveState): void {
    this.state = next;
    this.listeners.forEach((listener) => listener());
  }
}
