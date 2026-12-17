/**
 * Tiny observable store for the on-device scroll diagnostics panel.
 *
 * Components publish a few numbers as they change; the panel subscribes only
 * while it is open, so nothing in the normal UI re-renders because of this.
 */
export interface ScrollDiagnostics {
  status: string;
  recording: boolean;
  holding: boolean;
  paused: boolean;
  reachedEnd: boolean;
  wpm: number;
  fontSize: number;
  wordCount: number;
  paceWordCount: number;
  viewportWidth: number;
  viewportHeight: number;
  textHeight: number;
  estimatedTextHeight: number;
  scrollableHeight: number;
  offset: number;
  pxPerSec: number;
}

export const INITIAL_SCROLL_DIAGNOSTICS: ScrollDiagnostics = {
  status: 'idle',
  recording: false,
  holding: false,
  paused: false,
  reachedEnd: false,
  wpm: 0,
  fontSize: 0,
  wordCount: 0,
  paceWordCount: 0,
  viewportWidth: 0,
  viewportHeight: 0,
  textHeight: 0,
  estimatedTextHeight: 0,
  scrollableHeight: 0,
  offset: 0,
  pxPerSec: 0,
};

let snapshot: ScrollDiagnostics = INITIAL_SCROLL_DIAGNOSTICS;
const listeners = new Set<() => void>();

export function updateScrollDiagnostics(patch: Partial<ScrollDiagnostics>): void {
  snapshot = { ...snapshot, ...patch };
  listeners.forEach((listener) => listener());
}

export function getScrollDiagnostics(): ScrollDiagnostics {
  return snapshot;
}

export function subscribeScrollDiagnostics(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Test helper: forget anything published by a previous test. */
export function resetScrollDiagnostics(): void {
  snapshot = INITIAL_SCROLL_DIAGNOSTICS;
  listeners.forEach((listener) => listener());
}
