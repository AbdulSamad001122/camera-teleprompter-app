import {
  connectAccount,
  EMPTY_DRIVE,
  queueUploads,
  loseMainFolder,
  sanitizeDrive,
  setMainFolder,
  takeInDrive,
  takesToUpload,
  type DriveState,
} from '../engine/drive';
import { EMPTY_REELS, type ReelsState } from '../engine/reels';
import {
  DriveApi,
  driveErrorFrom,
  nextOffset,
  REQUEST_TIMEOUT_MS,
  type HttpResponse,
} from '../services/driveApi';
import {
  DriveUploader,
  largestPiece,
  nextPiece,
  UPLOAD_STEP_BYTES,
  type DriveStatus,
  type TakeFile,
} from '../services/driveUploader';

const response = (status: number, body: unknown = {}, headers: Record<string, string> = {}) => ({
  status,
  headers: { get: (name: string) => headers[name.toLowerCase()] ?? null },
  text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
});

describe('saved Drive state', () => {
  it('keeps uploads for the same account and starts empty for another', () => {
    const state: DriveState = {
      ...EMPTY_DRIVE,
      account: 'a',
      wifiOnly: false,
      uploads: { x: { fileId: '1' } },
    };
    expect(connectAccount(state, 'a').uploads).toEqual({ x: { fileId: '1' } });
    const other = connectAccount(state, 'b');
    expect(other).toMatchObject({ connected: true, account: 'b', wifiOnly: false, uploads: {} });
    // Back to the first account, also after a restart: nothing goes up twice.
    const back = connectAccount(sanitizeDrive(JSON.parse(JSON.stringify(other))), 'a');
    expect(back.uploads).toEqual({ x: { fileId: '1' } });
  });

  it('drops broken stored entries', () => {
    expect(sanitizeDrive('nope')).toEqual(EMPTY_DRIVE);
    expect(sanitizeDrive({ connected: true }).connected).toBe(false);
    const state = sanitizeDrive({
      connected: true,
      account: 'a',
      folders: { r: { id: 'f', name: 'Day 4' }, s: { name: 'x' }, t: 4 },
      uploads: {
        a: { fileId: '1', session: 'http://x' },
        b: { session: 'http://x', size: 1 },
        c: { session: 'https://x', size: 1 },
        d: null,
      },
    });
    expect(state.wifiOnly).toBe(true);
    expect(state.folders).toEqual({ r: { id: 'f', name: 'Day 4' } });
    expect(state.uploads).toEqual({ a: { fileId: '1' }, c: { session: 'https://x', size: 1 } });
  });
});

describe('what to upload', () => {
  it('queues each take once, and sends a finished one again only when asked', () => {
    const state = { ...EMPTY_DRIVE, uploads: { a: { fileId: '1' }, b: { session: 's', size: 1 } } };
    const queued = queueUploads(queueUploads(state, ['a', 'b']), ['b', 'c']);
    expect(queued.queue).toEqual(['a', 'b', 'c']);
    // Cancelling must not forget that it is in Drive.
    expect(queued.uploads).toEqual(state.uploads);
    expect(takeInDrive(queued, 'a')).toBe('queued');
    expect(takeInDrive({ ...queued, queue: [] }, 'a')).toBe('done');
  });

  it('starts new reel folders in another main folder, keeping what is uploaded', () => {
    const state: DriveState = {
      ...EMPTY_DRIVE,
      rootId: 'r',
      rootName: 'Old',
      folders: { a: { id: 'f', name: 'Day 4' } },
      uploads: { a: { fileId: '1' }, b: { session: 's', size: 1 } },
      queue: ['b'],
    };
    expect(setMainFolder(state, { id: 'n', name: 'All Reels' })).toMatchObject({
      rootId: 'n',
      rootName: 'All Reels',
      folders: {},
      uploads: { a: { fileId: '1' } },
      queue: ['b'],
    });
    expect(setMainFolder(state, { id: 'r', name: 'New' }).folders).toEqual(state.folders);
  });

  it('forgets only the clips that were in a deleted main folder', () => {
    const state: DriveState = {
      ...EMPTY_DRIVE,
      rootId: 'r',
      uploads: { a: { fileId: '1', root: 'r' }, b: { fileId: '2', root: 'older' } },
    };
    expect(loseMainFolder(state)).toMatchObject({ rootId: null });
    expect(loseMainFolder(state).uploads).toEqual({ b: { fileId: '2', root: 'older' } });
  });

  it('does not start old uploads when an account comes back', () => {
    const state = { ...EMPTY_DRIVE, account: 'a', connected: true, queue: ['x'] };
    expect(connectAccount(connectAccount(state, 'b'), 'a').queue).toEqual([]);
  });

  it('keeps the main folder of the first version', () => {
    expect(sanitizeDrive({
      account: 'a',
      rootId: 'r',
      uploads: { x: { fileId: '1' } },
      queue: ['x', 4, 'x'],
    })).toMatchObject({
      rootName: 'Teleprompter Reels',
      uploads: { x: { fileId: '1', root: 'r' } },
      queue: ['x'],
    });
  });
});

