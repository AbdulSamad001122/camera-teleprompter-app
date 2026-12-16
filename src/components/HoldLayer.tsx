import { useCallback, useEffect, useRef } from 'react';
import { StyleSheet, View } from 'react-native';

export interface HoldLayerProps {
  /** Called with true when the screen is pressed, false when released/cancelled. */
  onHoldChange: (holding: boolean) => void;
}

/**
 * Invisible full-screen layer sitting behind the glassy UI. Any touch that is
 * not claimed by a control lands here: press and hold to freeze the scroll,
 * release to let it continue. Recording keeps running the whole time.
 */
export function HoldLayer({ onHoldChange }: HoldLayerProps) {
  const holdingRef = useRef(false);
  const callbackRef = useRef(onHoldChange);

  useEffect(() => {
    callbackRef.current = onHoldChange;
  }, [onHoldChange]);

  useEffect(
    () => () => {
      if (holdingRef.current) {
        holdingRef.current = false;
        callbackRef.current(false);
      }
    },
    [],
  );

  const begin = useCallback(() => {
    if (holdingRef.current) return;
    holdingRef.current = true;
    callbackRef.current(true);
  }, []);

  const end = useCallback(() => {
    if (!holdingRef.current) return;
    holdingRef.current = false;
    callbackRef.current(false);
  }, []);

  return (
    <View
      testID="hold-layer"
      style={StyleSheet.absoluteFill}
      accessible={false}
      onStartShouldSetResponder={() => true}
      onMoveShouldSetResponder={() => true}
      onResponderGrant={begin}
      onResponderRelease={end}
      onResponderTerminate={end}
      onResponderTerminationRequest={() => false}
    />
  );
}
