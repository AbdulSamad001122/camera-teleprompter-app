import { useEffect, useState } from 'react';

import { checkRecording, type RecordingCheck } from '../services/gallery';

/** Gallery look-ups that run at the same time. */
const CHECK_BATCH = 12;

export type TakeFiles = ReadonlyMap<string, RecordingCheck>;

const NONE: TakeFiles = new Map();

/**
 * Looks the takes up in the gallery each time `active` turns true (the page
 * opens, or the app comes back from the gallery), so a video deleted there
 * disappears from its reel. Until a take has been checked it has no entry.
 */
export function useTakeFiles(assetIds: string[], active: boolean): TakeFiles {
  const [files, setFiles] = useState<TakeFiles>(NONE);
  // The list is a new array on every render; only its contents matter.
  const key = JSON.stringify(assetIds);

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    const run = async () => {
      const ids = JSON.parse(key) as string[];
      const next = new Map<string, RecordingCheck>();
      for (let start = 0; start < ids.length && !cancelled; start += CHECK_BATCH) {
        const batch = ids.slice(start, start + CHECK_BATCH);
        const results = await Promise.all(batch.map(checkRecording));
        batch.forEach((id, index) => next.set(id, results[index]!));
      }
      if (!cancelled) setFiles(next);
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [key, active]);

  return files;
}
