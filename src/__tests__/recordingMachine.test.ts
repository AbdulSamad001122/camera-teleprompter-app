import {
  COUNTDOWN_SECONDS,
  initialRecordingState,
  isRecordingActive,
  isRecordingLocked,
  recordingReducer,
  type RecordingAction,
  type RecordingState,
} from '../engine/recordingMachine';

function run(actions: RecordingAction[], from: RecordingState = initialRecordingState): RecordingState {
  return actions.reduce(recordingReducer, from);
}

describe('recordingReducer', () => {
  it('walks the full happy path', () => {
    let state = recordingReducer(initialRecordingState, { type: 'START_COUNTDOWN' });
    expect(state).toEqual({ status: 'countdown', countdown: COUNTDOWN_SECONDS, startedAt: null });

    state = run([{ type: 'TICK' }, { type: 'TICK' }], state);
    expect(state.countdown).toBe(1);

    state = recordingReducer(state, { type: 'TICK' });
    expect(state.countdown).toBe(0);

    state = recordingReducer(state, { type: 'BEGIN_START' });
    expect(state).toEqual({ status: 'starting', countdown: null, startedAt: null });

    state = recordingReducer(state, { type: 'STARTED', at: 1234 });
    expect(state).toEqual({ status: 'recording', countdown: null, startedAt: 1234 });

    state = recordingReducer(state, { type: 'STOP' });
    expect(state.status).toBe('stopping');
    expect(state.startedAt).toBe(1234);

    state = recordingReducer(state, { type: 'FINALIZE' });
    expect(state.status).toBe('saving');

    state = recordingReducer(state, { type: 'FINISHED' });
    expect(state).toEqual(initialRecordingState);
  });

  it('accepts a custom countdown length and never goes negative', () => {
    let state = recordingReducer(initialRecordingState, { type: 'START_COUNTDOWN', seconds: 1 });
    expect(state.countdown).toBe(1);
    state = recordingReducer(state, { type: 'TICK' });
    expect(state.countdown).toBe(0);
    expect(recordingReducer(state, { type: 'TICK' }).countdown).toBe(0);
  });

  it('starts the countdown only from idle', () => {
    const countdown = run([{ type: 'START_COUNTDOWN' }]);
    expect(recordingReducer(countdown, { type: 'START_COUNTDOWN' })).toBe(countdown);
  });

  it('cancels only during the countdown', () => {
    const countdown = run([{ type: 'START_COUNTDOWN' }, { type: 'TICK' }]);
    expect(recordingReducer(countdown, { type: 'CANCEL_COUNTDOWN' })).toEqual(initialRecordingState);

    const recording = run([
      { type: 'START_COUNTDOWN', seconds: 0 },
      { type: 'BEGIN_START' },
      { type: 'STARTED', at: 10 },
    ]);
    expect(recordingReducer(recording, { type: 'CANCEL_COUNTDOWN' })).toBe(recording);
    expect(recordingReducer(initialRecordingState, { type: 'CANCEL_COUNTDOWN' })).toBe(
      initialRecordingState,
    );
  });

  it('ignores ticks outside the countdown', () => {
    expect(recordingReducer(initialRecordingState, { type: 'TICK' })).toBe(initialRecordingState);
    const zero = run([{ type: 'START_COUNTDOWN', seconds: 0 }]);
    expect(recordingReducer(zero, { type: 'TICK' })).toBe(zero);
  });

  it('begins starting only once the countdown reaches zero', () => {
    const countdown = run([{ type: 'START_COUNTDOWN' }]);
    expect(recordingReducer(countdown, { type: 'BEGIN_START' })).toBe(countdown);

    const starting = run([{ type: 'START_COUNTDOWN', seconds: 0 }, { type: 'BEGIN_START' }]);
    expect(recordingReducer(starting, { type: 'BEGIN_START' })).toBe(starting);
  });

  it('accepts STARTED only from starting', () => {
    const starting = run([{ type: 'START_COUNTDOWN', seconds: 0 }, { type: 'BEGIN_START' }]);
    const recording = recordingReducer(starting, { type: 'STARTED', at: 5 });
    expect(recordingReducer(starting, { type: 'STARTED', at: 6 }).startedAt).toBe(6);
    expect(recordingReducer(recording, { type: 'STARTED', at: 7 })).toBe(recording);
    expect(recordingReducer(initialRecordingState, { type: 'STARTED', at: 7 })).toBe(
      initialRecordingState,
    );
  });

  it('stops only while recording', () => {
    const recording = run([
      { type: 'START_COUNTDOWN', seconds: 0 },
      { type: 'BEGIN_START' },
      { type: 'STARTED', at: 1 },
    ]);
    const stopping = recordingReducer(recording, { type: 'STOP' });
    expect(stopping.status).toBe('stopping');
    expect(recordingReducer(stopping, { type: 'STOP' })).toBe(stopping);
    expect(recordingReducer(initialRecordingState, { type: 'STOP' })).toBe(initialRecordingState);
  });

  it('finalizes only from stopping and finishes only from saving', () => {
    const stopping = run([
      { type: 'START_COUNTDOWN', seconds: 0 },
      { type: 'BEGIN_START' },
      { type: 'STARTED', at: 1 },
      { type: 'STOP' },
    ]);
    const saving = recordingReducer(stopping, { type: 'FINALIZE' });
    expect(saving.status).toBe('saving');
    expect(recordingReducer(stopping, { type: 'FINALIZE' })).toEqual(saving);
    expect(recordingReducer(saving, { type: 'FINALIZE' })).toBe(saving);
    expect(recordingReducer(initialRecordingState, { type: 'FINALIZE' })).toBe(initialRecordingState);

    expect(recordingReducer(saving, { type: 'FINISHED' })).toEqual(initialRecordingState);
    expect(recordingReducer(stopping, { type: 'FINISHED' })).toBe(stopping);
    expect(recordingReducer(initialRecordingState, { type: 'FINISHED' })).toBe(initialRecordingState);
  });

  it('resets to idle on failure from every active state', () => {
    const activeStates: RecordingAction[][] = [
      [{ type: 'START_COUNTDOWN' }],
      [{ type: 'START_COUNTDOWN', seconds: 0 }, { type: 'BEGIN_START' }],
      [{ type: 'START_COUNTDOWN', seconds: 0 }, { type: 'BEGIN_START' }, { type: 'STARTED', at: 1 }],
      [
        { type: 'START_COUNTDOWN', seconds: 0 },
        { type: 'BEGIN_START' },
        { type: 'STARTED', at: 1 },
        { type: 'STOP' },
      ],
      [
        { type: 'START_COUNTDOWN', seconds: 0 },
        { type: 'BEGIN_START' },
        { type: 'STARTED', at: 1 },
        { type: 'STOP' },
        { type: 'FINALIZE' },
      ],
    ];
    for (const actions of activeStates) {
      const state = run(actions);
      expect(state.status).not.toBe('idle');
      expect(recordingReducer(state, { type: 'FAILED' })).toEqual(initialRecordingState);
    }
    expect(recordingReducer(initialRecordingState, { type: 'FAILED' })).toBe(initialRecordingState);
  });

  it('ignores unknown actions', () => {
    expect(recordingReducer(initialRecordingState, { type: 'NOPE' } as never)).toBe(
      initialRecordingState,
    );
  });
});