describe('Drive API', () => {
  it.each([
    [401, '', 'auth'],
    [404, '', 'notFound'],
    [410, '', 'notFound'],
    [429, '', 'retry'],
    [503, '', 'retry'],
    [403, 'storageQuotaExceeded', 'full'],
    [403, 'accessNotConfigured', 'setup'],
    [403, 'userRateLimitExceeded', 'retry'],
    [403, 'insufficientPermissions', 'auth'],
    [403, '', 'invalid'],
    [400, '', 'invalid'],
  ])('reads %i %s as %s', (status, body, kind) => {
    expect(driveErrorFrom(status, body).kind).toBe(kind);
  });

  it('reads how much has arrived', () => {
    expect(nextOffset(null)).toBe(0);
    expect(nextOffset('bytes=0-42')).toBe(43);
  });

  const setup = (...answers: (HttpResponse | Error)[]) => {
    const fetch = jest.fn(async () => {
      const answer = answers.shift();
      if (!answer || answer instanceof Error) throw answer ?? new Error('no answer');
      return answer;
    });
    const clearToken = jest.fn(async () => {});
    let count = 0;
    const api = new DriveApi({ fetch, clearToken, getToken: async () => `t${(count += 1)}` });
    const call = (index: number) =>
      (fetch.mock.calls as unknown as [string, { headers: Record<string, string>; body?: string }][])[
        index
      ];
    return { api, clearToken, call };
  };

  it('replaces a refused token once', async () => {
    const good = setup(response(401), response(200, { user: { emailAddress: 'me' } }));
    await expect(good.api.accountEmail()).resolves.toBe('me');
    expect(good.clearToken).toHaveBeenCalledWith('t1');
    expect(good.call(1)[1].headers.Authorization).toBe('Bearer t2');
    const bad = setup(response(401), response(401));
    await expect(bad.api.accountEmail()).rejects.toMatchObject({ kind: 'auth' });
  });

  it('calls a failed request offline', async () => {
    await expect(setup(new Error('x')).api.accountEmail()).rejects.toMatchObject({
      kind: 'offline',
    });
  });

  it('gives up on a connection that never answers, or breaks in the middle', async () => {
    jest.useFakeTimers();
    try {
      const api = new DriveApi({
        fetch: (_url, { signal }) =>
          new Promise((_resolve, reject) =>
            signal?.addEventListener('abort', () => reject(new Error('aborted'))),
          ),
        getToken: async () => 't',
        clearToken: async () => {},
      });
      const failure = expect(api.accountEmail()).rejects.toMatchObject({ kind: 'offline' });
      await jest.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS);
      await failure;
    } finally {
      jest.useRealTimers();
    }
    const broken = { ...response(200), text: () => Promise.reject(new Error('reset')) };
    await expect(setup(broken).api.accountEmail()).rejects.toMatchObject({ kind: 'offline' });
  });

  it('finds the folder it made before, or makes it inside the parent', async () => {
    const found = setup(response(200, { files: [{ id: 'old', name: 'Day 3' }] }));
    await expect(found.api.findOrCreateFolder("o'k", 'Day 4', 'root')).resolves.toEqual({
      id: 'old',
      name: 'Day 3',
    });
    expect(decodeURIComponent(found.call(0)[0])).toContain("value='o\\'k'");
    expect(decodeURIComponent(found.call(0)[0])).toContain("'root' in parents");
    const made = setup(response(200, { files: [] }), response(200, { id: 'new' }));
    await expect(made.api.findOrCreateFolder('r', 'Day 4', 'root')).resolves.toEqual({
      id: 'new',
      name: 'Day 4',
    });
    expect(JSON.parse(made.call(1)[1].body ?? '')).toMatchObject({
      name: 'Day 4',
      parents: ['root'],
      appProperties: { reel: 'r' },
    });
  });

  it('tells a usable folder from what else can be picked', async () => {
    const folder = { id: 'f', name: 'Mine', mimeType: 'application/vnd.google-apps.folder' };
    const pick = (body: object) => setup(response(200, body)).api.pickedItem('f');
    await expect(pick(folder)).resolves.toEqual({
      id: 'f',
      name: 'Mine',
      isFolder: true,
      writable: true,
    });
    await expect(pick({ ...folder, mimeType: 'video/mp4' })).resolves.toMatchObject({
      isFolder: false,
    });
    await expect(
      pick({ ...folder, capabilities: { canAddChildren: false } }),
    ).resolves.toMatchObject({ writable: false });
  });

  it('sees a folder in the bin as gone', async () => {
    await expect(setup(response(200, { trashed: true })).api.folderExists('f')).resolves.toBe(false);
    await expect(setup(response(404)).api.folderExists('f')).resolves.toBe(false);
    await expect(setup(response(200, {})).api.folderExists('f')).resolves.toBe(true);
  });

  it('uploads pieces without sending the login along', async () => {
    const { api, call } = setup(
      response(200, '', { location: 'https://up' }),
      response(308, '', { range: 'bytes=0-9' }),
      response(200, { id: 'file' }),
    );
    await expect(api.startUpload('Take 1.mp4', 'f', 15)).resolves.toBe('https://up');
    await expect(api.uploadChunk('https://up', 0, new Uint8Array(10), 15)).resolves.toEqual({
      offset: 10,
    });
    await expect(api.uploadChunk('https://up', 10, new Uint8Array(5), 15)).resolves.toEqual({
      fileId: 'file',
    });
    expect(call(2)[1].headers['Content-Range']).toBe('bytes 10-14/15');
    expect(call(2)[1].headers.Authorization).toBeUndefined();
  });
});

