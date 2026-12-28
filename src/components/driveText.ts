import { Alert } from 'react-native';

import type { ConnectResult, FolderResult, UseDriveResult } from '../hooks/useDrive';
import type { DriveStatus } from '../services/driveUploader';

const PROBLEMS: Record<Extract<DriveStatus, { phase: 'stopped' }>['reason'], string> = {
  auth: 'Connect again to keep uploading',
  full: 'Your Google Drive is full',
  setup: 'Google setup is not finished',
  folder: 'Choose your main folder again',
  failed: 'Some takes could not be uploaded',
};

const SETUP_MESSAGE =
  'The Google Cloud setup for this app is not finished yet. New setups can take a few minutes to start working.';
const OFFLINE_MESSAGE = 'Check your internet connection and try again.';

const CONNECT_MESSAGES: Record<Exclude<ConnectResult, 'connected' | 'cancelled'>, string> = {
  offline: OFFLINE_MESSAGE,
  setup: SETUP_MESSAGE,
  failed:
    'Google sign-in did not work. If you just did the Google Cloud setup, wait a few minutes and try again.',
};

const FOLDER_MESSAGES: Record<Exclude<FolderResult, 'done' | 'cancelled'>, string> = {
  nothing:
    'No folder was chosen. If your new folder was not in the list, it may be in another Google account: make it in the account shown here, or tap “Use another account”. If Google showed no folders at all, update Google Play services and try again.',
  notAFolder: 'That was a file. Please choose a folder.',
  notWritable: 'You cannot add files to that folder. Please choose another one.',
  offline: OFFLINE_MESSAGE,
  setup: SETUP_MESSAGE,
  auth: 'Google needs you to sign in again. Tap “Use another account” and choose your account.',
  failed: 'Something went wrong with Google Drive. Please try again.',
};

export function takeCount(count: number): string {
  return `${count} ${count === 1 ? 'take' : 'takes'}`;
}

/** Tells the user why connecting failed; says nothing when they cancelled. */
export function alertConnect(result: ConnectResult): void {
  if (result === 'connected' || result === 'cancelled') return;
  Alert.alert('Could not connect Google Drive', CONNECT_MESSAGES[result]);
}

export function alertFolder(result: FolderResult): void {
  if (result === 'done' || result === 'cancelled') return;
  Alert.alert('Main folder not set', FOLDER_MESSAGES[result]);
}

export function alertOldApp(): void {
  Alert.alert(
    'Install the newest version',
    'This version of the app was built before Google Drive was added.',
  );
}

/** One short line about what Drive is doing right now. */
export function describeDrive(drive: UseDriveResult): { text: string; problem: boolean } {
  const { status, waitingCount, state } = drive;
  if (!drive.supported) return { text: 'Needs the newest version of the app', problem: false };
  if (drive.connecting) return { text: 'Connecting…', problem: false };
  if (!state.connected) return { text: 'Save your takes to your own Drive', problem: false };
  if (waitingCount === 0) {
    return state.rootId
      ? { text: `Main folder: ${state.rootName}`, problem: false }
      : { text: 'Choose your main folder', problem: false };
  }
  if (status.phase === 'stopped') return { text: PROBLEMS[status.reason], problem: true };
  if (status.phase === 'uploading') {
    const more = waitingCount > 1 ? ` · ${waitingCount - 1} more` : '';
    // Finding the folder and opening the upload comes before the first byte.
    const text =
      status.progress > 0 ? `Uploading ${Math.floor(status.progress * 100)}%` : 'Starting upload';
    return { text: `${text}${more}`, problem: false };
  }
  if (status.phase === 'waiting' && status.reason === 'wifi') {
    return { text: `${takeCount(waitingCount)} waiting for Wi-Fi`, problem: false };
  }
  if (status.phase === 'waiting' && status.reason === 'offline') {
    return { text: `${takeCount(waitingCount)} waiting for internet`, problem: false };
  }
  return { text: `${takeCount(waitingCount)} waiting to upload`, problem: false };
}
