import { BRIGHTNESS_DEFAULT, clampBrightness } from '../engine/cameraExposure';
import { ZOOM_DEFAULT, clampZoom } from '../engine/cameraZoom';
import { sanitizeCheckpoint } from '../engine/checkpoint';
import AsyncStorage from '@react-native-async-storage/async-storage';

import {
  clamp,
  clampFontSize,
  clampWpm,
  FONT_SIZE_DEFAULT,
  WPM_DEFAULT,
} from '../engine/scrollEngine';
import {
  clampOverlayOpacity,
  isHexColor,
  OVERLAY_COLOR_DEFAULT,
  OVERLAY_OPACITY_DEFAULT,
  TEXT_COLOR_DEFAULT,
} from '../engine/overlayAppearance';
import { DEFAULT_QUALITY_ID, isQualityId, type QualityId } from '../engine/quality';
import { clampOverlaySize, OVERLAY_SIZE_DEFAULT } from '../engine/overlayLayout';

export const SETTINGS_STORAGE_KEY = 'teleprompter.settings.v1';
export const DEFAULT_OVERLAY_POSITION = 0;
/**
 * Bumped when the screen layout changes enough that a saved script-card
 * position no longer makes sense. Version 2 put the card right under the
 * status bar (buttons below it), so older saved positions reset to the top.
 */
export const LAYOUT_VERSION = 2;

/**
 * What pressing and holding the screen does during a take.
 * - `holdToPause`: the script scrolls on its own; holding stops it.
 * - `holdToScroll`: the script only scrolls while the screen is held.
 */
export type HoldMode = 'holdToPause' | 'holdToScroll';

export function isHoldMode(value: unknown): value is HoldMode {
  return value === 'holdToPause' || value === 'holdToScroll';
}

export interface AppSettings {
  /** Teleprompter script text. Empty until the user adds one. */
  script: string;
  /**
   * Where takes start: a character index into the script, or null for the
   * top. Only valid for the script it is saved with.
   */
  checkpoint: number | null;
  /** Scroll speed in words per minute. */
  wpm: number;
  /** Script font size in logical pixels. */
  fontSize: number;
  /** Vertical position of the overlay on the stage, 0 (top) to 1 (bottom). */
  overlayPosition: number;
  /** Script card height as a share (0-1) of the space it can use. */
  overlaySize: number;
  /** Preferred recording quality preset. */
  qualityId: QualityId;
  /** What holding the screen does while recording. */
  holdMode: HoldMode;
  /** When the script is stopped, pause the video too (resumes with the script). */
  pauseVideoWithScript: boolean;
  /** Script overlay background colour, `#RRGGBB`. */
  overlayColor: string;
  /** Script overlay background opacity, 0 (clear) to 1 (solid). */
  overlayOpacity: number;
  /** Script text colour, `#RRGGBB`. */
  textColor: string;
  /** Show a centre line and face outline to help keep the face centred. */
  showCenterGuide: boolean;
  /** Show a level line that shows how far the camera is tilted. */
  showLevelLine: boolean;
  /**
   * Front camera: flip the saved video, so it shows you as other people see
   * you and text reads correctly. Off saves it exactly as the preview looks.
   * Never changes the preview itself.
   */
  flipSavedVideo: boolean;
  /**
   * A Bluetooth shutter remote (and the volume buttons) controls the app:
   * press to record / stop, hold to stop or resume the script.
   */
  remoteControl: boolean;
  /** Camera brightness in exposure stops (EV), −2 … +2. */
  brightness: number;
  /** Framing zoom, 1.0× … 2.0×. */
  zoom: number;
  /** Gallery id of the most recent saved take, for the thumbnail button. */
  lastRecordingId: string | null;
  /** Screen layout the saved overlay position belongs to (see LAYOUT_VERSION). */
  layoutVersion: number;
}

