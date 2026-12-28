import type { NetworkType } from '../../modules/drive-access';
import {
  finishUpload,
  folderKey,
  folderName,
  loseMainFolder,
  setFolder,
  setSession,
  takesToUpload,
  unqueue,
  type DriveState,
} from '../engine/drive';
import { EMPTY_REELS, type ReelsState, type Take } from '../engine/reels';
import { DriveError, type DriveApi } from './driveApi';

/** Google wants multiples of 256 KB; one piece is held in memory at a time. */
export const UPLOAD_CHUNK_BYTES = 4 * 1024 * 1024;

export type DriveStatus =
  | { phase: 'idle' }
  | { phase: 'uploading'; assetId: string; progress: number }
  /** Will carry on by itself. */
  | { phase: 'waiting'; reason: 'wifi' | 'offline' | 'recording' }
  /** Needs the user. */
  | { phase: 'stopped'; reason: 'auth' | 'full' | 'setup' | 'folder' | 'failed' };

export interface TakeFile {
  size: number;
  read(offset: number, length: number): Promise<Uint8Array<ArrayBuffer>>;
  close(): void;
}

export interface DriveUploaderDeps {
  api: Pick<
    DriveApi,
    | 'folderExists'
    | 'findOrCreateFolder'
    | 'rename'
    | 'startUpload'
    | 'uploadStatus'
    | 'uploadChunk'
  >;
  getState: () => DriveState;
  update: (change: (state: DriveState) => DriveState) => void;
  /** Null when the video is no longer in the gallery. */
  openTake: (assetId: string) => Promise<TakeFile | null>;
  network: () => NetworkType;
  onStatus: (status: DriveStatus) => void;
}

/** Thrown to leave the loop when uploading has to wait. */
class Waiting extends Error {
  constructor(readonly reason: 'wifi' | 'offline') {
    super(reason);
  }
}

/**
 * Uploads the takes the user asked for to Drive one at a time, a piece at a time. It can be
 * stopped at any moment (a recording starts, the app closes, Wi-Fi drops) and
 * carries on from the last piece Google received.
 */
export class DriveUploader {
  private reels: ReelsState = EMPTY_REELS;
  private paused = false;
  private running: AbortController | null = null;
  private currentId: string | null = null;
  /** Something changed while running: look again when the run ends. */
  private again = false;
  /** Takes that failed for good, until `retry`. */
  private readonly skipped = new Set<string>();
  private checkedFolders = new Set<string>();
  /** Where the current run uploads to; it ends when the user changes this. */
  private account: string | null = null;
  private rootId: string | null = null;

  constructor(private readonly deps: DriveUploaderDeps) {}

  /** The newest reels, and whether uploading must rest (a take is running). */
  setInput(reels: ReelsState, paused: boolean): void {
    this.reels = reels;
    this.paused = paused;
    this.check();
  }

  /** Looks for work, and drops the current upload if it should not go on. */
  check(): void {
    if (this.running) {
      this.again = true;
      if (!this.mayContinue()) this.running.abort();
      return;
    }
    void this.run();
  }

  /** The user asks to try again, or the app comes back. */
  retry(): void {
    this.skipped.clear();
    this.check();
  }

  stop(): void {
    this.paused = true;
    this.running?.abort();
  }

  private mayContinue(): boolean {
    if (this.paused || !this.deps.getState().connected) return false;
    if (!this.isSameTarget(this.deps.getState())) return false;
    return (
      this.currentId === null || this.wanted().some((take) => take.assetId === this.currentId)
    );
  }

  private wanted(): Take[] {
    return takesToUpload(this.deps.getState(), this.reels);
  }

  private next(): Take | undefined {
    return this.wanted().find((take) => !this.skipped.has(take.assetId));
  }

  private isSameTarget(state: DriveState): boolean {
    return state.account === this.account && state.rootId === this.rootId;
  }

  /** Saves a change, unless the account or main folder changed meanwhile. */
  private update(change: (state: DriveState) => DriveState): void {
    this.deps.update((state) => (this.isSameTarget(state) ? change(state) : state));
  }

