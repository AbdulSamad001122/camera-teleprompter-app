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
    if (init.method === 'GET') return answer(200, { files: [] });
    return answer(200, { id: 'folder' });
  });
});

it('connects, uploads the best takes and remembers it', async () => {
  mockAccess.connect.mockResolvedValue('first');
  const { result } = await renderHook(() => useDrive(reels, false, true));
  await act(async () => {});
  expect(result.current.waitingCount).toBe(1);
  expect(mockFetch).not.toHaveBeenCalled();

  await act(async () => {
    await expect(result.current.connect()).resolves.toBe('connected');
  });
  await waitFor(() => expect(result.current.waitingCount).toBe(0));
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
    JSON.stringify({ ...EMPTY_DRIVE, connected: true, account: 'me@example.com' }),
  );
  const { result } = await renderHook(() => useDrive(reels, false, true));
  await waitFor(() =>
    expect(result.current.status).toEqual({ phase: 'stopped', reason: 'auth' }),
  );
});
