import { formatRoll, isLevel, rollFromGravity, smoothRoll } from '../engine/level';

const deg = (d: number) => (d * Math.PI) / 180;

describe('camera level', () => {
  it('reads an upright phone as level on Android (y = +1) and iOS (y = −1)', () => {
    expect(rollFromGravity(0, 1)).toBe(0);
    expect(rollFromGravity(0, -1)).toBe(0);
  });

  it('gives the same signed angle for both sign conventions', () => {
    // Phone turned 10° clockwise. Android reports the push-back from gravity…
    const android = rollFromGravity(-Math.sin(deg(10)), Math.cos(deg(10)));
    // …iOS reports gravity itself: the same vector, reversed.
    const ios = rollFromGravity(Math.sin(deg(10)), -Math.cos(deg(10)));
    expect(android).toBeCloseTo(10, 5);
    expect(ios).toBeCloseTo(10, 5);
    expect(rollFromGravity(Math.sin(deg(25)), Math.cos(deg(25)))).toBeCloseTo(-25, 5);
  });

  it('has no angle while the phone lies flat or the reading is broken', () => {
    expect(rollFromGravity(0.1, 0.2)).toBeNull();
    expect(rollFromGravity(Number.NaN, 1)).toBeNull();
  });

  it('smooths readings and resets when the angle is unknown', () => {
    expect(smoothRoll(null, 8)).toBe(8);
    expect(smoothRoll(0, 8)).toBeCloseTo(2, 5);
    expect(smoothRoll(5, null)).toBeNull();
  });

  it('counts within one degree as level and shows whole degrees without a sign', () => {
    expect(isLevel(0.9)).toBe(true);
    expect(isLevel(-1)).toBe(true);
    expect(isLevel(1.2)).toBe(false);
    expect(formatRoll(-3.6)).toBe('4°');
    expect(formatRoll(2.2)).toBe('2°');
  });
});
