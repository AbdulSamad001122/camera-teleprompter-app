import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  StyleSheet,
  View,
  type GestureResponderEvent,
  type GestureResponderHandlers,
  type LayoutChangeEvent,
} from 'react-native';

import type { OverlayPalette } from '../engine/overlayAppearance';
import { ScriptOverlay } from './ScriptOverlay';

export interface TeleprompterStageProps {
  script: string;
  fontSize: number;
  wpm: number;
  /** Persisted overlay position, 0 (top of stage) to 1 (bottom). */
  position: number;
  onPositionChange: (position: number) => void;
  dragEnabled: boolean;
  /** True while scrolling is paused (screen held or overlay button toggled). */
  paused: boolean;
  /** True when the overlay's pause button is the active pause. */
  scriptPaused: boolean;
  onTogglePause: () => void;
  recording: boolean;
  /** True during the countdown, so the script shows from its first line. */
  preparing?: boolean;
  onReachedEndChange: (reachedEnd: boolean) => void;
  onScrollFinished: () => void;
  /** Overlay colours from Settings (defaults to the dark theme). */
  palette?: OverlayPalette;
  /** A press on the script counts as holding the screen. */
  onHoldChange?: (holding: boolean) => void;
}

/**
 * Overlay height for a given stage height.
 *
 * Sized to show several lines of look-ahead (55% of the stage) while always
 * leaving room to drag it away from the lens, and never taller than the stage
 * itself.
 */
export function computeOverlayHeight(stageHeight: number): number {
  if (stageHeight <= 0) return 0;
  const preferred = Math.round(stageHeight * 0.55);
  const minimum = Math.min(220, stageHeight);
  const maximum = Math.min(420, Math.max(stageHeight - 16, minimum));
  return Math.round(Math.min(Math.max(preferred, minimum), maximum));
}

/**
 * The middle region between the top bar and the controls. It measures itself
 * and hosts the draggable script overlay; the overlay handle is the only
 * interactive part, everything else lets touches fall through to the
 * HoldLayer so holding anywhere pauses scrolling.
 */
export function TeleprompterStage({
  script,
  fontSize,
  wpm,
  position,
  onPositionChange,
  dragEnabled,
  paused,
  scriptPaused,
  onTogglePause,
  recording,
  preparing,
  onReachedEndChange,
  onScrollFinished,
  palette,
  onHoldChange,
}: TeleprompterStageProps) {
  const [stageHeight, setStageHeight] = useState(0);
  const [overlayTop, setOverlayTop] = useState(0);
  const overlayHeight = useMemo(() => computeOverlayHeight(stageHeight), [stageHeight]);
  const maxTop = Math.max(0, stageHeight - overlayHeight);

  // The ref mirrors state so drag gestures read the latest value synchronously.
  const overlayTopRef = useRef(0);
  const dragStartTopRef = useRef(0);
  const dragStartPageYRef = useRef(0);
  const draggingRef = useRef(false);
  const latestRef = useRef({ dragEnabled, maxTop, onPositionChange });

  useEffect(() => {
    latestRef.current = { dragEnabled, maxTop, onPositionChange };
  }, [dragEnabled, maxTop, onPositionChange]);

  // Follow persisted position and layout changes, unless the user is dragging.
  useEffect(() => {
    if (draggingRef.current) return;
    const next = position * maxTop;
    overlayTopRef.current = next;
    setOverlayTop(next);
  }, [position, maxTop]);

  const handleStageLayout = useCallback((event: LayoutChangeEvent) => {
    setStageHeight(event.nativeEvent.layout.height);
  }, []);

  const finishDrag = useCallback(() => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    const limit = latestRef.current.maxTop;
    const fraction = limit > 0 ? Math.min(Math.max(overlayTopRef.current / limit, 0), 1) : 0;
    latestRef.current.onPositionChange(fraction);
  }, []);

  const handleStartShouldSetResponder = useCallback(
    () => latestRef.current.dragEnabled,
    [],
  );

  const handleResponderGrant = useCallback((event: GestureResponderEvent) => {
    if (!latestRef.current.dragEnabled) return;
    draggingRef.current = true;
    dragStartPageYRef.current = event.nativeEvent.pageY;
    dragStartTopRef.current = overlayTopRef.current;
  }, []);

  const handleResponderMove = useCallback((event: GestureResponderEvent) => {
    if (!draggingRef.current) return;
    const limit = latestRef.current.maxTop;
    const dy = event.nativeEvent.pageY - dragStartPageYRef.current;
    const next = Math.min(Math.max(dragStartTopRef.current + dy, 0), limit);
    overlayTopRef.current = next;
    setOverlayTop(next);
  }, []);

  const handleResponderTerminationRequest = useCallback(() => false, []);

  // The handle claims the gesture only for dragging; all other touches on the
  // stage fall through to the HoldLayer underneath.
  const dragHandlers: GestureResponderHandlers = {
    onStartShouldSetResponder: handleStartShouldSetResponder,
    onMoveShouldSetResponder: handleStartShouldSetResponder,
    onResponderGrant: handleResponderGrant,
    onResponderMove: handleResponderMove,
    onResponderRelease: finishDrag,
    onResponderTerminate: finishDrag,
    onResponderTerminationRequest: handleResponderTerminationRequest,
  };

  return (
    <View
      testID="teleprompter-stage"
      style={styles.stage}
      pointerEvents="box-none"
      onLayout={handleStageLayout}
    >
      {overlayHeight > 0 ? (
        <ScriptOverlay
          script={script}
          fontSize={fontSize}
          height={overlayHeight}
          topOffset={overlayTop}
          dragHandlers={dragHandlers}
          wpm={wpm}
          paused={paused}
          scriptPaused={scriptPaused}
          onTogglePause={onTogglePause}
          recording={recording}
          preparing={preparing}
          dragEnabled={dragEnabled}
          onReachedEndChange={onReachedEndChange}
          onScrollFinished={onScrollFinished}
          palette={palette}
          onHoldChange={onHoldChange}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  stage: {
    flex: 1,
    marginHorizontal: 14,
    marginTop: 8,
    marginBottom: 8,
  },
});
