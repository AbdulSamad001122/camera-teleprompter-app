/**
 * Recording quality presets and runtime capability filtering.
 *
 * Only 1080p / 30 fps is offered unconditionally. 1080p / 60 fps and 4K / 30
 * fps are offered only when the active camera reports support, and the
 * VisionCamera session still negotiates the final format.
 */

export interface SizeLike {
  readonly width: number;
  readonly height: number;
}

export interface FpsRangeLike {
  readonly min: number;
  readonly max: number;
}

/**
 * Minimal structural view of a camera device's capabilities. A real
 * VisionCamera `CameraDevice` satisfies this shape.
 */
export interface CameraCapabilities {
  getSupportedResolutions(streamType: 'video'): readonly SizeLike[];
  readonly supportedFPSRanges: readonly FpsRangeLike[];
}

export type QualityId = '1080p30' | '1080p60' | '4k30';

export interface QualityPreset {
  readonly id: QualityId;
  /** Short label for the top bar, e.g. "1080p" or "4K". */
  readonly label: string;
  readonly title: string;
  readonly description: string;
  readonly fps: number;
  /** Portrait-oriented target resolution (width x height). */
  readonly resolution: SizeLike;
  /** Target video bitrate in bits per second. */
  readonly bitRate: number;
}

export const QUALITY_PRESETS: readonly QualityPreset[] = [
  {
    id: '1080p30',
    label: '1080p',
    title: '1080p · 30 fps',
    description: 'Recommended · high quality · ~12 Mbps',
    fps: 30,
    resolution: { width: 1080, height: 1920 },
    bitRate: 12_000_000,
  },
  {
    id: '1080p60',
    label: '1080p',
    title: '1080p · 60 fps',
    description: 'Smooth motion · ~20 Mbps',
    fps: 60,
    resolution: { width: 1080, height: 1920 },
    bitRate: 20_000_000,
  },
  {
    id: '4k30',
    label: '4K',
    title: '4K · 30 fps',
    description: 'Ultra sharp · ~40 Mbps',
    fps: 30,
    resolution: { width: 2160, height: 3840 },
    bitRate: 40_000_000,
  },
];

export const DEFAULT_QUALITY_ID: QualityId = '1080p30';

const QUALITY_IDS: readonly QualityId[] = QUALITY_PRESETS.map((preset) => preset.id);

export function isQualityId(value: unknown): value is QualityId {
  return typeof value === 'string' && (QUALITY_IDS as readonly string[]).includes(value);
}

export function getQualityPreset(id: QualityId): QualityPreset {
  return QUALITY_PRESETS.find((preset) => preset.id === id) ?? QUALITY_PRESETS[0];
}

export function defaultQualityPreset(): QualityPreset {
  return getQualityPreset(DEFAULT_QUALITY_ID);
}

/** True when the camera exposes a video resolution at least as large as `resolution`. */
export function supportsResolution(capabilities: CameraCapabilities, resolution: SizeLike): boolean {
  const targetLong = Math.max(resolution.width, resolution.height);
  const targetShort = Math.min(resolution.width, resolution.height);
  return capabilities.getSupportedResolutions('video').some((size) => {
    const long = Math.max(size.width, size.height);
    const short = Math.min(size.width, size.height);
    return long >= targetLong && short >= targetShort;
  });
}

/** True when the camera lists `fps` inside any of its supported frame-rate ranges. */
export function supportsFps(capabilities: CameraCapabilities, fps: number): boolean {
  return capabilities.supportedFPSRanges.some((range) => fps >= range.min && fps <= range.max);
}

/**
 * Presets that can be offered for the given camera. Without capability
 * information (or if the camera reports none) only the safe 1080p / 30
 * default is returned, so unsupported modes are never shown.
 */
export function getAvailableQualityPresets(
  capabilities?: CameraCapabilities | null,
): QualityPreset[] {
  const fallback = [defaultQualityPreset()];
  if (!capabilities) return fallback;

  let videoResolutions: readonly SizeLike[];
  try {
    videoResolutions = capabilities.getSupportedResolutions('video');
  } catch {
    return fallback;
  }
  // An empty list means the device exposes no video stream capabilities.
  if (videoResolutions.length === 0) return fallback;

  const available = QUALITY_PRESETS.filter(
    (preset) => supportsResolution(capabilities, preset.resolution) && supportsFps(capabilities, preset.fps),
  );
  return available.length > 0 ? available : fallback;
}

/**
 * Resolve a stored quality id against what the active camera supports today.
 * Falls back to the 1080p / 30 default when the id is not available.
 */
export function resolveQualityPreset(
  id: QualityId,
  available: readonly QualityPreset[],
): QualityPreset {
  return available.find((preset) => preset.id === id) ?? available[0] ?? defaultQualityPreset();
}
