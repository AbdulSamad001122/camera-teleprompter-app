import { useEffect, useState } from 'react';

/**
 * Seconds elapsed since `startedAt`, refreshed four times per second while
 * `running` is true. Returns the final frozen value once stopped.
 */
export function useElapsedSeconds(startedAt: number | null, running: boolean): number {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (startedAt === null || !running) return;
    const timer = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(timer);
  }, [startedAt, running]);

  if (startedAt === null) return 0;
  // The first tick arrives within 250 ms; until then the stale `now` from an
  // earlier take is clamped to the new start time so the timer shows 0:00.
  return Math.max(0, Math.floor((Math.max(now, startedAt) - startedAt) / 1000));
}
