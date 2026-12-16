import { useCallback, useEffect, useState } from 'react';

import {
  DEFAULT_SETTINGS,
  loadSettings,
  saveSettings,
  type AppSettings,
} from '../services/settingsStorage';

const SAVE_DEBOUNCE_MS = 250;

export interface UseSettingsResult {
  settings: AppSettings;
  /** True once stored settings have been read (or loading failed). */
  hydrated: boolean;
  updateSettings: (patch: Partial<AppSettings>) => void;
}

/**
 * Loads persisted settings once, exposes a patch updater, and saves changes
 * with a short debounce so dragging the speed or font slider does not hammer
 * storage on every frame.
 */
export function useSettings(): UseSettingsResult {
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void loadSettings().then((loaded) => {
      if (cancelled) return;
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
      void saveSettings(settings);
    }, SAVE_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [settings, hydrated]);

  const updateSettings = useCallback((patch: Partial<AppSettings>) => {
    setSettings((previous) => ({ ...previous, ...patch }));
  }, []);

  return { settings, hydrated, updateSettings };
}
