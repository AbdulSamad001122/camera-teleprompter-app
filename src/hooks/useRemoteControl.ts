import { useEffect, useRef } from 'react';

import {
  addRemoteKeyListener,
  setRemoteKeysEnabled,
} from '../../modules/remote-keys';
import { createRemoteGestureDetector } from '../engine/remoteGestures';

export interface RemoteControlOptions {
  /** Catch the remote's keys only while true (otherwise they work as usual). */
  enabled: boolean;
  /** The button went down: what is on screen now is what the user answers. */
  onDown: () => void;
  /** One short click. */
  onPress: () => void;
  /** Button held down (fires once, while still held). */
  onHold: () => void;
  /** Button still held about 2 s after going down; always follows onHold. */
  onLongHold: () => void;
  /** Button still held about 4 s after going down; always follows onLongHold. */
  onDeleteHold: () => void;
}

/**
 * Listens to a Bluetooth shutter remote (or the phone's volume buttons) and
 * reports presses, holds and long holds. While disabled, the keys are left
 * alone so the volume buttons keep working normally.
 */
export function useRemoteControl({
  enabled,
  onDown,
  onPress,
  onHold,
  onLongHold,
  onDeleteHold,
}: RemoteControlOptions): void {
  const handlersRef = useRef({ onDown, onPress, onHold, onLongHold, onDeleteHold });
  useEffect(() => {
    handlersRef.current = { onDown, onPress, onHold, onLongHold, onDeleteHold };
  }, [onDown, onPress, onHold, onLongHold, onDeleteHold]);

  useEffect(() => {
    if (!enabled) return;
    const detector = createRemoteGestureDetector(
      (gesture) => {
        if (gesture === 'press') handlersRef.current.onPress();
        else if (gesture === 'hold') handlersRef.current.onHold();
        else if (gesture === 'longHold') handlersRef.current.onLongHold();
        else handlersRef.current.onDeleteHold();
      },
      {
        setTimeout: (callback, ms) => setTimeout(callback, ms),
        clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
        now: () => Date.now(),
      },
      { onDown: () => handlersRef.current.onDown() },
    );
    const unsubscribe = addRemoteKeyListener(detector.handle);
    setRemoteKeysEnabled(true);
    return () => {
      setRemoteKeysEnabled(false);
      unsubscribe();
      detector.reset();
    };
  }, [enabled]);
}
