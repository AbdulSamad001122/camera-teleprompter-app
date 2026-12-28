import {
  createRemoteGestureDetector,
  REMOTE_BOUNCE_MS,
  REMOTE_DELETE_HOLD_MS,
  REMOTE_DUPLICATE_MS,
  REMOTE_HOLD_MS,
  REMOTE_LONG_HOLD_MS,
  type RemoteGesture,
  type RemoteKeyInput,
} from '../engine/remoteGestures';

const VOLUME_UP = 24;
const VOLUME_DOWN = 25;
const ENTER = 66;

function setup() {
  jest.useFakeTimers();
  const gestures: RemoteGesture[] = [];
  const detector = createRemoteGestureDetector((gesture) => gestures.push(gesture), {
    setTimeout: (callback, ms) => setTimeout(callback, ms),
    clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
    now: () => Date.now(),
  });
  const down = (keyCode = VOLUME_UP, extra: Partial<RemoteKeyInput> = {}) =>
    detector.handle({ action: 'down', keyCode, repeatCount: 0, ...extra });
  const up = (keyCode = VOLUME_UP, extra: Partial<RemoteKeyInput> = {}) =>
    detector.handle({ action: 'up', keyCode, repeatCount: 0, ...extra });
  const click = (keyCode = VOLUME_UP) => {
    down(keyCode);
    up(keyCode);
  };
  /** Keep the key down for `ms`, repeating like Android does. */
  const keepHolding = (ms: number) => {
    for (let passed = 0; passed < ms; passed += 50) {
      jest.advanceTimersByTime(50);
      down(VOLUME_UP, { repeatCount: 1 + passed / 50 });
    }
  };
  return { gestures, detector, down, up, click, keepHolding };
}

afterEach(() => {
  jest.useRealTimers();
});

