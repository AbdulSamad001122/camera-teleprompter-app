import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, renderHook, waitFor } from '@testing-library/react-native';

import { useReels } from '../hooks/useReels';
import { REELS_STORAGE_KEY } from '../services/reelsStorage';

const stored = async () =>
  JSON.parse((await AsyncStorage.getItem(REELS_STORAGE_KEY)) ?? 'null') as {
    reels: { name: string }[];
    takes: { assetId: string; best: boolean }[];
  } | null;

beforeEach(async () => {
  await AsyncStorage.clear();
});

it('saves each change right away', async () => {
  const { result } = await renderHook(() => useReels());
  await act(async () => {});
  await act(async () => {
    result.current.createReel('Day 4');
    result.current.addTake('v1');
    result.current.setTakeBest('v1', true);
  });
  await waitFor(async () => expect((await stored())?.takes[0]?.best).toBe(true));
  expect((await stored())?.reels.map((reel) => reel.name)).toEqual(['Day 4']);
});

it('adds a take that finishes before the saved list has been read', async () => {
  await AsyncStorage.setItem(
    REELS_STORAGE_KEY,
    JSON.stringify({
      reels: [{ id: 'a', name: 'Day 4', createdAt: 1 }],
      takes: [{ assetId: 'v1', reelId: 'a', number: 1, createdAt: 1, best: true }],
      currentReelId: 'a',
    }),
  );
  let release: () => void = () => {};
  const real = (AsyncStorage.getItem as jest.Mock).getMockImplementation()!;
  (AsyncStorage.getItem as jest.Mock).mockImplementationOnce(async (key: string) => {
    await new Promise<void>((resolve) => (release = resolve));
    return real(key);
  });
  const { result } = await renderHook(() => useReels());
  await act(async () => result.current.addTake('v2'));
  expect(result.current.state.takes).toEqual([]);
  await act(async () => release());
  await waitFor(() => expect(result.current.state.takes).toHaveLength(2));
  expect(result.current.state.takes[1]).toMatchObject({ assetId: 'v2', reelId: null, number: 1 });
  // Every start begins without a chosen folder.
  expect(result.current.state.currentReelId).toBeNull();
});

it('never writes over a list that could not be read', async () => {
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  await AsyncStorage.setItem(REELS_STORAGE_KEY, '{"reels":[{"id":"a","name":"Day 4"}]}');
  (AsyncStorage.getItem as jest.Mock).mockRejectedValueOnce(new Error('busy'));
  const { result } = await renderHook(() => useReels());
  await act(async () => {});
  await act(async () => result.current.createReel('New'));
  expect(result.current.state.reels).toHaveLength(1);
  expect((await stored())?.reels.map((reel) => reel.name)).toEqual(['Day 4']);
  jest.restoreAllMocks();
});
