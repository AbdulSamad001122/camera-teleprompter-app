import { useCallback, useEffect, useRef, useState } from 'react';

import {
  DEFAULT_SETTINGS,
  loadSettings,
  saveSettings,
  type AppSettings,
} from '../services/settingsStorage';

const SAVE_DEBOUNCE_MS = 250;

export type SettingsPatch =
  | Partial<AppSettings>
  | ((current: AppSettings) => Partial<AppSettings>);

export interface UseSettingsResult {
  settings: AppSettings;
  /** True once stored settings have been read (or loading failed). */
  hydrated: boolean;
  /**
   * Merge a patch into the settings. A function receives the newest settings,
   * so repeated steps from a held −/+ button never read a stale value.
   */
  updateSettings: (patch: SettingsPatch) => void;
  /** Persist the latest settings immediately and cancel the pending debounce. */
  saveSettingsNow: () => Promise<void>;
}

/**
 * Loads persisted settings once, exposes a patch updater, and saves changes
 * with a short debounce so dragging the speed or font slider does not hammer
 * storage on every frame. `saveSettingsNow` force-flushes a change (used by
 * the explicit Save control and when a slider drag ends).
 */
export function useSettings(): UseSettingsResult {
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [hydrated, setHydrated] = useState(false);
  const latestRef = useRef<AppSettings>(DEFAULT_SETTINGS);
  const hydratedRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    let cancelled = false;
    void loadSettings().then((loaded) => {
      if (cancelled) return;
      latestRef.current = loaded;
      hydratedRef.current = true;
      setSettings(loaded);
      setHydrated(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    const timer = setTimeout(() => {
      timerRef.current = null;
      void saveSettings(settings);
    }, SAVE_DEBOUNCE_MS);
    timerRef.current = timer;
    return () => {
      clearTimeout(timer);
      if (timerRef.current === timer) timerRef.current = null;
    };
  }, [settings, hydrated]);

  useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    },
    [],
  );

  const updateSettings = useCallback((patch: SettingsPatch) => {
    // Compute from `latestRef` rather than inside the state updater so rapid
    // consecutive patches (and an immediate save) always see the newest value.
    const current = latestRef.current;
    const next = { ...current, ...(typeof patch === 'function' ? patch(current) : patch) };
    latestRef.current = next;
    setSettings(next);
  }, []);

  const saveSettingsNow = useCallback(async () => {
    if (!hydratedRef.current) return;
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    await saveSettings(latestRef.current);
  }, []);

  return { settings, hydrated, updateSettings, saveSettingsNow };
}
