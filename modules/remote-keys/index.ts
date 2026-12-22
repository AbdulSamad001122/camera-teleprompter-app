import { requireOptionalNativeModule } from 'expo-modules-core';

export interface RemoteKeyEvent {
  action: 'down' | 'up';
  keyCode: number;
  /** Android auto-repeat count while a key is held (0 for the first down). */
  repeatCount: number;
  /** When the key moved, ms since boot. Missing in builds before it was added. */
  eventTime?: number;
  /** Android cancelled the key press (e.g. another window took over). */
  canceled?: boolean;
}

interface RemoteKeysNativeModule {
  setEnabled(value: boolean): void;
  addListener(
    eventName: 'onRemoteKey',
    listener: (event: RemoteKeyEvent) => void,
  ): { remove: () => void };
}

/** Null on platforms or builds without the native part (iOS, Expo Go, Jest). */
const native = requireOptionalNativeModule<RemoteKeysNativeModule>('RemoteKeys');

/** True when this build can listen to a Bluetooth remote. */
export const remoteKeysSupported = native != null;

/** Catch remote / volume keys (true) or let them work as usual (false). */
export function setRemoteKeysEnabled(value: boolean): void {
  native?.setEnabled(value);
}

/** Subscribe to remote key-down / key-up events. */
export function addRemoteKeyListener(listener: (event: RemoteKeyEvent) => void): () => void {
  const subscription = native?.addListener('onRemoteKey', listener);
  return () => subscription?.remove();
}
