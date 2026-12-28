import type { Reel, ReelsState, Take } from './reels';

/** Suggested name for the main folder, which holds one folder per reel. */
export const MAIN_FOLDER_NAME = 'All Reels';
/** The main folder of the first version, which had no name to choose. */
const OLD_MAIN_FOLDER_NAME = 'Teleprompter Reels';
export const MAIN_FOLDER_MAX_LENGTH = 60;
/** Folder for takes that belong to no reel. */
export const NO_REEL_FOLDER = 'Not in a reel';
const NO_REEL_KEY = 'none';

export interface DriveFolder {
  id: string;
  /** The name the app last gave it. */
  name: string;
}

export interface DriveUpload {
  /** Set once the video is completely in Drive. Kept while it goes up again. */
  fileId?: string;
  /** The main folder that file went into. */
  root?: string;
  /** Google's address for an upload in progress, to carry on where it stopped. */
  session?: string;
  size?: number;
}

/** What the app knows about the files it put in one account's Drive. */
export interface DriveFiles {
  /** The main folder the user made or picked; null until then. */
  rootId: string | null;
  rootName: string;
  /** By reel id, or `none`. */
  folders: Record<string, DriveFolder>;
  /** By gallery id. */
  uploads: Record<string, DriveUpload>;
  /** Gallery ids the user asked to upload, in order. */
  queue: string[];
}

export interface DriveState extends DriveFiles {
  connected: boolean;
  /** Email of the connected (or last connected) account. */
  account: string | null;
  wifiOnly: boolean;
  /** Accounts used before, by email, so going back uploads nothing twice. */
  others: Record<string, DriveFiles>;
}

const NO_FILES: DriveFiles = {
  rootId: null,
  rootName: '',
  folders: {},
  uploads: {},
  queue: [],
};

export const EMPTY_DRIVE: DriveState = {
  connected: false,
  account: null,
  wifiOnly: true,
  others: {},
  ...NO_FILES,
};

export function folderKey(reelId: string | null): string {
  return reelId ?? NO_REEL_KEY;
}

export function folderName(reels: Reel[], reelId: string | null): string {
  return reels.find((reel) => reel.id === reelId)?.name ?? NO_REEL_FOLDER;
}

/**
 * Connects an account. What was uploaded is remembered per account; a new one
 * starts empty, since it has none of the files.
 */
export function connectAccount(state: DriveState, account: string): DriveState {
  if (state.account === account) return { ...state, connected: true };
  const others = { ...state.others };
  if (state.account) {
    // What was still waiting is forgotten: it must not start by itself later.
    const { rootId, rootName, folders, uploads } = state;
    others[state.account] = { rootId, rootName, folders, uploads, queue: [] };
  }
  const files = others[account] ?? NO_FILES;
  delete others[account];
  return { connected: true, account, wifiOnly: state.wifiOnly, others, ...files };
}

/** Takes the user asked to upload that are not in Drive yet, in order. */
export function takesToUpload(drive: DriveFiles, reels: ReelsState): Take[] {
  if (drive.queue.length === 0) return [];
  const byId = new Map(reels.takes.map((take) => [take.assetId, take]));
  return drive.queue.flatMap((id) => byId.get(id) ?? []);
}

export type TakeInDrive = 'done' | 'queued' | 'no';

export function takeInDrive(drive: DriveFiles, assetId: string): TakeInDrive {
  if (drive.queue.includes(assetId)) return 'queued';
  return drive.uploads[assetId]?.fileId ? 'done' : 'no';
}

/** Asks for takes to be uploaded; one that is in Drive already goes up again. */
export function queueUploads(state: DriveState, assetIds: string[]): DriveState {
  const added = assetIds.filter((id) => !state.queue.includes(id));
  return added.length === 0 ? state : { ...state, queue: [...state.queue, ...added] };
}

export function unqueue(state: DriveState, assetId: string): DriveState {
  return { ...state, queue: state.queue.filter((id) => id !== assetId) };
}

