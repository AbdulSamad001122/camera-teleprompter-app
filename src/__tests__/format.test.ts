import { formatDay, formatDuration, formatWordCount } from '../utils/format';

describe('formatDuration', () => {
  it('formats minutes and seconds', () => {
    expect(formatDuration(0)).toBe('0:00');
    expect(formatDuration(5)).toBe('0:05');
    expect(formatDuration(12)).toBe('0:12');
    expect(formatDuration(60)).toBe('1:00');
    expect(formatDuration(125)).toBe('2:05');
    expect(formatDuration(3599)).toBe('59:59');
  });

  it('adds an hours segment for long recordings', () => {
    expect(formatDuration(3600)).toBe('1:00:00');
    expect(formatDuration(3725)).toBe('1:02:05');
  });

  it('floors fractional seconds', () => {
    expect(formatDuration(59.9)).toBe('0:59');
  });

  it('collapses negative and invalid input to zero', () => {
    expect(formatDuration(-5)).toBe('0:00');
    expect(formatDuration(Number.NaN)).toBe('0:00');
    expect(formatDuration(Number.POSITIVE_INFINITY)).toBe('0:00');
  });
});

describe('formatWordCount', () => {
  it('pluralises correctly', () => {
    expect(formatWordCount(0)).toBe('0 words');
    expect(formatWordCount(1)).toBe('1 word');
    expect(formatWordCount(2)).toBe('2 words');
    expect(formatWordCount(250)).toBe('250 words');
  });
});

it('names a day relative to today', () => {
  const now = new Date(2027, 0, 1, 9).getTime();
  expect(formatDay(new Date(2027, 0, 1, 1).getTime(), now)).toBe('Today');
  expect(formatDay(new Date(2026, 11, 31, 23).getTime(), now)).toBe('Yesterday');
  expect(formatDay(new Date(2026, 11, 24).getTime(), now)).toBe('24 Dec 2026');
  expect(formatDay(new Date(2027, 0, 1).getTime(), new Date(2027, 5, 1).getTime())).toBe('1 Jan');
  expect(formatDay(0, now)).toBe('');
});
