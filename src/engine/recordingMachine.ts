/**
 * Explicit state machine for a recording take:
 *
 *   idle -> countdown -> starting -> recording -> stopping -> saving -> idle
 *              |   ^                   |
 *              |   +---- restart ------+   (take discarded, not saved)
 *              +--- cancel ----------->+--- failure / discard ---> idle
 *
 * Every transition is guarded, so late native callbacks or double taps can
 * never move the UI into an illegal state.
 */

export const COUNTDOWN_SECONDS = 3;

export type RecordingStatus = 'idle' | 'countdown' | 'starting' | 'recording' | 'stopping' | 'saving';

export interface RecordingState {
  status: RecordingStatus;
  /** Seconds left on the pre-roll countdown, or null outside the countdown. */
  countdown: number | null;
  /** Epoch milliseconds when the native recorder actually started. */
  startedAt: number | null;
}

export type RecordingAction =
  | { type: 'START_COUNTDOWN'; seconds?: number }
  | { type: 'TICK' }
  | { type: 'CANCEL_COUNTDOWN' }
  | { type: 'BEGIN_START' }
  | { type: 'STARTED'; at: number }
  /** Move the start time forward by a paused span so the timer skips it. */
  | { type: 'SHIFT_START'; by: number }
  | { type: 'STOP' }
  /** Throw the current take away and count down to a new one. */
  | { type: 'RESTART'; seconds?: number }
  /** Throw the current take away and go back to idle. */
  | { type: 'DISCARD' }
  | { type: 'FINALIZE' }
  | { type: 'FINISHED' }
  | { type: 'FAILED' };

export const initialRecordingState: RecordingState = {
  status: 'idle',
  countdown: null,
  startedAt: null,
};

export function recordingReducer(state: RecordingState, action: RecordingAction): RecordingState {
  switch (action.type) {
    case 'START_COUNTDOWN': {
      if (state.status !== 'idle') return state;
      const seconds = action.seconds ?? COUNTDOWN_SECONDS;
      return { status: 'countdown', countdown: Math.max(0, Math.floor(seconds)), startedAt: null };
    }
    case 'TICK': {
      if (state.status !== 'countdown' || state.countdown === null || state.countdown <= 0) return state;
      return { ...state, countdown: state.countdown - 1 };
    }
    case 'CANCEL_COUNTDOWN': {
      // While starting, nothing is being recorded yet.
      if (state.status !== 'countdown' && state.status !== 'starting') return state;
      return initialRecordingState;
    }
    case 'BEGIN_START': {
      if (state.status !== 'countdown' || state.countdown !== 0) return state;
      return { status: 'starting', countdown: null, startedAt: null };
    }
    case 'SHIFT_START': {
      if (state.startedAt === null || !(action.by > 0)) return state;
      return { ...state, startedAt: state.startedAt + action.by };
    }
    case 'STARTED': {
      if (state.status !== 'starting') return state;
      return { status: 'recording', countdown: null, startedAt: action.at };
    }
    case 'STOP': {
      if (state.status !== 'recording') return state;
      return { ...state, status: 'stopping' };
    }
    case 'RESTART': {
      if (state.status !== 'recording') return state;
      const seconds = action.seconds ?? COUNTDOWN_SECONDS;
      return { status: 'countdown', countdown: Math.max(0, Math.floor(seconds)), startedAt: null };
    }
    case 'DISCARD': {
      if (state.status !== 'recording') return state;
      return initialRecordingState;
    }
    case 'FINALIZE': {
      if (state.status !== 'stopping') return state;
      return { ...state, status: 'saving' };
    }
    case 'FINISHED': {
      if (state.status !== 'saving') return state;
      return initialRecordingState;
    }
    case 'FAILED': {
      if (state.status === 'idle') return state;
      return initialRecordingState;
    }
    default:
      return state;
  }
}

/** True while a take is being set up, recorded, or saved (controls locked). */
export function isRecordingLocked(status: RecordingStatus): boolean {
  return status !== 'idle';
}

export function isRecordingActive(status: RecordingStatus): boolean {
  return status === 'recording';
}
