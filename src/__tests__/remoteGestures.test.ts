import {
  createRemoteGestureDetector,
  REMOTE_BOUNCE_MS,
  REMOTE_DOUBLE_MS,
  REMOTE_DUPLICATE_MS,
  REMOTE_HOLD_MS,
  type RemoteGesture,
} from '../engine/remoteGestures';

const VOLUME_UP = 24;
const ENTER = 66;

function setup() {
  jest.useFakeTimers();
  const gestures: RemoteGesture[] = [];
  const detector = createRemoteGestureDetector((gesture) => gestures.push(gesture), {
    setTimeout: (callback, ms) => setTimeout(callback, ms),
    clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
    now: () => Date.now(),
  });
  const down = (keyCode = VOLUME_UP, repeatCount = 0) =>
    detector.handle({ action: 'down', keyCode, repeatCount });
  const up = (keyCode = VOLUME_UP) => detector.handle({ action: 'up', keyCode, repeatCount: 0 });
  const click = (keyCode = VOLUME_UP) => {
    down(keyCode);
    up(keyCode);
  };
  return { gestures, detector, down, up, click };
}

afterEach(() => {
  jest.useRealTimers();
});

describe('remote gestures', () => {
  it('reports a short click as a press once no second click follows', () => {
    const { gestures, down, up } = setup();
    down();
    jest.advanceTimersByTime(120);
    up();
    expect(gestures).toEqual([]);
    jest.advanceTimersByTime(REMOTE_DOUBLE_MS - 1);
    expect(gestures).toEqual([]);
    jest.advanceTimersByTime(1);
    expect(gestures).toEqual(['press']);
  });

  it('reports two quick clicks as one double press, with no press', () => {
    const { gestures, click } = setup();
    click();
    jest.advanceTimersByTime(150);
    click();
    expect(gestures).toEqual(['double']);
    jest.advanceTimersByTime(2000);
    expect(gestures).toEqual(['double']);
  });

  it('treats clicks further apart than the double window as two presses', () => {
    const { gestures, click } = setup();
    click();
    jest.advanceTimersByTime(REMOTE_DOUBLE_MS);
    click();
    jest.advanceTimersByTime(REMOTE_DOUBLE_MS);
    expect(gestures).toEqual(['press', 'press']);
  });

  it('a double press from a remote that sends two keys per click', () => {
    const { gestures, down, up } = setup();
    down(VOLUME_UP);
    down(ENTER);
    up(VOLUME_UP);
    up(ENTER);
    jest.advanceTimersByTime(120);
    down(VOLUME_UP);
    up(VOLUME_UP);
    // Its second key, just after: still the same click.
    down(ENTER);
    up(ENTER);
    jest.advanceTimersByTime(2000);
    expect(gestures).toEqual(['double']);
  });

  it('reports a hold once, while the button is still down, and no press on release', () => {
    const { gestures, down, up } = setup();
    down();
    jest.advanceTimersByTime(REMOTE_HOLD_MS - 1);
    expect(gestures).toEqual([]);
    jest.advanceTimersByTime(1);
    expect(gestures).toEqual(['hold']);
    // Auto-repeat while held changes nothing.
    down(VOLUME_UP, 1);
    down(VOLUME_UP, 2);
    jest.advanceTimersByTime(2000);
    up();
    jest.advanceTimersByTime(2000);
    expect(gestures).toEqual(['hold']);
  });

  it('a double whose second click is held long is still a double (never press + hold)', () => {
    const { gestures, click, down, up } = setup();
    click();
    jest.advanceTimersByTime(150);
    down();
    jest.advanceTimersByTime(REMOTE_HOLD_MS * 2);
    expect(gestures).toEqual([]);
    up();
    expect(gestures).toEqual(['double']);
    jest.advanceTimersByTime(2000);
    expect(gestures).toEqual(['double']);
  });

  it("never turns one click into a double when the remote's second key lags", () => {
    const { gestures, down, up } = setup();
    down(VOLUME_UP);
    up(VOLUME_UP);
    // Second key of the SAME click, late — inside the double window.
    jest.advanceTimersByTime(300);
    down(ENTER);
    up(ENTER);
    jest.advanceTimersByTime(2000);
    expect(gestures).toEqual(['press']);
  });

  it('a late second key after a real double does not add an extra press', () => {
    const { gestures, down, up, click } = setup();
    click(VOLUME_UP);
    jest.advanceTimersByTime(150);
    click(VOLUME_UP);
    expect(gestures).toEqual(['double']);
    jest.advanceTimersByTime(300);
    down(ENTER);
    up(ENTER);
    jest.advanceTimersByTime(2000);
    expect(gestures).toEqual(['double']);
  });

  it('waits for a duplicate key that stays down before deciding press or double', () => {
    // One key as a short pulse, the other for as long as the button is down.
    const { gestures, down, up } = setup();
    down(VOLUME_UP);
    up(VOLUME_UP);
    jest.advanceTimersByTime(5);
    down(ENTER);
    jest.advanceTimersByTime(800);
    expect(gestures).toEqual([]);
    up(ENTER);
    // Second click of a double, 150 ms after the button really came up.
    jest.advanceTimersByTime(150);
    down(VOLUME_UP);
    up(VOLUME_UP);
    jest.advanceTimersByTime(5);
    down(ENTER);
    up(ENTER);
    jest.advanceTimersByTime(2000);
    expect(gestures).toEqual(['double']);
  });

  it('treats two keys sent for one click (volume up + enter) as one press', () => {
    const { gestures, down, up } = setup();
    down(VOLUME_UP);
    down(ENTER);
    up(VOLUME_UP);
    up(ENTER);
    jest.advanceTimersByTime(1000);
    expect(gestures).toEqual(['press']);

    // Some remotes send the second key just after the first one is released.
    down(VOLUME_UP);
    up(VOLUME_UP);
    down(ENTER);
    up(ENTER);
    jest.advanceTimersByTime(1000);
    expect(gestures).toEqual(['press', 'press']);
  });

  it('ignores the same key bouncing straight back; another key counts again after the duplicate window', () => {
    const { gestures, click } = setup();
    click();
    jest.advanceTimersByTime(REMOTE_BOUNCE_MS - 1);
    click();
    jest.advanceTimersByTime(1000);
    expect(gestures).toEqual(['press']);

    click(VOLUME_UP);
    jest.advanceTimersByTime(REMOTE_DUPLICATE_MS);
    click(ENTER);
    jest.advanceTimersByTime(1000);
    expect(gestures).toEqual(['press', 'press', 'press']);
  });

  it('ignores a stray key-up and forgets a half-finished gesture on reset', () => {
    const { gestures, detector, down, up, click } = setup();
    up();
    expect(gestures).toEqual([]);

    down();
    detector.reset();
    jest.advanceTimersByTime(REMOTE_HOLD_MS * 2);
    up();
    expect(gestures).toEqual([]);

    // A click waiting for its double is dropped too.
    click();
    detector.reset();
    jest.advanceTimersByTime(1000);
    expect(gestures).toEqual([]);

    click();
    jest.advanceTimersByTime(1000);
    expect(gestures).toEqual(['press']);
  });
});