export const DEFAULT_SETTINGS: AppSettings = {
  script: '',
  wpm: WPM_DEFAULT,
  fontSize: FONT_SIZE_DEFAULT,
  overlayPosition: DEFAULT_OVERLAY_POSITION,
  overlaySize: OVERLAY_SIZE_DEFAULT,
  qualityId: DEFAULT_QUALITY_ID,
  holdMode: 'holdToPause',
  pauseVideoWithScript: true,
  overlayColor: OVERLAY_COLOR_DEFAULT,
  overlayOpacity: OVERLAY_OPACITY_DEFAULT,
  textColor: TEXT_COLOR_DEFAULT,
  showCenterGuide: true,
  showLevelLine: true,
  flipSavedVideo: false,
  checkpoint: null,
  remoteControl: true,
  brightness: BRIGHTNESS_DEFAULT,
  zoom: ZOOM_DEFAULT,
  lastRecordingId: null,
  layoutVersion: LAYOUT_VERSION,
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
  // A position saved under an older layout resets to the top (by the lens).
  const sameLayout = record.layoutVersion === LAYOUT_VERSION;
  const overlayPosition =
    sameLayout &&
    typeof record.overlayPosition === 'number' &&
    Number.isFinite(record.overlayPosition)
      ? clamp(record.overlayPosition, 0, 1)
      : DEFAULT_SETTINGS.overlayPosition;
  const overlaySize =
    typeof record.overlaySize === 'number' && Number.isFinite(record.overlaySize)
      ? clampOverlaySize(record.overlaySize)
      : DEFAULT_SETTINGS.overlaySize;
  const qualityId = isQualityId(record.qualityId) ? record.qualityId : DEFAULT_SETTINGS.qualityId;
  const holdMode = isHoldMode(record.holdMode) ? record.holdMode : DEFAULT_SETTINGS.holdMode;
  const pauseVideoWithScript =
    typeof record.pauseVideoWithScript === 'boolean'
      ? record.pauseVideoWithScript
      : DEFAULT_SETTINGS.pauseVideoWithScript;

  const overlayColor = isHexColor(record.overlayColor)
    ? record.overlayColor.toUpperCase()
    : DEFAULT_SETTINGS.overlayColor;
  const overlayOpacity =
    typeof record.overlayOpacity === 'number' && Number.isFinite(record.overlayOpacity)
      ? clampOverlayOpacity(record.overlayOpacity)
      : DEFAULT_SETTINGS.overlayOpacity;
  const textColor = isHexColor(record.textColor)
    ? record.textColor.toUpperCase()
    : DEFAULT_SETTINGS.textColor;

  const showCenterGuide =
    typeof record.showCenterGuide === 'boolean'
      ? record.showCenterGuide
      : DEFAULT_SETTINGS.showCenterGuide;
  const showLevelLine =
    typeof record.showLevelLine === 'boolean'
      ? record.showLevelLine
      : DEFAULT_SETTINGS.showLevelLine;
  const flipSavedVideo =
    typeof record.flipSavedVideo === 'boolean'
      ? record.flipSavedVideo
      : DEFAULT_SETTINGS.flipSavedVideo;
  const remoteControl =
    typeof record.remoteControl === 'boolean'
      ? record.remoteControl
      : DEFAULT_SETTINGS.remoteControl;

  const brightness =
    typeof record.brightness === 'number' && Number.isFinite(record.brightness)
      ? clampBrightness(record.brightness)
      : DEFAULT_SETTINGS.brightness;

  const zoom =
    typeof record.zoom === 'number' && Number.isFinite(record.zoom)
      ? clampZoom(record.zoom)
      : DEFAULT_SETTINGS.zoom;

  const lastRecordingId =
    typeof record.lastRecordingId === 'string' && record.lastRecordingId.length > 0
      ? record.lastRecordingId
      : null;

  return {
    script,
    checkpoint: sanitizeCheckpoint(record.checkpoint, script),
    wpm,
    fontSize,
    overlayPosition,
    overlaySize,
    qualityId,
    holdMode,
    pauseVideoWithScript,
    overlayColor,
    overlayOpacity,
    textColor,
    showCenterGuide,
    showLevelLine,
    flipSavedVideo,
    remoteControl,
    brightness,
    zoom,
    lastRecordingId,
    layoutVersion: LAYOUT_VERSION,
  };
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
