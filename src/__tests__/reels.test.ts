import AsyncStorage from '@react-native-async-storage/async-storage';

import {
  addTake,
  createReel,
  deleteReel,
  deleteTakes,
  EMPTY_REELS,
  isReelNameTaken,
  renameReel,
  sanitizeReels,
  selectReel,
  setTakeBest,
  suggestReelName,
  takesOfReel,
} from '../engine/reels';
import {
  loadReels,
  REELS_BACKUP_KEY,
  REELS_STORAGE_KEY,
  saveReels,
} from '../services/reelsStorage';

const withDay4 = createReel(EMPTY_REELS, 'a', '  Day   4 ', 1);

describe('reels', () => {
  it('creates a reel with a tidy name and records in it', () => {
    expect(withDay4.reels).toEqual([{ id: 'a', name: 'Day 4', createdAt: 1 }]);
    expect(withDay4.currentReelId).toBe('a');
  });

  it('refuses empty and already used names', () => {
    expect(createReel(withDay4, 'b', '   ', 2)).toBe(withDay4);
    expect(createReel(withDay4, 'b', 'day 4', 2)).toBe(withDay4);
    expect(isReelNameTaken(withDay4, 'DAY 4')).toBe(true);
    // Renaming a reel to its own name is fine.
    expect(renameReel(withDay4, 'a', 'DAY 4').reels[0]!.name).toBe('DAY 4');
  });

  it('suggests the next name by counting on from the newest reel', () => {
    expect(suggestReelName(EMPTY_REELS)).toBe('Day 1');
    expect(suggestReelName(withDay4)).toBe('Day 5');
    const named = createReel(withDay4, 'b', 'Holiday', 2);
    expect(suggestReelName(named)).toBe('Day 1');
    // "Day 5" exists already, and "Day 4" is the newest.
    const used = createReel(createReel(EMPTY_REELS, 'x', 'Day 5', 1), 'y', 'Day 4', 2);
    expect(suggestReelName(used)).toBe('Day 6');
  });

  it('numbers takes per reel and never adds one twice', () => {
    let state = addTake(withDay4, 'v1', 10);
    state = addTake(state, 'v2', 11);
    expect(addTake(state, 'v2', 12)).toBe(state);
    state = addTake(createReel(state, 'b', 'Day 5', 13), 'v3', 14);
    expect(takesOfReel(state, 'a').map((take) => take.number)).toEqual([1, 2]);
    expect(takesOfReel(state, 'b').map((take) => take.number)).toEqual([1]);
  });

  it('keeps takes recorded without a reel', () => {
    const state = addTake(EMPTY_REELS, 'v1', 1);
    expect(takesOfReel(state, null)).toHaveLength(1);
  });

  it('deletes a reel with its takes and stops recording in it', () => {
    let state = addTake(withDay4, 'v1', 10);
    state = addTake(selectReel(state, null), 'v2', 11);
    state = deleteReel(selectReel(state, 'a'), 'a');
    expect(state.reels).toEqual([]);
    expect(state.currentReelId).toBeNull();
    expect(state.takes.map((take) => take.assetId)).toEqual(['v2']);
  });

  it('deletes takes and never gives their numbers to new ones', () => {
    let state = addTake(addTake(selectReel(withDay4, 'a'), 'v1', 1), 'v2', 2);
    expect(deleteTakes(state, ['nope'])).toBe(state);
    state = deleteTakes(state, ['v1', 'v2']);
    expect(state.takes).toEqual([]);
    // Also after the app was closed.
    state = addTake(selectReel(sanitizeReels(JSON.parse(JSON.stringify(state))), 'a'), 'v3', 3);
    expect(state.takes).toMatchObject([{ assetId: 'v3', number: 3 }]);
    expect(addTake(selectReel(state, null), 'v4', 4).takes[1]).toMatchObject({ number: 1 });
    expect(deleteReel(state, 'a').lastNumbers).toEqual({});
    expect(sanitizeReels({ lastNumbers: { gone: 3, none: 'x' } })).toEqual(EMPTY_REELS);
  });

  it('ignores selecting a reel that does not exist', () => {
    expect(selectReel(withDay4, 'nope')).toBe(withDay4);
  });

  it('repairs a damaged payload without losing good takes', () => {
    expect(sanitizeReels('junk')).toEqual(EMPTY_REELS);
    const state = sanitizeReels({
      reels: [{ id: 'a', name: 'Day 4', createdAt: 1 }, { id: 'a', name: 'Again' }, { name: 'x' }, 7],
      takes: [
        { assetId: 'v1', reelId: 'a', number: 2, createdAt: 1, best: true },
        { assetId: 'v1', reelId: 'a' },
        { assetId: 'v2', reelId: 'gone', best: 'yes' },
        null,
      ],
      currentReelId: 'gone',
    });
    expect(state.reels).toHaveLength(1);
    expect(state.currentReelId).toBeNull();
    expect(state.takes).toEqual([
      { assetId: 'v1', reelId: 'a', number: 2, createdAt: 1, best: true },
      { assetId: 'v2', reelId: null, number: 1, createdAt: 0, best: false },
    ]);
  });
});

describe('reels storage', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
    jest.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => jest.restoreAllMocks());

  it('round-trips the list', async () => {
    const state = setTakeBest(addTake(withDay4, 'v1', 5), 'v1', true);
    await saveReels(state);
    expect(await loadReels()).toEqual({ state, canSave: true });
  });

  it('does not allow saving over a list it could not read', async () => {
    (AsyncStorage.getItem as jest.Mock).mockRejectedValueOnce(new Error('busy'));
    expect(await loadReels()).toEqual({ state: EMPTY_REELS, canSave: false });
  });

  it('sets damaged data aside before starting over', async () => {
    await AsyncStorage.setItem(REELS_STORAGE_KEY, '{broken');
    expect(await loadReels()).toEqual({ state: EMPTY_REELS, canSave: true });
    expect(await AsyncStorage.getItem(REELS_BACKUP_KEY)).toBe('{broken');
  });
});