  private async run(): Promise<void> {
    const controller = new AbortController();
    this.running = controller;
    this.again = false;
    this.checkedFolders = new Set();
    ({ account: this.account, rootId: this.rootId } = this.deps.getState());
    let status: DriveStatus = { phase: 'idle' };
    try {
      status = await this.work(controller.signal);
    } catch (error) {
      status = this.statusFor(error, controller.signal);
    }
    this.currentId = null;
    this.running = null;
    this.deps.onStatus(status);
    // Only set by a change from outside, so a problem never loops by itself.
    if (this.again) void this.run();
  }

  private statusFor(error: unknown, signal: AbortSignal): DriveStatus {
    if (signal.aborted) return this.restingStatus();
    if (error instanceof Waiting) return { phase: 'waiting', reason: error.reason };
    if (error instanceof DriveError) {
      if (error.kind === 'offline' || error.kind === 'retry') {
        return { phase: 'waiting', reason: 'offline' };
      }
      if (error.kind !== 'invalid' && error.kind !== 'notFound') {
        return { phase: 'stopped', reason: error.kind };
      }
    }
    console.warn('[drive] Upload stopped.', error);
    return { phase: 'stopped', reason: 'failed' };
  }

  private restingStatus(): DriveStatus {
    return this.paused && this.deps.getState().connected && this.next()
      ? { phase: 'waiting', reason: 'recording' }
      : { phase: 'idle' };
  }

  private async work(signal: AbortSignal): Promise<DriveStatus> {
    if (this.paused || !this.deps.getState().connected) return this.restingStatus();
    if (this.renames().length > 0) {
      this.checkNetwork();
      await this.applyRenames(signal);
    }
    for (let take = this.next(); take; take = this.next()) {
      this.currentId = take.assetId;
      try {
        await this.upload(take, signal);
      } catch (error) {
        const passing =
          signal.aborted ||
          error instanceof Waiting ||
          (error instanceof DriveError && error.kind !== 'invalid' && error.kind !== 'notFound');
        if (passing) throw error;
        // Only this video has a problem; the others can still go.
        console.warn('[drive] Could not upload a take.', error);
        this.skipped.add(take.assetId);
      }
      this.currentId = null;
      if (signal.aborted) return this.restingStatus();
    }
    // Skipped takes that are still wanted are worth telling the user about.
    return this.wanted().length > 0 ? { phase: 'stopped', reason: 'failed' } : { phase: 'idle' };
  }

  private checkNetwork(): void {
    const network = this.deps.network();
    if (network === 'none') throw new Waiting('offline');
    if (network !== 'wifi' && this.deps.getState().wifiOnly) throw new Waiting('wifi');
  }

  // ------------------------------------------------------------------ folders

  /** Reels renamed in the app since their folder was made. */
  private renames(): { key: string; id: string; name: string }[] {
    const { folders } = this.deps.getState();
    return this.reels.reels.flatMap((reel) => {
      const folder = folders[reel.id];
      return folder && folder.name !== reel.name
        ? [{ key: reel.id, id: folder.id, name: reel.name }]
        : [];
    });
  }

  private async applyRenames(signal: AbortSignal): Promise<void> {
    for (const { key, id, name } of this.renames()) {
      try {
        await this.deps.api.rename(id, name, signal);
        this.update((state) => setFolder(state, key, { id, name }));
      } catch (error) {
        if (!(error instanceof DriveError) || error.kind !== 'notFound') throw error;
        // Deleted in Drive: made again with the next upload.
        this.update((state) => setFolder(state, key, null));
      }
    }
  }

  /** The folder still exists (checked once per run). */
  private async isUsable(id: string, signal: AbortSignal): Promise<boolean> {
    if (this.checkedFolders.has(id)) return true;
    const exists = await this.deps.api.folderExists(id, signal);
    if (exists) this.checkedFolders.add(id);
    return exists;
  }

