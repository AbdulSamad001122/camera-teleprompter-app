import { useEffect, useState } from 'react';

import { levelReading, rollFromGravity, smoothRoll, type LevelReading } from '../engine/level';

type AccelerometerModule = typeof import('expo-sensors').Accelerometer;

/**
 * Loaded lazily and only if the app build includes it: importing
 * expo-sensors on a build without its native code crashes the whole app at
 * startup, so without it the level line simply stays hidden.
 */
let accelerometer: AccelerometerModule | null | undefined;
function getAccelerometer(): AccelerometerModule | null {
  if (accelerometer === undefined) {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      accelerometer = (require('expo-sensors') as typeof import('expo-sensors')).Accelerometer;
    } catch {
      accelerometer = null;
    }
  }
  return accelerometer;
}

/** How often the accelerometer reports (ms): smooth, but light on battery. */
const UPDATE_INTERVAL_MS = 120;

/**
 * The phone's roll as drawn (see engine/level), or null while it is off,
 * unknown, lying flat, or the phone has no accelerometer. It only changes
 * when what is drawn changes, so the line re-renders rarely.
 */
export function useDeviceRoll(enabled: boolean): LevelReading | null {
  const [reading, setReading] = useState<LevelReading | null>(null);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    let subscription: { remove: () => void } | null = null;
    let current: number | null = null;
    let shown: LevelReading | null = null;

    void (async () => {
      const Accelerometer = getAccelerometer();
      if (!Accelerometer) return;
      let available = false;
      try {
        available = await Accelerometer.isAvailableAsync();
      } catch {
        available = false;
      }
      if (cancelled || !available) return;
      Accelerometer.setUpdateInterval(UPDATE_INTERVAL_MS);
      subscription = Accelerometer.addListener(({ x, y }) => {
        current = smoothRoll(current, rollFromGravity(x, y));
        const next = current === null ? null : levelReading(current, shown?.level ?? false);
        const changed =
          (next === null) !== (shown === null) ||
          (next !== null && shown !== null && (next.roll !== shown.roll || next.level !== shown.level));
        shown = next;
        if (changed) setReading(next);
      });
    })();

    return () => {
      cancelled = true;
      subscription?.remove();
      // A fresh start next time, not a stale angle.
      setReading(null);
    };
  }, [enabled]);

  return enabled ? reading : null;
}
