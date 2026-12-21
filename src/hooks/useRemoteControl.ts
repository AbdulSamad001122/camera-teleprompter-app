import { useEffect, useRef } from 'react';

import {
  addRemoteKeyListener,
  setRemoteKeysEnabled,
} from '../../modules/remote-keys';
import { createRemoteGestureDetector } from '../engine/remoteGestures';

export interface RemoteControlOptions {
  /** Catch the remote's keys only while true (otherwise they work as usual). */
  enabled: boolean;
  /** One short click. */
  onPress: () => void;
  /** Two quick clicks. */
  onDoublePress: () => void;
  /** Button held down (fires once, while still held). */
  onHold: () => void;
}

/**
 * Listens to a Bluetooth shutter remote (or the phone's volume buttons) and
 * reports presses, double presses and holds. While disabled, the keys are left alone so the
 * volume buttons keep working normally.
 */
export function useRemoteControl({
  enabled,
  onPress,
  onDoublePress,
  onHold,
}: RemoteControlOptions): void {
  const handlersRef = useRef({ onPress, onDoublePress, onHold });
  useEffect(() => {
    handlersRef.current = { onPress, onDoublePress, onHold };
  }, [onPress, onDoublePress, onHold]);

  useEffect(() => {
    if (!enabled) return;
    const detector = createRemoteGestureDetector(
      (gesture) => {
        if (gesture === 'press') handlersRef.current.onPress();
        else if (gesture === 'double') handlersRef.current.onDoublePress();
        else handlersRef.current.onHold();
      },
      {
        setTimeout: (callback, ms) => setTimeout(callback, ms),
        clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
        now: () => Date.now(),
      },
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
