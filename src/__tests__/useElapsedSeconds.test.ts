import { act, renderHook } from '@testing-library/react-native';

import { useElapsedSeconds } from '../hooks/useElapsedSeconds';

async function tick(ms: number): Promise<void> {
  await act(async () => {
    jest.advanceTimersByTime(ms);
  });
}

describe('useElapsedSeconds', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(1_000_000);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('returns 0 when there is no active take', async () => {
    const { result } = await renderHook(() => useElapsedSeconds(null, false));
    expect(result.current).toBe(0);
    await tick(5000);
    expect(result.current).toBe(0);
  });

  it('counts whole seconds while running and freezes when stopped', async () => {
    const startedAt = Date.now();
    const { result, rerender } = await renderHook(
      ({ startedAt: start, running }: { startedAt: number | null; running: boolean }) =>
        useElapsedSeconds(start, running),
      { initialProps: { startedAt: startedAt as number | null, running: true } },
    );

    expect(result.current).toBe(0);
    await tick(250);
    expect(result.current).toBe(0);
    await tick(1000);
    expect(result.current).toBe(1);
    await tick(1700);
    expect(result.current).toBe(2);

    // Stopping freezes the displayed value even though time keeps passing.
    await rerender({ startedAt, running: false });
    await tick(5000);
    expect(result.current).toBe(2);
  });

  it('shows 0 right away when a new take starts later', async () => {
    const firstStart = Date.now();
    const { result, rerender } = await renderHook(
      ({ startedAt, running }: { startedAt: number | null; running: boolean }) =>
        useElapsedSeconds(startedAt, running),
      { initialProps: { startedAt: firstStart as number | null, running: true } },
    );

    await tick(3250);
    expect(result.current).toBe(3);

    // Pause for a while, then start a new take. The clock value from the
    // previous take is stale relative to the new start time; the hook must
    // show 0 rather than a negative value or jump.
    await rerender({ startedAt: firstStart, running: false });
    await tick(10_000);
    const secondStart = Date.now();
    await rerender({ startedAt: secondStart, running: true });
    expect(result.current).toBe(0);

    await tick(1000);
    expect(result.current).toBe(1);
  });

  it('cleans up its interval on unmount', async () => {
    const startedAt = Date.now();
    const clearIntervalSpy = jest.spyOn(globalThis, 'clearInterval');
    const { result, unmount } = await renderHook(() =>
      useElapsedSeconds(startedAt, true),
    );
    await tick(1000);
    expect(result.current).toBe(1);

    await unmount();
    expect(clearIntervalSpy).toHaveBeenCalled();
  });
});
