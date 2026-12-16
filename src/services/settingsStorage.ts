import AsyncStorage from '@react-native-async-storage/async-storage';

import {
  clamp,
  clampFontSize,
  clampWpm,
  FONT_SIZE_DEFAULT,
  WPM_DEFAULT,
} from '../engine/scrollEngine';
import {
  DEFAULT_QUALITY_ID,
  isQualityId,
  type QualityId,
} from '../engine/quality';

export const SETTINGS_STORAGE_KEY = 'teleprompter.settings.v1';
export const DEFAULT_OVERLAY_POSITION = 0.1;

export interface AppSettings {
  /** Teleprompter script text. Empty until the user adds one. */
  script: string;
  /** Scroll speed in words per minute. */
  wpm: number;
  /** Script font size in logical pixels. */
  fontSize: number;
  /** Vertical position of the overlay on the stage, 0 (top) to 1 (bottom). */
  overlayPosition: number;
  /** Preferred recording quality preset. */
  qualityId: QualityId;
}

export const DEFAULT_SETTINGS: AppSettings = {
  script: '',
  wpm: WPM_DEFAULT,
  fontSize: FONT_SIZE_DEFAULT,
  overlayPosition: DEFAULT_OVERLAY_POSITION,
  qualityId: DEFAULT_QUALITY_ID,
};

/**
 * Coerce any persisted payload into a valid settings object, dropping
 * malformed or out-of-range fields back to their defaults. Keeps app starts
 * safe after schema changes or corrupted storage.
 */
export function sanitizeSettings(raw: unknown): AppSettings {
  if (typeof raw !== 'object' || raw === null) return DEFAULT_SETTINGS;
  const record = raw as Record<string, unknown>;

  const script = typeof record.script === 'string' ? record.script : DEFAULT_SETTINGS.script;
  const wpm =
    typeof record.wpm === 'number' && Number.isFinite(record.wpm)
      ? clampWpm(record.wpm)
      : DEFAULT_SETTINGS.wpm;
  const fontSize =
    typeof record.fontSize === 'number' && Number.isFinite(record.fontSize)
      ? clampFontSize(record.fontSize)
      : DEFAULT_SETTINGS.fontSize;
  const overlayPosition =
    typeof record.overlayPosition === 'number' && Number.isFinite(record.overlayPosition)
      ? clamp(record.overlayPosition, 0, 1)
      : DEFAULT_SETTINGS.overlayPosition;
  const qualityId = isQualityId(record.qualityId) ? record.qualityId : DEFAULT_SETTINGS.qualityId;

  return { script, wpm, fontSize, overlayPosition, qualityId };
}

/** Load persisted settings. Never throws; falls back to defaults. */
export async function loadSettings(): Promise<AppSettings> {
  try {
    const raw = await AsyncStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    return sanitizeSettings(JSON.parse(raw) as unknown);
  } catch (error) {
    console.warn('[settings] Could not load saved settings; using defaults.', error);
    return DEFAULT_SETTINGS;
  }
}

/** Persist settings. Storage failures are logged and otherwise ignored. */
export async function saveSettings(settings: AppSettings): Promise<void> {
  try {
    await AsyncStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch (error) {
    console.warn('[settings] Could not persist settings.', error);
  }
}
