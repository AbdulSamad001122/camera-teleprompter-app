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
// Reads the live scroll offset, which is only published while someone listens.
let offsetSource: (() => number) | null = null;

export function setScrollOffsetSource(source: (() => number) | null): void {
  offsetSource = source;
}

export function updateScrollDiagnostics(patch: Partial<ScrollDiagnostics>): void {
  snapshot = { ...snapshot, ...patch };
  listeners.forEach((listener) => listener());
}

/** True while the diagnostics panel is open (someone is listening). */
export function hasScrollDiagnosticsListeners(): boolean {
  return listeners.size > 0;
}

export function getScrollDiagnostics(): ScrollDiagnostics {
  return snapshot;
}

/** The diagnostics with the live offset, for a one-off read (e.g. a log line). */
export function readScrollDiagnosticsNow(): ScrollDiagnostics {
  if (offsetSource) snapshot = { ...snapshot, offset: offsetSource() };
  return snapshot;
}

export function subscribeScrollDiagnostics(listener: () => void): () => void {
  // Catch up on the offset that moved while nobody was listening.
  readScrollDiagnosticsNow();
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
