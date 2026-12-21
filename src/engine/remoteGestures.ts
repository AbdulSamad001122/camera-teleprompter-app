/**
 * Turns raw key-down / key-up events from a Bluetooth shutter remote into the
 * gestures the app uses:
 *
 * - press:  one short click — start / stop recording. Reported DOUBLE_MS after
 *           the click, once it is clear no second click is coming.
 * - double: two quick clicks — throw the take away and start again. The second
 *           click counts however long it is held (never a press + hold).
 * - hold:   the button kept down for HOLD_MS — fires once, while still held,
 *           so the user feels it work without waiting to let go.
 *
 * Remotes are noisy: many send two different keys for one click (Volume Up
 * and Enter, for iOS and Android at once), and held keys auto-repeat. So only
 * the first key that goes down starts a click, repeats are ignored, and a
 * DIFFERENT key arriving within DUPLICATE_MS of a click is the same click
 * reported twice. The SAME key again is a real second click (a double),
 * unless it comes back within BOUNCE_MS — too fast for a finger.
 */

export const REMOTE_HOLD_MS = 600;
export const REMOTE_DOUBLE_MS = 350;
// Longer than DOUBLE_MS: a remote's late second key must never pass for the
// second click of a double (that would throw a good take away).
export const REMOTE_DUPLICATE_MS = 450;
export const REMOTE_BOUNCE_MS = 50;

export type RemoteGesture = 'press' | 'double' | 'hold';

export interface RemoteKeyInput {
  action: 'down' | 'up';
  keyCode: number;
  repeatCount: number;
}

export interface RemoteGestureTimers {
  setTimeout: (callback: () => void, ms: number) => unknown;
  clearTimeout: (handle: unknown) => void;
  now: () => number;
}

export interface RemoteGestureDetector {
  handle: (event: RemoteKeyInput) => void;
  /** Forget a half-finished gesture (e.g. the app went to the background). */
  reset: () => void;
}

export function createRemoteGestureDetector(
  onGesture: (gesture: RemoteGesture) => void,
  timers: RemoteGestureTimers,
  {
    holdMs = REMOTE_HOLD_MS,
    doubleMs = REMOTE_DOUBLE_MS,
    duplicateMs = REMOTE_DUPLICATE_MS,
    bounceMs = REMOTE_BOUNCE_MS,
  } = {},
): RemoteGestureDetector {
  // The key of the click that is down right now.
  let activeKey: number | null = null;
  let holdTimer: unknown = null;
  let held = false;
  // A first click is waiting to see whether a second one follows.
  let pendingPress: unknown = null;
  // The click now down is the second of a double.
  let secondClick = false;
  // The key and end time of the last click, to tell a remote's duplicate
  // report apart from a real second click.
  let lastKey: number | null = null;
  let lastEndAt = Number.NEGATIVE_INFINITY;
  // A duplicate key went down; ignore it until it comes back up.
  const ignoredKeys = new Set<number>();
  // The click is over but its duplicate key is still down: the double window
  // waits until that key comes up too.
  let pendingOnDuplicate = false;

  const clearHold = () => {
    if (holdTimer !== null) timers.clearTimeout(holdTimer);
    holdTimer = null;
  };
  const clearPending = () => {
    if (pendingPress !== null) timers.clearTimeout(pendingPress);
    pendingPress = null;
  };

  const startPending = () => {
    pendingPress = timers.setTimeout(() => {
      pendingPress = null;
      onGesture('press');
    }, doubleMs);
  };

  const reset = () => {
    clearHold();
    clearPending();
    pendingOnDuplicate = false;
    activeKey = null;
    held = false;
    secondClick = false;
    ignoredKeys.clear();
  };

  const handle = (event: RemoteKeyInput) => {
    const { action, keyCode, repeatCount } = event;

    if (action === 'down') {
      // Auto-repeat of a held key: the hold timer is already running.
      if (repeatCount > 0 || keyCode === activeKey) return;
      const sinceLast = timers.now() - lastEndAt;
      // A second key while one is down, another key right after a click, or
      // the same key bouncing: the same physical click reported twice.
      if (
        activeKey !== null ||
        (keyCode !== lastKey && sinceLast < duplicateMs) ||
        (keyCode === lastKey && sinceLast < bounceMs)
      ) {
        ignoredKeys.add(keyCode);
        if (activeKey === null && pendingPress !== null) {
          clearPending();
          pendingOnDuplicate = true;
        }
        return;
      }
      activeKey = keyCode;
      held = false;
      secondClick = pendingPress !== null || pendingOnDuplicate;
      pendingOnDuplicate = false;
      clearPending();
      // The second click of a double is reported on release, never as a hold.
      if (secondClick) return;
      holdTimer = timers.setTimeout(() => {
        holdTimer = null;
        if (activeKey === null) return;
        held = true;
        onGesture('hold');
      }, holdMs);
      return;
    }

    // action === 'up'
    if (ignoredKeys.delete(keyCode)) {
      // The duplicate key of a click that already ended (some remotes send
      // the second key late, or one key as a short pulse and the other for as
      // long as the button is down): the click really ends now.
      if (pendingOnDuplicate && ignoredKeys.size === 0) {
        pendingOnDuplicate = false;
        lastEndAt = timers.now();
        startPending();
      }
      return;
    }
    if (keyCode !== activeKey) return;
    const wasHeld = held;
    const wasSecond = secondClick;
    clearHold();
    activeKey = null;
    held = false;
    secondClick = false;
    lastKey = keyCode;
    lastEndAt = timers.now();
    if (wasHeld) return;
    if (wasSecond) {
      onGesture('double');
      return;
    }
    startPending();
  };

  return { handle, reset };
}