describe('restart', () => {
  it('goes from recording straight back to a fresh countdown', () => {
    const recording = { status: 'recording' as const, countdown: null, startedAt: 1000 };
    expect(recordingReducer(recording, { type: 'RESTART' })).toEqual({
      status: 'countdown',
      countdown: 3,
      startedAt: null,
    });
    expect(recordingReducer(recording, { type: 'RESTART', seconds: 5 }).countdown).toBe(5);
  });

  it('is ignored outside a recording', () => {
    expect(recordingReducer(initialRecordingState, { type: 'RESTART' })).toBe(
      initialRecordingState,
    );
    const stopping = { status: 'stopping' as const, countdown: null, startedAt: 1000 };
    expect(recordingReducer(stopping, { type: 'RESTART' })).toBe(stopping);
  });
});

describe('discard', () => {
  it('goes from recording straight to idle, and is ignored anywhere else', () => {
    const recording = { status: 'recording' as const, countdown: null, startedAt: 1000 };
    expect(recordingReducer(recording, { type: 'DISCARD' })).toEqual(initialRecordingState);
    const stopping = { status: 'stopping' as const, countdown: null, startedAt: 1000 };
    expect(recordingReducer(stopping, { type: 'DISCARD' })).toBe(stopping);
  });
});

describe('status helpers', () => {
  it('locks the controls in every non-idle state', () => {
    expect(isRecordingLocked('idle')).toBe(false);
    for (const status of ['countdown', 'starting', 'recording', 'stopping', 'saving'] as const) {
      expect(isRecordingLocked(status)).toBe(true);
    }
  });

  it('reports only recording as active capture', () => {
    expect(isRecordingActive('recording')).toBe(true);
    expect(isRecordingActive('stopping')).toBe(false);
    expect(isRecordingActive('idle')).toBe(false);
  });
});
