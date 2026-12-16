import {
  DEFAULT_QUALITY_ID,
  defaultQualityPreset,
  getAvailableQualityPresets,
  getQualityPreset,
  isQualityId,
  QUALITY_PRESETS,
  resolveQualityPreset,
  supportsFps,
  supportsResolution,
  type CameraCapabilities,
  type SizeLike,
} from '../engine/quality';

function makeCapabilities(
  resolutions: SizeLike[],
  fpsRanges: { min: number; max: number }[] = [{ min: 30, max: 30 }],
): CameraCapabilities {
  return {
    getSupportedResolutions: jest.fn(() => resolutions),
    supportedFPSRanges: fpsRanges,
  };
}

const FHD: SizeLike = { width: 1920, height: 1080 };
const UHD: SizeLike = { width: 3840, height: 2160 };

describe('quality presets', () => {
  it('defines the agreed presets with expected bitrates', () => {
    expect(QUALITY_PRESETS.map((preset) => preset.id)).toEqual(['1080p30', '1080p60', '4k30']);
    expect(getQualityPreset('1080p30')).toMatchObject({ fps: 30, bitRate: 12_000_000 });
    expect(getQualityPreset('1080p60')).toMatchObject({ fps: 60, bitRate: 20_000_000 });
    expect(getQualityPreset('4k30')).toMatchObject({ fps: 30, bitRate: 40_000_000 });
    expect(getQualityPreset('4k30').label).toBe('4K');
  });

  it('defaults to 1080p at 30 fps', () => {
    expect(DEFAULT_QUALITY_ID).toBe('1080p30');
    expect(defaultQualityPreset().id).toBe('1080p30');
  });

  it('validates stored quality ids', () => {
    expect(isQualityId('1080p30')).toBe(true);
    expect(isQualityId('8k120')).toBe(false);
    expect(isQualityId(undefined)).toBe(false);
    expect(isQualityId(42)).toBe(false);
  });

  it('falls back to the default preset for unknown ids', () => {
    expect(getQualityPreset('nope' as never).id).toBe('1080p30');
  });
});

describe('capability checks', () => {
  it('matches resolutions regardless of orientation', () => {
    const landscape = makeCapabilities([FHD]);
    expect(supportsResolution(landscape, { width: 1080, height: 1920 })).toBe(true);
    expect(supportsResolution(landscape, { width: 2160, height: 3840 })).toBe(false);
  });

  it('accepts larger resolutions as satisfying a smaller target', () => {
    const camera = makeCapabilities([UHD]);
    expect(supportsResolution(camera, { width: 1080, height: 1920 })).toBe(true);
    expect(supportsResolution(camera, { width: 2160, height: 3840 })).toBe(true);
  });

  it('checks frame rates against any supported range', () => {
    const camera = makeCapabilities([FHD], [
      { min: 24, max: 30 },
      { min: 60, max: 60 },
    ]);
    expect(supportsFps(camera, 30)).toBe(true);
    expect(supportsFps(camera, 60)).toBe(true);
    expect(supportsFps(camera, 120)).toBe(false);
    expect(supportsFps(makeCapabilities([FHD], []), 30)).toBe(false);
  });
});

describe('getAvailableQualityPresets', () => {
  it('offers only 1080p30 when no device is available yet', () => {
    expect(getAvailableQualityPresets(undefined).map((p) => p.id)).toEqual(['1080p30']);
    expect(getAvailableQualityPresets(null).map((p) => p.id)).toEqual(['1080p30']);
  });

  it('offers only 1080p30 on a camera limited to 1080p at 30 fps', () => {
    const camera = makeCapabilities([FHD, { width: 1280, height: 720 }], [{ min: 30, max: 30 }]);
    expect(getAvailableQualityPresets(camera).map((p) => p.id)).toEqual(['1080p30']);
  });

  it('adds 1080p60 when the camera supports 60 fps at 1080p', () => {
    const camera = makeCapabilities([FHD], [
      { min: 30, max: 30 },
      { min: 60, max: 60 },
    ]);
    expect(getAvailableQualityPresets(camera).map((p) => p.id)).toEqual(['1080p30', '1080p60']);
  });

  it('adds 4K when the camera supports 2160p at 30 fps', () => {
    const camera = makeCapabilities([FHD, UHD], [{ min: 30, max: 30 }]);
    expect(getAvailableQualityPresets(camera).map((p) => p.id)).toEqual(['1080p30', '4k30']);
  });

  it('offers every preset on a flagship camera', () => {
    const camera = makeCapabilities([FHD, UHD], [
      { min: 30, max: 30 },
      { min: 60, max: 60 },
    ]);
    expect(getAvailableQualityPresets(camera).map((p) => p.id)).toEqual([
      '1080p30',
      '1080p60',
      '4k30',
    ]);
  });

  it('falls back to 1080p30 when the camera reports no resolutions or throws', () => {
    expect(getAvailableQualityPresets(makeCapabilities([])).map((p) => p.id)).toEqual(['1080p30']);

    const broken: CameraCapabilities = {
      getSupportedResolutions: () => {
        throw new Error('boom');
      },
      supportedFPSRanges: [{ min: 30, max: 60 }],
    };
    expect(getAvailableQualityPresets(broken).map((p) => p.id)).toEqual(['1080p30']);
  });
});

describe('resolveQualityPreset', () => {
  const available = QUALITY_PRESETS.filter((p) => p.id !== '4k30');

  it('returns the stored preset when the active camera supports it', () => {
    expect(resolveQualityPreset('1080p60', available).id).toBe('1080p60');
  });

  it('falls back to the first available preset when the stored one is unsupported', () => {
    expect(resolveQualityPreset('4k30', available).id).toBe('1080p30');
    expect(resolveQualityPreset('4k30', []).id).toBe('1080p30');
  });
});
