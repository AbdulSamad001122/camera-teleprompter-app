/**
 * The few Google Drive calls the app needs. Works with the `drive.file`
 * scope, so it only ever sees files and folders the app created or the user
 * picked for it.
 */

const API = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&supportsAllDrives=true&fields=id';
const FOLDER_TYPE = 'application/vnd.google-apps.folder';

/** A dead connection never answers by itself; these end the wait. */
export const REQUEST_TIMEOUT_MS = 45_000;
/** For one piece of video, also on a slow connection. */
export const CHUNK_TIMEOUT_MS = 5 * 60_000;

export type DriveErrorKind =
  /** The user has to connect again. */
  | 'auth'
  | 'offline'
  /** The Drive is full. */
  | 'full'
  /** The Google Cloud project is not set up (yet). */
  | 'setup'
  | 'notFound'
  /** The main folder is gone: the user has to choose one. */
  | 'folder'
  /** Busy or a passing server problem. */
  | 'retry'
  | 'invalid';

export class DriveError extends Error {
  readonly kind: DriveErrorKind;
  constructor(kind: DriveErrorKind, message: string) {
    super(message);
    this.name = 'DriveError';
    this.kind = kind;
  }
}

export interface HttpResponse {
  status: number;
  headers: { get(name: string): string | null };
  text(): Promise<string>;
}

interface Answer {
  status: number;
  headers: HttpResponse['headers'];
  body: string;
}

export interface PickedItem extends FoundFolder {
  isFolder: boolean;
  /** The user may put files into it. */
  writable: boolean;
}

export interface FoundFolder {
  id: string;
  name: string;
}

export type HttpFetch = (
  url: string,
  init: {
    method: string;
    headers: Record<string, string>;
    body?: string | Uint8Array<ArrayBuffer>;
    signal?: AbortSignal;
  },
) => Promise<HttpResponse>;

export interface DriveApiDeps {
  fetch: HttpFetch;
  /** Rejects with a DriveError when there is no usable login. */
  getToken: () => Promise<string>;
  clearToken: (token: string) => Promise<void>;
}

/** Reads Google's error body to tell a full Drive from a missing setup. */
export function driveErrorFrom(status: number, body: string): DriveError {
  const message = `Drive answered ${status}: ${body.slice(0, 300)}`;
  if (status === 401) return new DriveError('auth', message);
  if (status === 404 || status === 410) return new DriveError('notFound', message);
  if (status === 429 || status >= 500) return new DriveError('retry', message);
  if (status === 403) {
    if (/storageQuotaExceeded/i.test(body)) return new DriveError('full', message);
    if (/accessNotConfigured|SERVICE_DISABLED/i.test(body)) return new DriveError('setup', message);
    if (/rateLimitExceeded/i.test(body)) return new DriveError('retry', message);
    if (/insufficientPermissions|SCOPE_INSUFFICIENT/i.test(body)) {
      return new DriveError('auth', message);
    }
  }
  return new DriveError('invalid', message);
}

/** The next byte Google expects, from a 308 answer's `Range: bytes=0-42`. */
export function nextOffset(range: string | null): number {
  const match = range ? /bytes=0-(\d+)/i.exec(range) : null;
  return match ? Number(match[1]) + 1 : 0;
}

export type UploadProgress = { fileId: string } | { offset: number };

export class DriveApi {
  constructor(private readonly deps: DriveApiDeps) {}

  /** Email of the account behind the current login. */
  async accountEmail(): Promise<string> {
    const about = (await this.json('GET', `${API}/about?fields=user(emailAddress)`)) as {
      user?: { emailAddress?: string };
    };
    const email = about.user?.emailAddress;
    if (!email) throw new DriveError('invalid', 'Drive did not name the account.');
    return email;
  }

  /** What the user picked in Google's chooser. */
  async pickedItem(id: string): Promise<PickedItem> {
    const fields = 'id,name,mimeType,trashed,capabilities(canAddChildren)';
    const url = `${API}/files/${encodeURIComponent(id)}?supportsAllDrives=true&fields=${fields}`;
    const item = (await this.json('GET', url)) as {
      id: string;
      name: string;
      mimeType?: string;
      trashed?: boolean;
      capabilities?: { canAddChildren?: boolean };
    };
    return {
      id: item.id,
      name: item.name,
      isFolder: item.mimeType === FOLDER_TYPE,
      writable: item.trashed !== true && item.capabilities?.canAddChildren !== false,
    };
  }

  /** False when the folder was deleted or moved to Drive's bin. */
  async folderExists(id: string, signal?: AbortSignal): Promise<boolean> {
    try {
      const url = `${API}/files/${encodeURIComponent(id)}?supportsAllDrives=true&fields=trashed`;
      const folder = (await this.json('GET', url, undefined, signal)) as { trashed?: boolean };
      return folder.trashed !== true;
    } catch (error) {
      if (error instanceof DriveError && error.kind === 'notFound') return false;
      throw error;
    }
  }