describe('remote gestures', () => {
  it('reports a click as a press the moment the button comes up', () => {
    const { gestures, down, up } = setup();
    down();
    jest.advanceTimersByTime(120);
    expect(gestures).toEqual([]);
    up();
    expect(gestures).toEqual(['press']);
    jest.advanceTimersByTime(5000);
    expect(gestures).toEqual(['press']);
  });

  it('reports a hold while the button is down, and no press on release', () => {
    const { gestures, down, up, keepHolding } = setup();
    down();
    keepHolding(REMOTE_HOLD_MS - 50);
    expect(gestures).toEqual([]);
    keepHolding(50);
    expect(gestures).toEqual(['hold']);
    keepHolding(REMOTE_LONG_HOLD_MS - REMOTE_HOLD_MS - 50);
    up();
    jest.advanceTimersByTime(5000);
    expect(gestures).toEqual(['hold']);
  });

  it('reports a long hold once, and never a press with it', () => {
    const { gestures, down, up, keepHolding } = setup();
    down();
    keepHolding(REMOTE_LONG_HOLD_MS);
    expect(gestures).toEqual(['hold', 'longHold']);
    keepHolding(REMOTE_DELETE_HOLD_MS - REMOTE_LONG_HOLD_MS - 50);
    up();
    jest.advanceTimersByTime(5000);
    expect(gestures).toEqual(['hold', 'longHold']);
  });

  it('reports a delete hold once when the button stays down after the long hold', () => {
    const { gestures, down, up, keepHolding } = setup();
    down();
    keepHolding(REMOTE_DELETE_HOLD_MS);
    expect(gestures).toEqual(['hold', 'longHold', 'deleteHold']);
    keepHolding(3000);
    up();
    jest.advanceTimersByTime(5000);
    expect(gestures).toEqual(['hold', 'longHold', 'deleteHold']);
  });

  it('does not take a key-up lost after the long hold for a delete hold', () => {
    const { gestures, down, keepHolding } = setup();
    down();
    keepHolding(REMOTE_LONG_HOLD_MS + 100);
    jest.advanceTimersByTime(5000);
    expect(gestures).toEqual(['hold', 'longHold']);
  });

  it('also reports a long hold from a phone that sends no key repeats', () => {
    const { gestures, down } = setup();
    down();
    jest.advanceTimersByTime(REMOTE_LONG_HOLD_MS);
    expect(gestures).toEqual(['hold', 'longHold']);
  });

  it('does not take a lost key-up for a long hold', () => {
    const { gestures, down, keepHolding } = setup();
    down();
    keepHolding(700);
    // The repeats stop, but no key-up arrives.
    jest.advanceTimersByTime(5000);
    expect(gestures).toEqual(['hold']);
  });

  it('counts the next click even when the last key-up was lost', () => {
    const { gestures, down, click } = setup();
    down();
    jest.advanceTimersByTime(300);
    click();
    expect(gestures).toEqual(['press']);
    jest.advanceTimersByTime(5000);
    expect(gestures).toEqual(['press']);

    // Also when the remote's other key is the one that got stuck.
    down(ENTER);
    jest.advanceTimersByTime(1000);
    click(VOLUME_UP);
    expect(gestures).toEqual(['press', 'hold', 'press']);
  });

  it('treats two keys sent for one click as one press, in any order', () => {
    const { gestures, down, up, click } = setup();
    down(VOLUME_UP);
    down(ENTER);
    up(VOLUME_UP);
    up(ENTER);
    jest.advanceTimersByTime(1000);
    expect(gestures).toEqual(['press']);

    down(VOLUME_UP);
    down(ENTER);
    up(ENTER);
    up(VOLUME_UP);
    jest.advanceTimersByTime(1000);
    expect(gestures).toEqual(['press', 'press']);

    // The second key after the first is released, even late.
    click(VOLUME_UP);
    jest.advanceTimersByTime(REMOTE_DUPLICATE_MS - 1);
    click(ENTER);
    jest.advanceTimersByTime(1000);
    expect(gestures).toEqual(['press', 'press', 'press']);

    // A second key whose key-up is lost does not block the following clicks.
    click(VOLUME_UP);
    down(ENTER);
    jest.advanceTimersByTime(1000);
    click(ENTER);
    expect(gestures).toHaveLength(5);
  });

  it('ignores a bouncing button but counts quick real clicks', () => {
    const { gestures, click } = setup();
    click();
    jest.advanceTimersByTime(REMOTE_BOUNCE_MS - 1);
    click();
    expect(gestures).toEqual(['press']);
    jest.advanceTimersByTime(150);
    click();
    expect(gestures).toEqual(['press', 'press']);
  });

  it('goes by when the keys moved, not when a busy app got to them', () => {
    const { gestures, down, up } = setup();
    // Two clicks 200 ms apart, handled at the same instant.
    down(VOLUME_UP, { eventTime: 1000 });
    up(VOLUME_UP, { eventTime: 1080 });
    down(VOLUME_UP, { eventTime: 1280 });
    up(VOLUME_UP, { eventTime: 1360 });
    expect(gestures).toEqual(['press', 'press']);
    // A hold whose timer never got to run is a hold, not a press (which
    // would stop and save the take).
    down(VOLUME_UP, { eventTime: 5000 });
    up(VOLUME_UP, { eventTime: 6000 });
    expect(gestures).toEqual(['press', 'press', 'hold']);
  });

  it('counts clicks that the phone flags as cancelled', () => {
    // As logged on a TECNO KL7: every click of the remote, 89 ms long.
    const { gestures, down, up } = setup();
    for (let click = 0; click < 3; click += 1) {
      down();
      jest.advanceTimersByTime(89);
      up(VOLUME_UP, { canceled: true });
      jest.advanceTimersByTime(900);
    }
    expect(gestures).toEqual(['press', 'press', 'press']);
  });

  it('ignores the volume key of a screenshot, a stray key-up and a reset gesture', () => {
    const { gestures, detector, down, up, click } = setup();
    down(VOLUME_DOWN);
    up(VOLUME_DOWN, { canceled: true });
    up();
    expect(gestures).toEqual([]);

    jest.advanceTimersByTime(1000);
    down();
    detector.reset();
    jest.advanceTimersByTime(REMOTE_LONG_HOLD_MS * 2);
    up();
    expect(gestures).toEqual([]);

    click();
    expect(gestures).toEqual(['press']);
  });
});