/** The video is completely in Drive. */
export function finishUpload(state: DriveState, assetId: string, fileId: string): DriveState {
  const upload = { fileId, ...(state.rootId ? { root: state.rootId } : {}) };
  return setUpload(unqueue(state, assetId), assetId, upload);
}

/** Remembers an upload in progress (null: it has to start over). */
export function setSession(
  state: DriveState,
  assetId: string,
  progress: { session: string; size: number } | null,
): DriveState {
  return setUpload(state, assetId, { ...finished(state.uploads[assetId]), ...progress });
}

/** Only what is known about the file that is completely in Drive. */
function finished(upload: DriveUpload | undefined): DriveUpload {
  if (!upload?.fileId) return {};
  return { fileId: upload.fileId, ...(upload.root ? { root: upload.root } : {}) };
}

/** The main folder was deleted in Drive, and the clips in it went with it. */
export function loseMainFolder(state: DriveState): DriveState {
  const uploads = Object.fromEntries(
    Object.entries(state.uploads).filter(([, upload]) => upload.root !== state.rootId),
  );
  return { ...state, rootId: null, folders: {}, uploads };
}

/**
 * Uses another main folder from now on. Reel folders are made again inside
 * it, and half-finished uploads start over, since they belong to the old one.
 */
export function setMainFolder(state: DriveState, folder: DriveFolder): DriveState {
  const main = { rootId: folder.id, rootName: folder.name };
  if (folder.id === state.rootId) return { ...state, ...main };
  const uploads = Object.fromEntries(
    Object.entries(state.uploads)
      .filter(([, upload]) => upload.fileId)
      .map(([id, upload]) => [id, finished(upload)]),
  );
  return { ...state, ...main, folders: {}, uploads };
}

function setUpload(state: DriveState, assetId: string, upload: DriveUpload): DriveState {
  return { ...state, uploads: { ...state.uploads, [assetId]: upload } };
}

export function setFolder(state: DriveState, key: string, folder: DriveFolder | null): DriveState {
  const folders = { ...state.folders };
  if (folder) folders[key] = folder;
  else delete folders[key];
  return { ...state, folders };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

function sanitizeFiles(raw: Record<string, unknown>): DriveFiles {
  const rootId = text(raw.rootId) ?? null;
  // The first version had one main folder, and did not note it per clip.
  const oldRoot = text(raw.rootName) ? undefined : (rootId ?? undefined);
  const folders: Record<string, DriveFolder> = {};
  for (const [key, value] of Object.entries(isRecord(raw.folders) ? raw.folders : {})) {
    if (!isRecord(value)) continue;
    const id = text(value.id);
    if (id) folders[key] = { id, name: text(value.name) ?? '' };
  }
  const uploads: Record<string, DriveUpload> = {};
  for (const [key, value] of Object.entries(isRecord(raw.uploads) ? raw.uploads : {})) {
    if (!isRecord(value)) continue;
    const fileId = text(value.fileId);
    const session = text(value.session);
    const upload = finished({ fileId, root: text(value.root) ?? oldRoot });
    if (session?.startsWith('https://') && typeof value.size === 'number') {
      Object.assign(upload, { session, size: value.size });
    }
    if (upload.fileId || upload.session) uploads[key] = upload;
  }
  const queue = Array.isArray(raw.queue) ? raw.queue : [];
  return {
    rootId,
    rootName: text(raw.rootName) ?? (rootId ? OLD_MAIN_FOLDER_NAME : ''),
    folders,
    uploads,
    queue: [...new Set(queue.filter((id): id is string => text(id) !== undefined))],
  };
}

/** Turns any stored payload into a valid state, dropping broken entries. */
export function sanitizeDrive(raw: unknown): DriveState {
  if (!isRecord(raw)) return EMPTY_DRIVE;
  const account = text(raw.account) ?? null;
  const others: Record<string, DriveFiles> = {};
  for (const [email, value] of Object.entries(isRecord(raw.others) ? raw.others : {})) {
    if (isRecord(value)) others[email] = sanitizeFiles(value);
  }
  return {
    connected: raw.connected === true && account !== null,
    account,
    wifiOnly: raw.wifiOnly !== false,
    others,
    ...sanitizeFiles(raw),
  };
}
