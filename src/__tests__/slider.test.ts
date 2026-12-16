import { snapSliderValue } from '../components/Slider';

describe('snapSliderValue', () => {
  it('clamps raw values into the slider range', () => {
    expect(snapSliderValue(-100, 60, 240, 5)).toBe(60);
    expect(snapSliderValue(1000, 60, 240, 5)).toBe(240);
    expect(snapSliderValue(Number.NaN, 60, 240, 5)).toBe(60);
  });

  it('snaps to the nearest step from the minimum', () => {
    // Slider range 60..240 step 5: 126.6 -> 125, 127.6 -> 130.
    expect(snapSliderValue(126.6, 60, 240, 5)).toBe(125);
    expect(snapSliderValue(127.6, 60, 240, 5)).toBe(130);
    expect(snapSliderValue(60, 60, 240, 5)).toBe(60);
    expect(snapSliderValue(240, 60, 240, 5)).toBe(240);
  });

  it('supports non-integer steps without floating point noise', () => {
    expect(snapSliderValue(33.34, 22, 60, 0.5)).toBe(33.5);
    expect(snapSliderValue(33.1, 22, 60, 0.5)).toBe(33);
    expect(snapSliderValue(36.001, 22, 60, 1)).toBe(36);
  });

  it('never returns a value above the maximum even when the range is not a multiple of the step', () => {
    // Range 60..238 step 5: the grid is 60, 65, ..., 235; raw 238 must not yield 240.
    expect(snapSliderValue(238, 60, 238, 5)).toBe(238);
    expect(snapSliderValue(237.6, 60, 238, 5)).toBe(238);
  });

  it('returns the clamped value when the step is not positive', () => {
    expect(snapSliderValue(100, 60, 240, 0)).toBe(100);
    expect(snapSliderValue(100, 60, 240, -5)).toBe(100);
    expect(snapSliderValue(500, 60, 240, 0)).toBe(240);
  });
});
