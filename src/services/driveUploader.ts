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

/** Google wants pieces in multiples of this. */
export const UPLOAD_STEP_BYTES = 256 * 1024;
/** One piece is held in memory at a time. */
const MAX_PIECE_BYTES = 4 * 1024 * 1024;
const FIRST_PIECE_BYTES = 512 * 1024;
/** The progress moves once per piece: at least this many pieces per video. */
const MIN_PIECES = 16;
// Well above the fixed delay of a request, which larger pieces make up for.
const FAST_PIECE_MS = 2000;
const SLOW_PIECE_MS = 5000;

/** The largest piece for a video of this size. */
export function largestPiece(size: number): number {
  const steps = Math.ceil(size / MIN_PIECES / UPLOAD_STEP_BYTES);
  return Math.min(Math.max(steps, 1) * UPLOAD_STEP_BYTES, MAX_PIECE_BYTES);
}

/** Larger pieces on a fast connection, smaller on a slow one. */
export function nextPiece(piece: number, tookMs: number, size: number): number {
  const wanted = tookMs < FAST_PIECE_MS ? piece * 2 : tookMs > SLOW_PIECE_MS ? piece / 2 : piece;
  const whole = Math.floor(wanted / UPLOAD_STEP_BYTES) * UPLOAD_STEP_BYTES;
  return Math.min(Math.max(whole, UPLOAD_STEP_BYTES), largestPiece(size));
}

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
  /** How far each unfinished upload got, to show while Google is asked. */
  private readonly offsets = new Map<string, number>();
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

      let session: string | null = null;
      let offset = 0;
      const saved = this.deps.getState().uploads[assetId];
      const resumable = saved?.session !== undefined && saved.size === size;
      const known = resumable ? (this.offsets.get(assetId) ?? 0) : 0;
      this.deps.onStatus({ phase: 'uploading', assetId, progress: known / size });
      if (saved?.session && resumable) {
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
      let piece = Math.min(FIRST_PIECE_BYTES, largestPiece(size));
      for (;;) {
        this.checkNetwork();
        this.offsets.set(assetId, offset);
        this.deps.onStatus({ phase: 'uploading', assetId, progress: offset / size });
        const bytes = await file.read(offset, Math.min(piece, size - offset));
        if (signal.aborted) throw new Error('aborted');
        if (bytes.length === 0) throw new DriveError('invalid', 'The video could not be read.');
        const sentAt = Date.now();
        const result = await this.deps.api.uploadChunk(session, offset, bytes, size, signal);
        piece = nextPiece(piece, Date.now() - sentAt, size);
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
        this.offsets.delete(assetId);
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
    this.offsets.delete(assetId);
    this.update((state) => finishUpload(state, assetId, fileId));
  }
}
