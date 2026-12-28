import {
  connectAccount,
  EMPTY_DRIVE,
  sanitizeDrive,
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
  UPLOAD_CHUNK_BYTES,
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
        a: { fileId: '1', session: 'https://x' },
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

describe('uploading best takes', () => {
  const SIZE = UPLOAD_CHUNK_BYTES * 2 + 10;
  const take = (n: number, best = true, reelId: string | null = 'a') => ({
    assetId: `v${n}`,
    reelId,
    number: n,
    createdAt: n,
    best,
  });
  const withTakes = (...takes: ReturnType<typeof take>[]): ReelsState => ({
    ...EMPTY_REELS,
    reels: [{ id: 'a', name: 'Day 4', createdAt: 1 }],
    takes,
  });
  const settle = async () => {
    for (let i = 0; i < 60; i += 1) await Promise.resolve();
  };

  function setup(initial: Partial<DriveState> = {}) {
    let state: DriveState = { ...EMPTY_DRIVE, connected: true, account: 'me', ...initial };
    const world = {
      network: 'wifi' as 'wifi' | 'mobile' | 'none',
      missing: new Set<string>(),
      closed: 0,
    };
    const statuses: DriveStatus[] = [];
    let ids = 0;
    let gone: string[] = [];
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
      onGone: (assetIds) => {
        gone = assetIds;
      },
    });
    return {
      uploader,
      api,
      world,
      get state() {
        return state;
      },
      set state(next) {
        state = next;
      },
      get gone() {
        return gone;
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

  it('puts each best take in the folder of its reel', async () => {
    const t = setup();
    t.uploader.setInput(withTakes(take(1), take(2, false), take(3, true, null)), false);
    await settle();
    expect(t.api.findOrCreateFolder.mock.calls.map((call) => call.slice(0, 3))).toEqual([
      ['root', 'Teleprompter Reels', null],
      ['a', 'Day 4', 'folder-root'],
      ['none', 'Not in a reel', 'folder-root'],
    ]);
    expect(t.api.startUpload.mock.calls.map((call: unknown[]) => call.slice(0, 2))).toEqual([
      ['Take 1.mp4', 'folder-a'],
      ['Take 3.mp4', 'folder-none'],
    ]);
    expect(t.api.uploadChunk.mock.calls.slice(0, 3).map((call) => call[1])).toEqual([
      0,
      UPLOAD_CHUNK_BYTES,
      UPLOAD_CHUNK_BYTES * 2,
    ]);
    expect(t.state.uploads).toEqual({ v1: { fileId: 'file-1' }, v3: { fileId: 'file-2' } });
    expect(t.status).toEqual({ phase: 'idle' });
    expect(t.world.closed).toBe(2);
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
      .mockResolvedValueOnce({ offset: UPLOAD_CHUNK_BYTES })
      .mockImplementationOnce((_s, _o, _b, _z, signal) => hang(signal));
    const reels = withTakes(take(1));
    t.uploader.setInput(reels, false);
    await settle();
    t.uploader.setInput(reels, true);
    await settle();
    expect(t.status).toEqual({ phase: 'waiting', reason: 'recording' });
    expect(t.state.uploads.v1).toEqual({ session: 'https://up/1', size: SIZE });

    t.api.uploadChunk.mockClear();
    t.api.uploadStatus.mockResolvedValueOnce({ offset: UPLOAD_CHUNK_BYTES });
    t.uploader.setInput(reels, false);
    await settle();
    expect(t.api.startUpload).toHaveBeenCalledTimes(1);
    expect(t.api.uploadChunk.mock.calls[0][1]).toBe(UPLOAD_CHUNK_BYTES);
    expect(t.state.uploads.v1).toEqual({ fileId: 'file-1' });
  });

  it('notices an upload that had finished, and starts over when it expired', async () => {
    const saved = { uploads: { v1: { session: 'https://up/9', size: SIZE } } };
    const done = setup(saved);
    done.api.uploadStatus.mockResolvedValueOnce({ fileId: 'done' });
    done.uploader.setInput(withTakes(take(1)), false);
    await settle();
    expect(done.state.uploads.v1).toEqual({ fileId: 'done' });
    expect(done.api.uploadChunk).not.toHaveBeenCalled();

    const expired = setup(saved);
    expired.api.uploadStatus.mockRejectedValueOnce(driveErrorFrom(404, ''));
    expired.uploader.setInput(withTakes(take(1)), false);
    await settle();
    expect(expired.state.uploads.v1).toEqual({ fileId: 'file-1' });
  });

  it('drops a take that loses its star and goes on with the next', async () => {
    const t = setup();
    t.api.uploadChunk.mockImplementationOnce((_s, _o, _b, _z, signal) => hang(signal));
    t.uploader.setInput(withTakes(take(1), take(2)), false);
    await settle();
    t.uploader.setInput(withTakes(take(1, false), take(2)), false);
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

  it('renames the folder with the reel', async () => {
    const t = setup({ folders: { a: { id: 'f', name: 'Old' } } });
    t.uploader.setInput(withTakes(), false);
    await settle();
    expect(t.api.rename).toHaveBeenCalledWith('f', 'Day 4', expect.anything());
    expect(t.state.folders.a.name).toBe('Day 4');
  });

  it('stops for a full Drive without trying in a loop, until asked again', async () => {
    const t = setup();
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
    const t = setup();
    t.world.missing.add('v1');
    t.uploader.setInput(withTakes(take(1), take(2)), false);
    await settle();
    expect(t.state.uploads.v2.fileId).toBe('file-1');
    expect(t.status).toEqual({ phase: 'idle' });
    expect(t.gone).toEqual(['v1']);
    // Restored from the bin.
    t.world.missing.clear();
    t.uploader.retry();
    await settle();
    expect(t.state.uploads.v1.fileId).toBe('file-2');
    expect(t.gone).toEqual([]);
  });

  it('does not wait for Wi-Fi for a video that is gone', async () => {
    const t = setup();
    t.world.network = 'mobile';
    t.world.missing.add('v1');
    t.uploader.setInput(withTakes(take(1)), false);
    await settle();
    expect(t.status).toEqual({ phase: 'idle' });
    expect(t.gone).toEqual(['v1']);
  });

  it('skips a video Drive refuses, uploads the rest, and says so', async () => {
    const t = setup();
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
    t.state = connectAccount(t.state, 'other');
    t.uploader.retry();
    await settle();
    expect(t.state.uploads).toEqual({ v1: { fileId: 'file-2' } });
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
