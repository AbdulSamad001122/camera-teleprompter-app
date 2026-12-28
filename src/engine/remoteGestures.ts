/**
 * Turns raw key-down / key-up events from a Bluetooth shutter remote into the
 * gestures the app uses:
 *
 * - press:    one short click — start / stop recording. Reported as soon as
 *             the button comes up; there is no second click to wait for.
 * - hold:     the button kept down for HOLD_MS — stop / resume the script.
 * - longHold: still down at LONG_HOLD_MS — throw the take away and start
 *             again. Always follows a hold.
 * - deleteHold: still down at DELETE_HOLD_MS — throw the take away and do not
 *             start again. Always follows a long hold.
 *
 * Holds fire while the button is still down, so the user feels them work
 * without waiting to let go, and a hold never also counts as a press: a
 * restart can not be mistaken for a stop, however the timing works out.
 *
 * Remotes are noisy: many send two different keys for one click (Volume Up
 * and Enter, for iOS and Android at once), and held keys auto-repeat. So only
 * the first key that goes down starts a click, repeats are ignored, and a
 * DIFFERENT key arriving within DUPLICATE_MS of a click is the same click
 * reported twice. The SAME key again is a new click, unless it comes back
 * within BOUNCE_MS — too fast for a finger.
 *
 * Key-ups can get lost on the way (a Bluetooth hiccup). A lost one must never
 * swallow later clicks, nor look like a button held long enough to restart.
 */

export const REMOTE_HOLD_MS = 600;
export const REMOTE_LONG_HOLD_MS = 2000;
/** Before the 3 second countdown a long hold starts has run out. */
export const REMOTE_DELETE_HOLD_MS = 4000;
export const REMOTE_DUPLICATE_MS = 450;
export const REMOTE_BOUNCE_MS = 50;
/**
 * Android repeats a held key about 20 times a second. If the repeats came and
 * then stopped for this long, the button is no longer down.
 */
export const REMOTE_REPEAT_LOST_MS = 500;

/**
 * Power + Volume Down takes a screenshot, and Android then cancels the volume
 * key: that must not start or stop a take.
 */
const VOLUME_DOWN = 25;

export type RemoteGesture = 'press' | 'hold' | 'longHold' | 'deleteHold';

export interface RemoteKeyInput {
  action: 'down' | 'up';
  keyCode: number;
  repeatCount: number;
  /**
   * When the key moved, in ms on the phone's own clock. Unlike the time it is
   * handled here, it is right even if the app was busy. Missing in older builds.
   */
  eventTime?: number;
  /**
   * Android flagged the key-up as cancelled. Some phones do that to every click
   * of a remote, so it only means something for Volume Down (see below).
   */
  canceled?: boolean;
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
    longHoldMs = REMOTE_LONG_HOLD_MS,
    deleteHoldMs = REMOTE_DELETE_HOLD_MS,
    duplicateMs = REMOTE_DUPLICATE_MS,
    bounceMs = REMOTE_BOUNCE_MS,
    repeatLostMs = REMOTE_REPEAT_LOST_MS,
    /** The button went down; its gesture follows. */
    onDown = (): void => {},
  } = {},
): RemoteGestureDetector {
  // The key of the click that is down right now, and since when.
  let activeKey: number | null = null;
  let downAt = 0;
  let held = false;
  let holdTimer: unknown = null;
  let longHoldTimer: unknown = null;
  let deleteHoldTimer: unknown = null;
  // When the held key last repeated (handling time); null if it never did.
  let lastRepeatAt: number | null = null;
  // The key and end time of the last click, to tell a remote's duplicate
  // report apart from a real new click.
  let lastKey: number | null = null;
  let lastEndAt = Number.NEGATIVE_INFINITY;

  const endClick = () => {
    if (holdTimer !== null) timers.clearTimeout(holdTimer);
    if (longHoldTimer !== null) timers.clearTimeout(longHoldTimer);
    if (deleteHoldTimer !== null) timers.clearTimeout(deleteHoldTimer);
    holdTimer = null;
    longHoldTimer = null;
    deleteHoldTimer = null;
    activeKey = null;
    held = false;
    lastRepeatAt = null;
  };

  // The repeats came and then stopped: the key-up got lost on the way.
  const keyUpLost = () =>
    lastRepeatAt !== null && timers.now() - lastRepeatAt > repeatLostMs;

  const handle = (event: RemoteKeyInput) => {
    const { action, keyCode, repeatCount } = event;
    const time = event.eventTime ?? timers.now();

    if (action === 'down') {
      // Auto-repeat of a held key: the hold timers are already running.
      if (repeatCount > 0) {
        if (keyCode === activeKey) lastRepeatAt = timers.now();
        return;
      }
      if (activeKey !== null) {
        // Soon after the first key: the remote's second key for this click.
        // The same key at once: a bouncing button.
        if (time - downAt < (keyCode === activeKey ? bounceMs : duplicateMs)) return;
        // Otherwise the last key-up never arrived: this is a new click.
        endClick();
      } else if (time - lastEndAt < (keyCode === lastKey ? bounceMs : duplicateMs)) {
        return;
      }
      activeKey = keyCode;
      downAt = time;
      onDown();
      holdTimer = timers.setTimeout(() => {
        holdTimer = null;
        held = true;
        onGesture('hold');
      }, holdMs);
      longHoldTimer = timers.setTimeout(() => {
        longHoldTimer = null;
        if (keyUpLost()) return;
        onGesture('longHold');
        // Counted from the long hold, so the two can never run together.
        deleteHoldTimer = timers.setTimeout(() => {
          deleteHoldTimer = null;
          if (!keyUpLost()) onGesture('deleteHold');
        }, deleteHoldMs - longHoldMs);
      }, longHoldMs);
      return;
    }

    // action === 'up'. Any other key is a duplicate, or its click is over.
    if (keyCode !== activeKey) return;
    const wasHeld = held;
    const duration = time - downAt;
    endClick();
    lastKey = keyCode;
    lastEndAt = time;
    if (wasHeld || (event.canceled && keyCode === VOLUME_DOWN)) return;
    // Held long enough, but the app was too busy to notice in time.
    onGesture(duration >= holdMs ? 'hold' : 'press');
  };

  return { handle, reset: endClick };
}
