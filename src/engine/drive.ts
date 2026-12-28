import type { Reel, ReelsState, Take } from './reels';

/** The folder in My Drive that holds one folder per reel. */
export const DRIVE_ROOT_NAME = 'Teleprompter Reels';
/** Folder for best takes that belong to no reel. */
export const NO_REEL_FOLDER = 'Not in a reel';
const NO_REEL_KEY = 'none';

export interface DriveFolder {
  id: string;
  /** The name the app last gave it. */
  name: string;
}

export interface DriveUpload {
  /** Set once the video is completely in Drive. */
  fileId?: string;
  /** Google's address for an upload in progress, to carry on where it stopped. */
  session?: string;
  size?: number;
}

/** What the app knows about the files it put in one account's Drive. */
export interface DriveFiles {
  rootId: string | null;
  /** By reel id, or `none`. */
  folders: Record<string, DriveFolder>;
  /** By gallery id. */
  uploads: Record<string, DriveUpload>;
}

export interface DriveState extends DriveFiles {
  connected: boolean;
  /** Email of the connected (or last connected) account. */
  account: string | null;
  wifiOnly: boolean;
  /** Accounts used before, by email, so going back uploads nothing twice. */
  others: Record<string, DriveFiles>;
}

const NO_FILES: DriveFiles = { rootId: null, folders: {}, uploads: {} };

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
    const { rootId, folders, uploads } = state;
    others[state.account] = { rootId, folders, uploads };
  }
  const files = others[account] ?? NO_FILES;
  delete others[account];
  return { connected: true, account, wifiOnly: state.wifiOnly, others, ...files };
}

/** Best takes that are not in Drive yet, oldest first. */
export function takesToUpload(drive: DriveState, reels: ReelsState): Take[] {
  return reels.takes.filter((take) => take.best && !drive.uploads[take.assetId]?.fileId);
}

export function setUpload(state: DriveState, assetId: string, upload: DriveUpload): DriveState {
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
    if (fileId) uploads[key] = { fileId };
    else if (session?.startsWith('https://') && typeof value.size === 'number') {
      uploads[key] = { session, size: value.size };
    }
  }
  return { rootId: text(raw.rootId) ?? null, folders, uploads };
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
