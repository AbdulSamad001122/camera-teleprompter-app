import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, renderHook, waitFor } from '@testing-library/react-native';

import { EMPTY_DRIVE } from '../engine/drive';
import { EMPTY_REELS } from '../engine/reels';
import { useDrive } from '../hooks/useDrive';
import { DRIVE_STORAGE_KEY } from '../services/driveStorage';

const mockAccess = {
  connect: jest.fn(),
  getToken: jest.fn(),
  clearToken: jest.fn(async () => {}),
  networkType: jest.fn(() => 'wifi'),
  pickFolder: jest.fn(),
};
jest.mock('../../modules/drive-access', () => ({
  get driveAccess() {
    return mockAccess;
  },
}));
const mockFetch = jest.fn();
jest.mock('expo/fetch', () => ({ fetch: (...args: unknown[]) => mockFetch(...args) }));
const mockClose = jest.fn();
jest.mock('expo-file-system', () => ({
  FileMode: { ReadOnly: 'r' },
  File: class {
    open() {
      return {
        size: 5,
        offset: 0,
        readBytes: async (n: number) => new Uint8Array(n),
        close: mockClose,
      };
    }
  },
}));
jest.mock('../services/gallery', () => ({ checkRecording: async () => ({ missing: false }) }));

const answer = (status: number, body: object, headers: Record<string, string> = {}) => ({
  status,
  headers: { get: (name: string) => headers[name] ?? null },
  text: async () => JSON.stringify(body),
});

const reels = {
  ...EMPTY_REELS,
  reels: [{ id: 'a', name: 'Day 4', createdAt: 1 }],
  takes: [{ assetId: 'content://1', reelId: 'a', number: 1, createdAt: 1, best: true }],
};
const stored = async () =>
  JSON.parse((await AsyncStorage.getItem(DRIVE_STORAGE_KEY)) ?? 'null') as unknown;

beforeEach(async () => {
  jest.clearAllMocks();
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  await AsyncStorage.clear();
  mockAccess.getToken.mockResolvedValue('token');
  mockFetch.mockImplementation(async (url: string, init: { method: string }) => {
    if (url.includes('/about')) return answer(200, { user: { emailAddress: 'me@example.com' } });
    if (init.method === 'PUT') return answer(200, { id: 'file' });
    if (url.includes('uploadType')) return answer(200, {}, { location: 'https://up' });
    if (url.includes('/files/main?')) {
      const mimeType = 'application/vnd.google-apps.folder';
      return answer(200, { id: 'main', name: 'All Reel', mimeType });
    }
    if (init.method === 'GET') return answer(200, { files: [] });
    return answer(200, { id: 'folder' });
  });
});

it('connects, uploads only what is asked for, and remembers it', async () => {
  mockAccess.connect.mockResolvedValue('first');
  const { result } = await renderHook(() => useDrive(reels, false, true));
  await act(async () => {});

  await act(async () => {
    await expect(result.current.connect()).resolves.toBe('connected');
  });
  const putsBefore = mockFetch.mock.calls.filter(([, init]) => init.method === 'PUT').length;
  expect(putsBefore).toBe(0);
  mockAccess.pickFolder.mockResolvedValue(['main']);
  await act(async () => {
    await expect(result.current.chooseMainFolder()).resolves.toBe('done');
  });
  expect(result.current.state).toMatchObject({ rootId: 'main', rootName: 'All Reel' });
  expect(result.current.waitingCount).toBe(0);
  await act(async () => result.current.upload(['content://1']));
  await waitFor(() =>
    expect(result.current.state.uploads).toEqual({
      'content://1': { fileId: 'file', root: 'main' },
    }),
  );
  expect(result.current.waitingCount).toBe(0);
  expect(result.current.state.account).toBe('me@example.com');
  expect(mockAccess.getToken).toHaveBeenCalledWith('me@example.com');
  expect(mockClose).toHaveBeenCalled();
  await waitFor(async () =>
    expect(await stored()).toMatchObject({
      connected: true,
      uploads: { 'content://1': { fileId: 'file' } },
    }),
  );

  await act(async () => result.current.disconnect());
  expect(result.current.state).toMatchObject({ connected: false, account: 'me@example.com' });
});

it.each([
  ['ERR_DRIVE_CANCELLED', 'cancelled'],
  ['ERR_DRIVE_DENIED', 'cancelled'],
  ['ERR_DRIVE_OFFLINE', 'offline'],
  ['ERR_DRIVE_SETUP', 'setup'],
  ['ERR_DRIVE_RETRY', 'failed'],
  ['ERR_DRIVE', 'failed'],
])('reports %s as %s', async (code, outcome) => {
  mockAccess.connect.mockRejectedValue(Object.assign(new Error('x'), { code }));
  const { result } = await renderHook(() => useDrive(reels, false, true));
  await act(async () => {
    await expect(result.current.connect()).resolves.toBe(outcome);
  });
  expect(result.current.state.connected).toBe(false);
  expect(result.current.connecting).toBe(false);
});

it('asks to connect again when Google wants a new login', async () => {
  mockAccess.getToken.mockResolvedValue(null);
  await AsyncStorage.setItem(
    DRIVE_STORAGE_KEY,
    JSON.stringify({
      ...EMPTY_DRIVE,
      connected: true,
      account: 'me@example.com',
      rootId: 'r',
      queue: ['content://1'],
    }),
  );
  const { result } = await renderHook(() => useDrive(reels, false, true));
  await waitFor(() =>
    expect(result.current.status).toEqual({ phase: 'stopped', reason: 'auth' }),
  );
});

describe('choosing an existing folder', () => {
  const FOLDER = 'application/vnd.google-apps.folder';
  const choose = async (item: object) => {
    await AsyncStorage.setItem(
      DRIVE_STORAGE_KEY,
      JSON.stringify({ ...EMPTY_DRIVE, connected: true, account: 'me@example.com' }),
    );
    mockFetch.mockResolvedValue(answer(200, item));
    const { result } = await renderHook(() => useDrive(reels, false, true));
    await waitFor(() => expect(result.current.state.connected).toBe(true));
    let outcome = '';
    await act(async () => {
      outcome = await result.current.chooseMainFolder();
    });
    return { outcome, state: result.current.state };
  };

  it('uses the folder the user picked', async () => {
    mockAccess.pickFolder.mockResolvedValue(['mine']);
    const { outcome, state } = await choose({ id: 'mine', name: 'Videos', mimeType: FOLDER });
    expect(mockAccess.pickFolder).toHaveBeenCalledWith('me@example.com');
    expect(outcome).toBe('done');
    expect(state).toMatchObject({ rootId: 'mine', rootName: 'Videos' });
  });

  it('refuses a file, and keeps quiet about a cancel', async () => {
    mockAccess.pickFolder.mockResolvedValue(['x']);
    expect((await choose({ id: 'x', name: 'a.mp4', mimeType: 'video/mp4' })).outcome).toBe(
      'notAFolder',
    );
    mockAccess.pickFolder.mockResolvedValue([]);
    expect((await choose({})).outcome).toBe('nothing');
    mockAccess.pickFolder.mockRejectedValue(
      Object.assign(new Error('x'), { code: 'ERR_DRIVE_CANCELLED' }),
    );
    const { outcome, state } = await choose({});
    expect(outcome).toBe('cancelled');
    expect(state.rootId).toBeNull();
  });
});
