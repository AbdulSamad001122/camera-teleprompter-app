import { fetch as expoFetch } from 'expo/fetch';
import { File, FileMode } from 'expo-file-system';
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';

import { driveAccess } from '../../modules/drive-access';
import { connectAccount, takesToUpload, type DriveState } from '../engine/drive';
import type { ReelsState } from '../engine/reels';
import { DriveApi, DriveError, type HttpFetch } from '../services/driveApi';
import { DriveStore } from '../services/driveStorage';
import { DriveUploader, type DriveStatus, type TakeFile } from '../services/driveUploader';
import { checkRecording } from '../services/gallery';

/** How often a waiting upload looks for Wi-Fi again while the app is open. */
export const DRIVE_RECHECK_MS = 20_000;

export type ConnectResult = 'connected' | 'cancelled' | 'offline' | 'setup' | 'failed';

export interface UseDriveResult {
  /** False in app builds made before Drive was added. */
  supported: boolean;
  state: DriveState;
  status: DriveStatus;
  /** Best takes that still have to be uploaded. */
  waitingCount: number;
  connecting: boolean;
  connect: () => Promise<ConnectResult>;
  /** Stops uploading. Nothing in Drive is removed. */
  disconnect: () => void;
  setWifiOnly: (wifiOnly: boolean) => void;
  retry: () => void;
}

const httpFetch: HttpFetch = (url, init) => expoFetch(url, init);

function codeOf(error: unknown): string {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === 'string' ? code : '';
}

/** Turns a sign-in failure into the reason the uploader understands. */
function signInError(error: unknown): DriveError {
  const code = codeOf(error);
  const message = error instanceof Error ? error.message : 'Google sign-in failed.';
  if (code === 'ERR_DRIVE_OFFLINE') return new DriveError('offline', message);
  if (code === 'ERR_DRIVE_SETUP') return new DriveError('setup', message);
  if (code === 'ERR_DRIVE_RETRY') return new DriveError('retry', message);
  return new DriveError('auth', message);
}

async function openTake(assetId: string): Promise<TakeFile | null> {
  if ((await checkRecording(assetId)).missing) return null;
  const handle = new File(assetId).open(FileMode.ReadOnly);
  return {
    size: handle.size ?? 0,
    read: (offset, length) => {
      handle.offset = offset;
      return handle.readBytes(length);
    },
    close: () => handle.close(),
  };
}

/**
 * The Google Drive connection, and the upload of best takes in the
 * background of the open app. `busy` rests it while a take is recorded.
 */
export function useDrive(reels: ReelsState, busy: boolean, appIsActive: boolean): UseDriveResult {
  const [store] = useState(() => new DriveStore());
  const state = useSyncExternalStore(store.subscribe, store.get);
  const [status, setStatus] = useState<DriveStatus>({ phase: 'idle' });
  const [gone, setGone] = useState<string[]>([]);
  const [connecting, setConnecting] = useState(false);

  const [uploader] = useState(() => {
    const api = new DriveApi({
      fetch: httpFetch,
      getToken: async () => {
        const email = store.get().account;
        if (!driveAccess || !email) throw new DriveError('auth', 'Not connected.');
        let token: string | null;
        try {
          token = await driveAccess.getToken(email);
        } catch (error) {
          throw signInError(error);
        }
        if (!token) throw new DriveError('auth', 'Drive access has to be allowed again.');
        return token;
      },
      clearToken: async (token) => driveAccess?.clearToken(token),
    });
    return new DriveUploader({
      api,
      getState: store.get,
      update: store.update,
      openTake,
      network: () => driveAccess?.networkType() ?? 'none',
      onStatus: setStatus,
      onGone: setGone,
    });
  });

  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    let cancelled = false;
    void store.load().then(() => {
      if (!cancelled) setLoaded(true);
    });
    return () => {
      cancelled = true;
    };
  }, [store]);

  useEffect(() => {
    if (loaded && driveAccess) uploader.setInput(reels, busy);
  }, [loaded, uploader, reels, busy, state.connected, state.wifiOnly]);
  useEffect(() => () => uploader.stop(), [uploader]);

  // Coming back to the app is a fresh chance for everything that failed.
  useEffect(() => {
    if (loaded && driveAccess && appIsActive) uploader.retry();
  }, [loaded, uploader, appIsActive]);

  const waiting = status.phase === 'waiting' && status.reason !== 'recording';
  useEffect(() => {
    if (!waiting || !appIsActive) return;
    const timer = setInterval(() => uploader.check(), DRIVE_RECHECK_MS);
    return () => clearInterval(timer);
  }, [waiting, appIsActive, uploader]);

  const connect = useCallback(async (): Promise<ConnectResult> => {
    if (!driveAccess) return 'failed';
    setConnecting(true);
    try {
      const token = await driveAccess.connect();
      const email = await new DriveApi({
        fetch: httpFetch,
        getToken: async () => token,
        clearToken: async () => {},
      }).accountEmail();
      store.update((current) => connectAccount(current, email));
      uploader.retry();
      return 'connected';
    } catch (error) {
      console.warn('[drive] Could not connect.', error);
      if (codeOf(error) === 'ERR_DRIVE_CANCELLED' || codeOf(error) === 'ERR_DRIVE_DENIED') {
        return 'cancelled';
      }
      if (codeOf(error) === 'ERR_DRIVE_RETRY') return 'failed';
      const { kind } = error instanceof DriveError ? error : signInError(error);
      if (kind === 'offline' || kind === 'retry') return 'offline';
      return kind === 'setup' ? 'setup' : 'failed';
    } finally {
      setConnecting(false);
    }
  }, [store, uploader]);

  const disconnect = useCallback(
    () => store.update((current) => ({ ...current, connected: false })),
    [store],
  );
  const setWifiOnly = useCallback(
    (wifiOnly: boolean) => store.update((current) => ({ ...current, wifiOnly })),
    [store],
  );
  const retry = useCallback(() => uploader.retry(), [uploader]);
  const waitingCount = useMemo(
    () => takesToUpload(state, reels).filter((take) => !gone.includes(take.assetId)).length,
    [state, reels, gone],
  );

  return {
    supported: driveAccess !== null,
    state,
    status,
    waitingCount,
    connecting,
    connect,
    disconnect,
    setWifiOnly,
    retry,
  };
}