describe('uploading', () => {
  const SIZE = 5 * 1024 * 1024 + 10;
  const take = (n: number, reelId: string | null = 'a') => ({
    assetId: `v${n}`,
    reelId,
    number: n,
    createdAt: n,
    best: false,
  });
  const withTakes = (...takes: ReturnType<typeof take>[]): ReelsState => ({
    ...EMPTY_REELS,
    reels: [{ id: 'a', name: 'Day 4', createdAt: 1 }],
    takes,
  });
  const settle = async () => {
    for (let i = 0; i < 400; i += 1) await Promise.resolve();
  };

  function setup(initial: Partial<DriveState> = {}) {
    let state: DriveState = { ...EMPTY_DRIVE, connected: true, account: 'me', rootId: 'root', rootName: 'All Reels', queue: ['v1'], ...initial };
    const world = {
      network: 'wifi' as 'wifi' | 'mobile' | 'none',
      missing: new Set<string>(),
      closed: 0,
    };
    const statuses: DriveStatus[] = [];
    let ids = 0;
    const api = {
      folderExists: jest.fn(async () => true),
      findOrCreateFolder: jest.fn(async (tag: string, name: string) => ({ id: `folder-${tag}`, name })),
      rename: jest.fn(async () => {}),
      startUpload: jest.fn(async (): Promise<string> => `https://up/${(ids += 1)}`),
      uploadStatus: jest.fn(
        async (): Promise<{ fileId: string } | { offset: number }> => ({ offset: 0 }),
      ),
      uploadChunk: jest.fn(
        async (
          session: string,
          offset: number,
          bytes: Uint8Array,
          size: number,
          _signal?: AbortSignal,
        ): Promise<{ fileId: string } | { offset: number }> =>
          offset + bytes.length === size
            ? { fileId: `file-${session.slice(-1)}` }
            : { offset: offset + bytes.length },
      ),
    };
    const uploader = new DriveUploader({
      api,
      getState: () => state,
      update: (change) => {
        state = change(state);
      },
      openTake: async (id): Promise<TakeFile | null> =>
        world.missing.has(id)
          ? null
          : {
              size: SIZE,
              read: async (_offset, length) => new Uint8Array(length),
              close: () => {
                world.closed += 1;
              },
            },
      network: () => world.network,
      onStatus: (status) => statuses.push(status),
    });
    return {
      uploader,
      api,
      world,
      statuses,
      get state() {
        return state;
      },
      set state(next) {
        state = next;
      },
      get status() {
        return statuses[statuses.length - 1];
      },
    };
  }

  /** A piece that hangs until it is aborted, like a slow connection. */
  const hang = (signal?: AbortSignal) =>
    new Promise<never>((_resolve, reject) =>
      signal?.addEventListener('abort', () => reject(new Error('aborted'))),
    );

  beforeEach(() => jest.spyOn(console, 'warn').mockImplementation(() => {}));

  it('puts only the takes that were asked for in the folder of their reel', async () => {
    const t = setup({ queue: ['v1', 'v3'] });
    t.uploader.setInput(withTakes(take(1), take(2), take(3, null)), false);
    await settle();
    expect(t.api.findOrCreateFolder.mock.calls.map((call) => call.slice(0, 3))).toEqual([
      ['a', 'Day 4', 'root'],
      ['none', 'Not in a folder', 'root'],
    ]);
    expect(t.api.startUpload.mock.calls.map((call: unknown[]) => call.slice(0, 2))).toEqual([
      ['Take 1.mp4', 'folder-a'],
      ['Take 3.mp4', 'folder-none'],
    ]);
    // Every piece starts where the one before it ended.
    const first = t.api.uploadChunk.mock.calls.filter(([session]) => session === 'https://up/1');
    let sent = 0;
    for (const [, offset, bytes] of first) {
      expect(offset).toBe(sent);
      sent += bytes.length;
    }
    expect(sent).toBe(SIZE);
    expect(t.state.uploads).toEqual({
      v1: { fileId: 'file-1', root: 'root' },
      v3: { fileId: 'file-2', root: 'root' },
    });
    expect(t.status).toEqual({ phase: 'idle' });
    expect(t.state.queue).toEqual([]);
    expect(t.world.closed).toBe(2);
  });

  it('reports small, steady steps, also for a short video', async () => {
    const t = setup();
    t.uploader.setInput(withTakes(take(1)), false);
    await settle();
    const steps = t.statuses.flatMap((status) =>
      status.phase === 'uploading' ? [status.progress] : [],
    );
    expect(steps.length).toBeGreaterThan(8);
    for (let i = 1; i < steps.length; i += 1) {
      expect(steps[i]! - steps[i - 1]!).toBeGreaterThanOrEqual(0);
      expect(steps[i]! - steps[i - 1]!).toBeLessThan(0.12);
    }
    expect(steps.at(-1)).toBeGreaterThan(0.88);
  });

  it('fits the pieces to the connection and the video', () => {
    const MB = 1024 * 1024;
    expect(largestPiece(MB)).toBe(UPLOAD_STEP_BYTES);
    expect(largestPiece(500 * MB)).toBe(4 * MB);
    expect(nextPiece(MB, 100, 500 * MB)).toBe(2 * MB);
    expect(nextPiece(4 * MB, 100, 500 * MB)).toBe(4 * MB);
    expect(nextPiece(MB, 3000, 500 * MB)).toBe(MB);
    expect(nextPiece(3 * UPLOAD_STEP_BYTES, 6000, 500 * MB)).toBe(UPLOAD_STEP_BYTES);
    expect(nextPiece(UPLOAD_STEP_BYTES, 6000, 500 * MB)).toBe(UPLOAD_STEP_BYTES);
  });

  it('does nothing while not connected', async () => {
    const t = setup({ connected: false });
    t.uploader.setInput(withTakes(take(1)), false);
    await settle();
    expect(t.api.startUpload).not.toHaveBeenCalled();
    expect(t.status).toEqual({ phase: 'idle' });
  });

  it('waits for Wi-Fi unless mobile data is allowed', async () => {
    const t = setup();
    t.world.network = 'mobile';
    t.uploader.setInput(withTakes(take(1)), false);
    await settle();
    expect(t.status).toEqual({ phase: 'waiting', reason: 'wifi' });
    expect(t.api.startUpload).not.toHaveBeenCalled();
    t.state = { ...t.state, wifiOnly: false };
    t.uploader.check();
    await settle();
    expect(t.state.uploads.v1.fileId).toBe('file-1');
  });

  it('rests for a recording and carries on where Google stopped', async () => {
    const t = setup();
    t.api.uploadChunk
      .mockResolvedValueOnce({ offset: UPLOAD_STEP_BYTES })
      .mockImplementationOnce((_s, _o, _b, _z, signal) => hang(signal));
    const reels = withTakes(take(1));
    t.uploader.setInput(reels, false);
    await settle();
    t.uploader.setInput(reels, true);
    await settle();
    expect(t.status).toEqual({ phase: 'waiting', reason: 'recording' });
    expect(t.state.uploads.v1).toEqual({ session: 'https://up/1', size: SIZE });

    t.api.uploadChunk.mockClear();
    t.api.uploadStatus.mockResolvedValueOnce({ offset: UPLOAD_STEP_BYTES });
    const before = t.statuses.length;
    t.uploader.setInput(reels, false);
    await settle();
    expect(t.api.startUpload).toHaveBeenCalledTimes(1);
    expect(t.api.uploadChunk.mock.calls[0][1]).toBe(UPLOAD_STEP_BYTES);
    // Shown from where it was, not from 0%.
    expect(t.statuses[before]).toMatchObject({ progress: UPLOAD_STEP_BYTES / SIZE });
    expect(t.state.uploads.v1).toEqual({ fileId: 'file-1', root: 'root' });
  });

  it('notices an upload that had finished, and starts over when it expired', async () => {
    const saved = { uploads: { v1: { session: 'https://up/9', size: SIZE } } };
    const done = setup(saved);
    done.api.uploadStatus.mockResolvedValueOnce({ fileId: 'done' });
    done.uploader.setInput(withTakes(take(1)), false);
    await settle();
    expect(done.state.uploads.v1).toEqual({ fileId: 'done', root: 'root' });
    expect(done.api.uploadChunk).not.toHaveBeenCalled();

    const expired = setup(saved);
    expired.api.uploadStatus.mockRejectedValueOnce(driveErrorFrom(404, ''));
    expired.uploader.setInput(withTakes(take(1)), false);
    await settle();
    expect(expired.state.uploads.v1).toEqual({ fileId: 'file-1', root: 'root' });
  });

  it('drops a cancelled take and goes on with the next', async () => {
    const t = setup({ queue: ['v1', 'v2'] });
    t.api.uploadChunk.mockImplementationOnce((_s, _o, _b, _z, signal) => hang(signal));
    t.uploader.setInput(withTakes(take(1), take(2)), false);
    await settle();
    t.state = { ...t.state, queue: ['v2'] };
    t.uploader.check();
    await settle();
    expect(t.state.uploads.v1.fileId).toBeUndefined();
    expect(t.state.uploads.v2.fileId).toBe('file-2');
    expect(t.status).toEqual({ phase: 'idle' });
  });

  it('makes a folder again that was deleted in Drive', async () => {
    const t = setup({ rootId: 'r', folders: { a: { id: 'gone', name: 'Day 4' } } });
    t.api.folderExists.mockResolvedValueOnce(false);
    t.uploader.setInput(withTakes(take(1)), false);
    await settle();
    expect(t.api.findOrCreateFolder).toHaveBeenCalledWith('a', 'Day 4', 'r', expect.anything());
    expect(t.state.folders.a.id).toBe('folder-a');
  });

  it('asks for a main folder when it is missing or was deleted', async () => {
    const none = setup({ rootId: null });
    none.uploader.setInput(withTakes(take(1)), false);
    await settle();
    expect(none.status).toEqual({ phase: 'stopped', reason: 'folder' });

    const t = setup();
    t.api.folderExists.mockResolvedValue(false);
    t.uploader.setInput(withTakes(take(1)), false);
    await settle();
    expect(t.status).toEqual({ phase: 'stopped', reason: 'folder' });
    expect(t.state).toMatchObject({ rootId: null, queue: ['v1'] });

    t.api.folderExists.mockResolvedValue(true);
    t.state = setMainFolder(t.state, { id: 'new', name: 'New' });
    t.uploader.check();
    await settle();
    expect(t.api.findOrCreateFolder).toHaveBeenCalledWith('a', 'Day 4', 'new', expect.anything());
    expect(t.state.uploads.v1.fileId).toBe('file-1');
  });

  it('starts over in the new place when the main folder changes mid-upload', async () => {
    const t = setup();
    t.api.uploadChunk.mockImplementationOnce((_s, _o, _b, _z, signal) => hang(signal));
    t.uploader.setInput(withTakes(take(1)), false);
    await settle();
    t.state = setMainFolder(t.state, { id: 'new', name: 'New' });
    t.uploader.check();
    await settle();
    expect(t.api.findOrCreateFolder).toHaveBeenLastCalledWith(
      'a',
      'Day 4',
      'new',
      expect.anything(),
    );
    expect(t.state.uploads.v1.fileId).toBe('file-2');
  });

  it('renames the folder with the reel', async () => {
    const t = setup({ folders: { a: { id: 'f', name: 'Old' } } });
    t.uploader.setInput(withTakes(), false);
    await settle();
    expect(t.api.rename).toHaveBeenCalledWith('f', 'Day 4', expect.anything());
    expect(t.state.folders.a.name).toBe('Day 4');
  });

  it('stops for a full Drive without trying in a loop, until asked again', async () => {
    const t = setup({ queue: ['v1', 'v2'] });
    t.api.startUpload.mockRejectedValue(driveErrorFrom(403, 'storageQuotaExceeded'));
    t.uploader.setInput(withTakes(take(1), take(2)), false);
    await settle();
    expect(t.status).toEqual({ phase: 'stopped', reason: 'full' });
    expect(t.api.startUpload).toHaveBeenCalledTimes(1);
    t.uploader.retry();
    await settle();
    expect(t.api.startUpload).toHaveBeenCalledTimes(2);
  });

  it('leaves out a video that is gone, without a warning', async () => {
    const t = setup({ queue: ['v1', 'v2'] });
    t.world.missing.add('v1');
    t.uploader.setInput(withTakes(take(1), take(2)), false);
    await settle();
    expect(t.state.uploads.v2.fileId).toBe('file-1');
    expect(t.status).toEqual({ phase: 'idle' });
    expect(t.state.queue).toEqual([]);
  });

  it('does not wait for Wi-Fi for a video that is gone', async () => {
    const t = setup();
    t.world.network = 'mobile';
    t.world.missing.add('v1');
    t.uploader.setInput(withTakes(take(1)), false);
    await settle();
    expect(t.status).toEqual({ phase: 'idle' });
    expect(t.state.queue).toEqual([]);
  });

  it('skips a video Drive refuses, uploads the rest, and says so', async () => {
    const t = setup({ queue: ['v1', 'v2'] });
    t.api.startUpload.mockRejectedValueOnce(driveErrorFrom(400, ''));
    t.uploader.setInput(withTakes(take(1), take(2)), false);
    await settle();
    expect(t.state.uploads.v2.fileId).toBe('file-1');
    expect(t.status).toEqual({ phase: 'stopped', reason: 'failed' });
  });

  it('never mixes two accounts when another one is connected mid-upload', async () => {
    const t = setup();
    t.api.uploadChunk.mockImplementationOnce((_s, _o, _b, _z, signal) => hang(signal));
    t.uploader.setInput(withTakes(take(1)), false);
    await settle();
    t.state = {
      ...connectAccount(t.state, 'other'),
      rootId: 'theirs',
      queue: ['v1'],
    };
    t.uploader.retry();
    await settle();
    expect(t.state.uploads).toEqual({ v1: { fileId: 'file-2', root: 'theirs' } });
    expect(t.state.others.me.uploads.v1).toEqual({ session: 'https://up/1', size: SIZE });
  });

  it('gives a found folder the name the reel has now', async () => {
    const t = setup({ rootId: 'r' });
    t.api.findOrCreateFolder.mockResolvedValueOnce({ id: 'f', name: 'Old' });
    t.uploader.setInput(withTakes(take(1)), false);
    await settle();
    expect(t.api.rename).toHaveBeenCalledWith('f', 'Day 4', expect.anything());
    expect(t.state.folders.a).toEqual({ id: 'f', name: 'Day 4' });
  });

  it('waits when the connection drops', async () => {
    const t = setup();
    t.api.uploadChunk.mockRejectedValueOnce(driveErrorFrom(503, ''));
    t.uploader.setInput(withTakes(take(1)), false);
    await settle();
    expect(t.status).toEqual({ phase: 'waiting', reason: 'offline' });
    expect(takesToUpload(t.state, withTakes(take(1)))).toHaveLength(1);
    expect(t.state.uploads.v1.session).toBe('https://up/1');
  });
});