  /**
   * Finds the folder the app made for `tag`, or makes it. Inside a parent it
   * may still have an older name; without one (My Drive) the name must match.
   */
  async findOrCreateFolder(
    tag: string,
    name: string,
    parentId: string | null,
    signal?: AbortSignal,
  ): Promise<FoundFolder> {
    const quote = (text: string) => `'${text.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
    const query =
      `appProperties has { key='reel' and value=${quote(tag)} }` +
      (parentId ? ` and ${quote(parentId)} in parents` : ` and name=${quote(name)}`) +
      ` and mimeType='${FOLDER_TYPE}' and trashed=false`;
    const url = `${API}/files?supportsAllDrives=true&includeItemsFromAllDrives=true&pageSize=1&orderBy=createdTime&fields=files(id,name)&q=${encodeURIComponent(query)}`;
    const found = (await this.json('GET', url, undefined, signal)) as { files?: FoundFolder[] };
    if (found.files?.[0]) return found.files[0];
    const created = (await this.json(
      'POST',
      `${API}/files?supportsAllDrives=true&fields=id`,
      {
        name,
        mimeType: FOLDER_TYPE,
        appProperties: { reel: tag },
        ...(parentId ? { parents: [parentId] } : {}),
      },
      signal,
    )) as { id: string };
    return { id: created.id, name };
  }

  async rename(id: string, name: string, signal?: AbortSignal): Promise<void> {
    await this.json('PATCH', `${API}/files/${encodeURIComponent(id)}?supportsAllDrives=true&fields=id`, { name }, signal);
  }

  /** Starts an upload; returns the address its bytes go to (valid a week). */
  async startUpload(
    name: string,
    parentId: string,
    size: number,
    signal?: AbortSignal,
  ): Promise<string> {
    const response = await this.authorized(
      'POST',
      UPLOAD,
      { name, parents: [parentId], mimeType: 'video/mp4' },
      signal,
      { 'X-Upload-Content-Type': 'video/mp4', 'X-Upload-Content-Length': String(size) },
    );
    const session = response.headers.get('location');
    if (!session) throw new DriveError('invalid', 'Drive gave no upload address.');
    return session;
  }

  /** Asks how much of an earlier upload has arrived. */
  uploadStatus(session: string, size: number, signal?: AbortSignal): Promise<UploadProgress> {
    return this.put(session, `bytes */${size}`, new Uint8Array(0), signal);
  }

  uploadChunk(
    session: string,
    offset: number,
    bytes: Uint8Array<ArrayBuffer>,
    size: number,
    signal?: AbortSignal,
  ): Promise<UploadProgress> {
    const range = `bytes ${offset}-${offset + bytes.length - 1}/${size}`;
    return this.put(session, range, bytes, signal);
  }

  /** The upload address is its own permission, so no login is sent along. */
  private async put(
    session: string,
    range: string,
    body: Uint8Array<ArrayBuffer>,
    signal?: AbortSignal,
  ): Promise<UploadProgress> {
    const headers = { 'Content-Range': range, 'Content-Type': 'video/mp4' };
    const response = await this.send(
      session,
      { method: 'PUT', headers, body, signal },
      body.length > 0 ? CHUNK_TIMEOUT_MS : REQUEST_TIMEOUT_MS,
    );
    if (response.status === 308) return { offset: nextOffset(response.headers.get('range')) };
    if (response.status !== 200 && response.status !== 201) {
      throw driveErrorFrom(response.status, response.body);
    }
    const fileId = (JSON.parse(response.body) as { id?: string }).id;
    if (!fileId) throw new DriveError('invalid', 'Drive did not name the uploaded file.');
    return { fileId };
  }

  private async json(
    method: string,
    url: string,
    body?: object,
    signal?: AbortSignal,
  ): Promise<unknown> {
    const response = await this.authorized(method, url, body, signal);
    return JSON.parse(response.body) as unknown;
  }

  private async authorized(
    method: string,
    url: string,
    body?: object,
    signal?: AbortSignal,
    extraHeaders: Record<string, string> = {},
  ): Promise<Answer> {
    for (let attempt = 0; ; attempt += 1) {
      const token = await this.deps.getToken();
      const response = await this.send(url, {
        method,
        headers: {
          Authorization: `Bearer ${token}`,
          ...(body ? { 'Content-Type': 'application/json; charset=UTF-8' } : {}),
          ...extraHeaders,
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
        signal,
      });
      if (response.status >= 200 && response.status < 300) return response;
      // An expired token is replaced once; a second refusal is final.
      if (response.status === 401 && attempt === 0) {
        await this.deps.clearToken(token);
        continue;
      }
      throw driveErrorFrom(response.status, response.body);
    }
  }

  /** One request with its whole answer; anything that breaks it is `offline`. */
  private async send(
    url: string,
    init: Parameters<HttpFetch>[1],
    timeoutMs = REQUEST_TIMEOUT_MS,
  ): Promise<Answer> {
    const { signal } = init;
    if (signal?.aborted) throw new Error('aborted');
    const request = new AbortController();
    const abort = () => request.abort();
    signal?.addEventListener('abort', abort);
    const timer = setTimeout(abort, timeoutMs);
    try {
      const response = await this.deps.fetch(url, { ...init, signal: request.signal });
      const { status, headers } = response;
      return { status, headers, body: await response.text() };
    } catch (error) {
      if (signal?.aborted) throw error;
      throw new DriveError('offline', error instanceof Error ? error.message : 'No connection.');
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
    }
  }
}
