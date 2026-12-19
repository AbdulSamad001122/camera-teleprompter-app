import { clampBrightness, formatBrightness, resolveExposureBias } from '../engine/cameraExposure';

const device = { supportsExposureBias: true, minExposureBias: -1, maxExposureBias: 1.5 };

describe('camera brightness', () => {
  it('snaps to half stops within ±2', () => {
    expect(clampBrightness(0.3)).toBe(0.5);
    expect(clampBrightness(5)).toBe(2);
    expect(clampBrightness(Number.NaN)).toBe(0);
  });

  it('formats with a sign', () => {
    expect(formatBrightness(0)).toBe('0');
    expect(formatBrightness(0.5)).toBe('+0.5');
    expect(formatBrightness(-1)).toBe('−1');
  });

  it('limits the bias to what the device supports', () => {
    expect(resolveExposureBias(2, device)).toBe(1.5);
    expect(resolveExposureBias(-2, device)).toBe(-1);
    expect(resolveExposureBias(0.5, device)).toBe(0.5);
  });

  it('sends nothing when the device cannot adjust exposure', () => {
    expect(resolveExposureBias(1, { ...device, supportsExposureBias: false })).toBeUndefined();
    expect(resolveExposureBias(1, undefined)).toBeUndefined();
  });
});