  private async rootFolder(signal: AbortSignal): Promise<string> {
    if (this.rootId && (await this.isUsable(this.rootId, signal))) return this.rootId;
    // Deleted in Drive, or never chosen. Only the user knows where to now.
    this.update(loseMainFolder);
    throw new DriveError('folder', 'There is no main folder.');
  }

  private async reelFolder(reelId: string | null, signal: AbortSignal): Promise<string> {
    const key = folderKey(reelId);
    const saved = this.deps.getState().folders[key];
    if (saved && (await this.isUsable(saved.id, signal))) return saved.id;
    const root = await this.rootFolder(signal);
    const name = folderName(this.reels.reels, reelId);
    const found = await this.deps.api.findOrCreateFolder(key, name, root, signal);
    const { id } = found;
    if (found.name !== name) await this.deps.api.rename(id, name, signal);
    this.checkedFolders.add(id);
    this.update((state) => setFolder(state, key, { id, name }));
    return id;
  }

  // ------------------------------------------------------------------ one take

  private async upload(take: Take, signal: AbortSignal): Promise<void> {
    const { assetId } = take;
    const file = await this.deps.openTake(assetId);
    if (!file) {
      // No longer in the gallery: there is nothing to upload.
      this.currentId = null;
      this.update((state) => unqueue(state, assetId));
      return;
    }
    try {
      this.checkNetwork();
      const { size } = file;
      if (size <= 0) throw new DriveError('invalid', 'The video is empty.');
      this.deps.onStatus({ phase: 'uploading', assetId, progress: 0 });

      let session: string | null = null;
      let offset = 0;
      const saved = this.deps.getState().uploads[assetId];
      if (saved?.session && saved.size === size) {
        const resumed = await this.resume(saved.session, size, signal);
        if (resumed && 'fileId' in resumed) return this.finish(assetId, resumed.fileId);
        if (resumed) {
          session = saved.session;
          offset = resumed.offset;
          if (offset >= size) throw new DriveError('retry', 'Drive has not finished the video.');
        }
      }
      if (!session) {
        const folder = await this.reelFolder(take.reelId, signal);
        session = await this.deps.api.startUpload(`Take ${take.number}.mp4`, folder, size, signal);
        const started = { session, size };
        this.update((state) => setSession(state, assetId, started));
      }

      let stuck = 0;
      for (;;) {
        this.checkNetwork();
        this.deps.onStatus({ phase: 'uploading', assetId, progress: offset / size });
        const bytes = await file.read(offset, Math.min(UPLOAD_CHUNK_BYTES, size - offset));
        if (signal.aborted) throw new Error('aborted');
        if (bytes.length === 0) throw new DriveError('invalid', 'The video could not be read.');
        const result = await this.deps.api.uploadChunk(session, offset, bytes, size, signal);
        if ('fileId' in result) return this.finish(assetId, result.fileId);
        stuck = result.offset > offset ? 0 : stuck + 1;
        if (stuck >= 3) throw new DriveError('retry', 'Drive is not accepting the video.');
        offset = result.offset;
        if (offset >= size) throw new DriveError('retry', 'Drive has not finished the video.');
      }
    } catch (error) {
      // Google gave up on this upload: the next try starts a new one.
      if (
        !signal.aborted &&
        error instanceof DriveError &&
        (error.kind === 'invalid' || error.kind === 'notFound')
      ) {
        this.update((state) => setSession(state, assetId, null));
      }
      throw error;
    } finally {
      file.close();
    }
  }

  private async resume(session: string, size: number, signal: AbortSignal) {
    try {
      return await this.deps.api.uploadStatus(session, size, signal);
    } catch (error) {
      const expired =
        error instanceof DriveError && !['offline', 'retry', 'full'].includes(error.kind);
      if (expired && !signal.aborted) return null;
      throw error;
    }
  }

  private finish(assetId: string, fileId: string): void {
    // No longer the current take: leaving the queue must not abort the run.
    this.currentId = null;
    this.update((state) => finishUpload(state, assetId, fileId));
  }
}
