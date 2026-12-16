import { useEffect, useState } from 'react';
import { AppState, type AppStateStatus } from 'react-native';

/**
 * True while the app is in the foreground. Used to pause the camera session
 * when the app is backgrounded and restart it cleanly on return.
 */
export function useAppIsActive(): boolean {
  const [isActive, setIsActive] = useState(() => AppState.currentState !== 'background');

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (next: AppStateStatus) => {
      setIsActive(next === 'active');
    });
    return () => subscription.remove();
  }, []);

  return isActive;
}
