import AsyncStorage from '@react-native-async-storage/async-storage';

import {
  DEFAULT_SETTINGS,
  loadSettings,
  sanitizeSettings,
  saveSettings,
  SETTINGS_STORAGE_KEY,
} from '../services/settingsStorage';

const getItemMock = AsyncStorage.getItem as jest.Mock;
const setItemMock = AsyncStorage.setItem as jest.Mock;

describe('sanitizeSettings', () => {
  it('keeps a complete valid settings object', () => {
    const input = {
      script: 'Hello there',
      wpm: 150,
      fontSize: 40,
      overlayPosition: 0.3,
      overlaySize: 0.5,
      qualityId: '4k30',
      holdMode: 'holdToScroll',
      pauseVideoWithScript: false,
      overlayColor: '#0B1F3A',
      overlayOpacity: 0.4,
      textColor: '#FFE066',
      showCenterGuide: false,
      showLevelLine: false,
      flipSavedVideo: true,
      checkpoint: 3,
      remoteControl: false,
      brightness: 1.5,
      zoom: 1.6,
      lastRecordingId: 'content://media/external/video/media/7',
      layoutVersion: 2,
    };
    expect(sanitizeSettings(input)).toEqual(input);
  });

  it('defaults the overlay look and repairs bad colours and opacities', () => {
    expect(DEFAULT_SETTINGS).toEqual(
      expect.objectContaining({
        overlayColor: '#08090E',
        overlayOpacity: 0.68,
        textColor: '#FFFFFF',
      }),
    );
    expect(
      sanitizeSettings({ overlayColor: 'red', overlayOpacity: 'x', textColor: '#12345' }),
    ).toEqual(
      expect.objectContaining({
        overlayColor: '#08090E',
        overlayOpacity: 0.68,
        textColor: '#FFFFFF',
      }),
    );
    expect(
      sanitizeSettings({ overlayColor: '#abcdef', overlayOpacity: 3, textColor: '#ffe066' }),
    ).toEqual(
      expect.objectContaining({ overlayColor: '#ABCDEF', overlayOpacity: 1, textColor: '#FFE066' }),
    );
    expect(sanitizeSettings({ overlayOpacity: -2 }).overlayOpacity).toBe(0);
    expect(DEFAULT_SETTINGS.showCenterGuide).toBe(true);
    expect(sanitizeSettings({ showCenterGuide: 'no' }).showCenterGuide).toBe(true);
    expect(DEFAULT_SETTINGS.showLevelLine).toBe(true);
    expect(DEFAULT_SETTINGS.checkpoint).toBeNull();
    expect(sanitizeSettings({ script: 'One two', checkpoint: 4 }).checkpoint).toBe(4);
    expect(sanitizeSettings({ script: 'One', checkpoint: 4 }).checkpoint).toBeNull();
    expect(sanitizeSettings({ checkpoint: 4 }).checkpoint).toBeNull();
    // A switch from older versions: dropped, so it can never flip a video.
    expect(sanitizeSettings({ mirrorVideo: true })).not.toHaveProperty('mirrorVideo');
    expect(DEFAULT_SETTINGS.flipSavedVideo).toBe(false);
    expect(sanitizeSettings({ flipSavedVideo: 'yes' }).flipSavedVideo).toBe(false);
    expect(sanitizeSettings({ showLevelLine: 'no' }).showLevelLine).toBe(true);
    expect(sanitizeSettings({ lastRecordingId: 5 }).lastRecordingId).toBeNull();
    expect(sanitizeSettings({ lastRecordingId: '' }).lastRecordingId).toBeNull();
  });

  it('defaults brightness to 0 and clamps / snaps saved values', () => {
    expect(DEFAULT_SETTINGS.brightness).toBe(0);
    expect(sanitizeSettings({ brightness: 'bright' }).brightness).toBe(0);
    expect(sanitizeSettings({ brightness: 9 }).brightness).toBe(2);
    expect(sanitizeSettings({ brightness: -9 }).brightness).toBe(-2);
    expect(sanitizeSettings({ brightness: 0.74 }).brightness).toBe(0.5);
  });

  it('defaults zoom to 1.3x and clamps / snaps saved values', () => {
    expect(DEFAULT_SETTINGS.zoom).toBe(1.3);
    expect(sanitizeSettings({ zoom: 'wide' }).zoom).toBe(1.3);
    expect(sanitizeSettings({ zoom: 5 }).zoom).toBe(2);
    expect(sanitizeSettings({ zoom: 0.2 }).zoom).toBe(1);
    expect(sanitizeSettings({ zoom: 1.34 }).zoom).toBe(1.3);
  });

  it('defaults to hold-to-pause with the video pausing along with the script', () => {
    expect(DEFAULT_SETTINGS.holdMode).toBe('holdToPause');
    expect(DEFAULT_SETTINGS.pauseVideoWithScript).toBe(true);
    // Older saved settings without the new fields get the defaults.
    const legacy = sanitizeSettings({ script: 'x', wpm: 150 });
    expect(legacy.holdMode).toBe('holdToPause');
    expect(legacy.pauseVideoWithScript).toBe(true);
    // Malformed values fall back too.
    const bad = sanitizeSettings({ holdMode: 'sideways', pauseVideoWithScript: 'yes' });
    expect(bad.holdMode).toBe('holdToPause');
    expect(bad.pauseVideoWithScript).toBe(true);
  });

  it('returns defaults for non-object payloads', () => {
    expect(sanitizeSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(sanitizeSettings(undefined)).toEqual(DEFAULT_SETTINGS);
    expect(sanitizeSettings('nope')).toEqual(DEFAULT_SETTINGS);
    expect(sanitizeSettings(42)).toEqual(DEFAULT_SETTINGS);
    expect(sanitizeSettings([])).toEqual(DEFAULT_SETTINGS);
  });

  it('fills missing fields with defaults', () => {
    expect(sanitizeSettings({ script: 'Only script' })).toEqual({
      ...DEFAULT_SETTINGS,
      script: 'Only script',
    });
  });

  it('replaces wrongly typed fields with defaults', () => {
    const result = sanitizeSettings({
      script: 123,
      wpm: 'fast',
      fontSize: null,
      overlayPosition: {},
      qualityId: '8k',
    });
    expect(result).toEqual(DEFAULT_SETTINGS);
  });

  it('clamps numeric fields into their valid ranges', () => {
    expect(sanitizeSettings({ wpm: 999 }).wpm).toBe(240);
    expect(sanitizeSettings({ wpm: 5 }).wpm).toBe(60);
    expect(sanitizeSettings({ wpm: Number.NaN }).wpm).toBe(DEFAULT_SETTINGS.wpm);
    expect(sanitizeSettings({ fontSize: 2 }).fontSize).toBe(22);
    expect(sanitizeSettings({ fontSize: 400 }).fontSize).toBe(60);
    expect(sanitizeSettings({ overlayPosition: -3, layoutVersion: 2 }).overlayPosition).toBe(0);
    expect(sanitizeSettings({ overlayPosition: 4, layoutVersion: 2 }).overlayPosition).toBe(1);
    expect(
      sanitizeSettings({ overlayPosition: Number.POSITIVE_INFINITY, layoutVersion: 2 })
        .overlayPosition,
    ).toBe(DEFAULT_SETTINGS.overlayPosition);
  });

  it('keeps a saved card size within range and defaults a missing one', () => {
    expect(sanitizeSettings({}).overlaySize).toBe(DEFAULT_SETTINGS.overlaySize);
    expect(sanitizeSettings({ overlaySize: 'big' }).overlaySize).toBe(
      DEFAULT_SETTINGS.overlaySize,
    );
    expect(sanitizeSettings({ overlaySize: Number.NaN }).overlaySize).toBe(
      DEFAULT_SETTINGS.overlaySize,
    );
    expect(sanitizeSettings({ overlaySize: 0.6 }).overlaySize).toBe(0.6);
    expect(sanitizeSettings({ overlaySize: 0 }).overlaySize).toBe(0.1);
    expect(sanitizeSettings({ overlaySize: 3 }).overlaySize).toBe(1);
  });

  it('moves a card position saved under the old layout back to the top', () => {
    // Saved before the card moved under the status bar: no layoutVersion.
    expect(sanitizeSettings({ overlayPosition: 0.1 })).toEqual(
      expect.objectContaining({ overlayPosition: 0, layoutVersion: 2 }),
    );
    expect(sanitizeSettings({ overlayPosition: 0.6, layoutVersion: 1 }).overlayPosition).toBe(0);
    // A position chosen in the current layout is kept.
    expect(sanitizeSettings({ overlayPosition: 0.6, layoutVersion: 2 }).overlayPosition).toBe(0.6);
  });

  it('accepts known quality ids and rejects unknown ones', () => {
    expect(sanitizeSettings({ qualityId: '1080p60' }).qualityId).toBe('1080p60');
    expect(sanitizeSettings({ qualityId: '1080p30' }).qualityId).toBe('1080p30');
    expect(sanitizeSettings({ qualityId: '4k30' }).qualityId).toBe('4k30');
    expect(sanitizeSettings({ qualityId: '720p' }).qualityId).toBe(DEFAULT_SETTINGS.qualityId);
  });

  it('drops unknown extra keys', () => {
    const result = sanitizeSettings({ script: 'hi', injected: true }) as unknown as Record<
      string,
      unknown
    >;
    expect(result.injected).toBeUndefined();
  });
});

describe('loadSettings', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
  });

  it('returns defaults when nothing is stored', async () => {
    getItemMock.mockResolvedValueOnce(null);
    await expect(loadSettings()).resolves.toEqual(DEFAULT_SETTINGS);
    expect(getItemMock).toHaveBeenCalledWith(SETTINGS_STORAGE_KEY);
  });

  it('parses and sanitizes stored JSON', async () => {
    getItemMock.mockResolvedValueOnce(JSON.stringify({ script: 'Stored', wpm: 9999 }));
    const loaded = await loadSettings();
    expect(loaded.script).toBe('Stored');
    expect(loaded.wpm).toBe(240);
    expect(loaded.fontSize).toBe(DEFAULT_SETTINGS.fontSize);
  });

  it('falls back to defaults when stored JSON is corrupted', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    getItemMock.mockResolvedValueOnce('{not valid json');
    await expect(loadSettings()).resolves.toEqual(DEFAULT_SETTINGS);
    expect(warn).toHaveBeenCalled();
  });

  it('falls back to defaults when storage throws', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    getItemMock.mockRejectedValueOnce(new Error('storage unavailable'));
    await expect(loadSettings()).resolves.toEqual(DEFAULT_SETTINGS);
    expect(warn).toHaveBeenCalled();
  });
});

describe('saveSettings', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
  });

  it('writes the settings as JSON under the storage key', async () => {
    const settings = { ...DEFAULT_SETTINGS, script: 'Persist me', wpm: 175 };
    await saveSettings(settings);
    expect(setItemMock).toHaveBeenCalledWith(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  });

  it('swallows storage failures', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    setItemMock.mockRejectedValueOnce(new Error('disk full'));
    await expect(saveSettings(DEFAULT_SETTINGS)).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalled();
  });
});
