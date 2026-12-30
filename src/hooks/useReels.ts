import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import {
  addTake,
  createReel,
  deleteReel,
  deleteTakes,
  EMPTY_REELS,
  renameReel,
  selectReel,
  setTakeBest,
  type ReelsState,
} from '../engine/reels';
import { loadReels, saveReels } from '../services/reelsStorage';

export interface UseReelsResult {
  state: ReelsState;
  /** Adds a reel and makes it the one new takes go into. */
  createReel: (name: string) => void;
  renameReel: (id: string, name: string) => void;
  /** Forgets the reel and its takes; the videos stay in the gallery. */
  deleteReel: (id: string) => void;
  selectReel: (id: string | null) => void;
  addTake: (assetId: string) => void;
  setTakeBest: (assetId: string, best: boolean) => void;
  /** Forgets takes whose videos have been deleted. */
  deleteTakes: (assetIds: string[]) => void;
}

/**
 * Loads the reels once and saves every change right away: changes are rare
 * single taps, and a finished take must survive the app being closed.
 */
export function useReels(): UseReelsResult {
  const [state, setState] = useState<ReelsState>(EMPTY_REELS);
  const latestRef = useRef<ReelsState>(EMPTY_REELS);
  const loadedRef = useRef(false);
  const canSaveRef = useRef(false);
  // Changes made before the saved list has been read are applied on top of it.
  const pendingRef = useRef<((current: ReelsState) => ReelsState)[]>([]);
  // Writes run one after another, so an older list never lands last.
  const writeRef = useRef<Promise<void>>(Promise.resolve());

  const commit = useCallback((next: ReelsState) => {
    if (next === latestRef.current) return;
    latestRef.current = next;
    setState(next);
    if (canSaveRef.current) writeRef.current = writeRef.current.then(() => saveReels(next));
  }, []);

  useEffect(() => {
    let cancelled = false;
    void loadReels().then((loaded) => {
      if (cancelled) return;
      // Every start begins without a folder, so a new day never lands in an
      // old one by accident.
      const start = selectReel(loaded.state, null);
      latestRef.current = start;
      loadedRef.current = true;
      canSaveRef.current = loaded.canSave;
      setState(start);
      const pending = pendingRef.current;
      pendingRef.current = [];
      commit(pending.reduce((current, change) => change(current), start));
    });
    return () => {
      cancelled = true;
    };
  }, [commit]);

  const update = useCallback(
    (change: (current: ReelsState) => ReelsState) => {
      if (loadedRef.current) commit(change(latestRef.current));
      else pendingRef.current.push(change);
    },
    [commit],
  );

  const actions = useMemo(
    () => ({
      createReel: (name: string) => {
        const now = Date.now();
        const id = `reel-${now.toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
        update((current) => createReel(current, id, name, now));
      },
      renameReel: (id: string, name: string) => update((current) => renameReel(current, id, name)),
      deleteReel: (id: string) => update((current) => deleteReel(current, id)),
      selectReel: (id: string | null) => update((current) => selectReel(current, id)),
      addTake: (assetId: string) => {
        const now = Date.now();
        update((current) => addTake(current, assetId, now));
      },
      setTakeBest: (assetId: string, best: boolean) =>
        update((current) => setTakeBest(current, assetId, best)),
      deleteTakes: (assetIds: string[]) => update((current) => deleteTakes(current, assetIds)),
    }),
    [update],
  );

  return { state, ...actions };
}
