import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  StyleSheet,
  View,
  type GestureResponderEvent,
  type GestureResponderHandlers,
  type LayoutChangeEvent,
} from 'react-native';

import type { OverlayPalette } from '../engine/overlayAppearance';
import {
  minOverlayHeight,
  OVERLAY_SIZE_DEFAULT,
  overlayHeightFor,
} from '../engine/overlayLayout';
import { ScriptOverlay } from './ScriptOverlay';

export interface TeleprompterStageProps {
  script: string;
  fontSize: number;
  wpm: number;
  /** Persisted overlay position, 0 (top of stage) to 1 (bottom). */
  position: number;
  onPositionChange: (position: number) => void;
  /** Persisted card height as a share (0-1) of the space it can use. */
  size?: number;
  /**
   * Called when the card is resized from its bottom edge, with the new size
   * and the position that keeps its top edge where it was.
   */
  onSizeChange?: (size: number, position: number) => void;
  dragEnabled: boolean;
  /** True while scrolling is paused (screen held or overlay button toggled). */
  paused: boolean;
  /** True when the overlay's pause button is the active pause. */
  scriptPaused: boolean;
  onTogglePause: () => void;
  recording: boolean;
  /** Practice scroll (no recording) is running. */
  practicing?: boolean;
  /** Show the script's play/pause button. */
  showPlayButton?: boolean;
  /** True during the countdown, so the script shows from where it will start. */
  preparing?: boolean;
  onReachedEndChange: (reachedEnd: boolean) => void;
  onScrollFinished: () => void;
  /** Where takes start (character index in the script); null for the top. */
  checkpoint?: number | null;
  /** The flag button was pressed; see ScriptOverlay. */
  onCheckpointPress?: (checkpoint: number | null) => void;
  /** Overlay colours from Settings (defaults to the dark theme). */
  palette?: OverlayPalette;
  /** A press on the script counts as holding the screen. */
  onHoldChange?: (holding: boolean) => void;
  /**
   * Row shown directly under the script card (status chip, quality and
   * settings). It follows the card when the card is dragged.
   */
  footer?: ReactNode;
  /**
   * Reports where the footer row ends (px from the top of the stage), at
   * rest and after a drag, so toasts can be placed clear of the script.
   */
  onFooterBottomChange?: (bottom: number) => void;
}

/** Height of the row under the script card, plus the gap above it. */
export const STAGE_FOOTER_HEIGHT = 44;
export const STAGE_FOOTER_GAP = 6;

/**
 * Overlay height for a given stage height and saved size.
 *
 * Defaults to a short card (OVERLAY_SIZE_DEFAULT of the space) that the user
 * can make taller or shorter by dragging its bottom edge; never shorter than
 * a few lines and never taller than the stage itself.
 */
export function computeOverlayHeight(
  stageHeight: number,
  size: number = OVERLAY_SIZE_DEFAULT,
): number {
  return overlayHeightFor(stageHeight, size);
}

/**
 * The region above the controls. It measures itself and hosts the draggable
 * script overlay with the top bar row (`footer`) right under it; the overlay
 * handle and the footer buttons are the only interactive parts, everything
 * else lets touches fall through to the HoldLayer so holding anywhere pauses
 * scrolling.
 */
export function TeleprompterStage({
  script,
  fontSize,
  wpm,
  position,
  onPositionChange,
  size = OVERLAY_SIZE_DEFAULT,
  onSizeChange,
  dragEnabled,
  paused,
  scriptPaused,
  onTogglePause,
  recording,
  practicing,
  showPlayButton,
  preparing,
  onReachedEndChange,
  onScrollFinished,
  checkpoint,
  onCheckpointPress,
  palette,
  onHoldChange,
  footer,
  onFooterBottomChange,
}: TeleprompterStageProps) {
  const [stageHeight, setStageHeight] = useState(0);
  const [overlayTop, setOverlayTop] = useState(0);
  // Space the footer row needs under the card; the card never covers it.
  const hasFooter = footer != null && footer !== false;
  const footerSpace = hasFooter ? STAGE_FOOTER_HEIGHT + STAGE_FOOTER_GAP : 0;
  const cardSpace = Math.max(0, stageHeight - footerSpace);
  const savedHeight = useMemo(() => computeOverlayHeight(cardSpace, size), [cardSpace, size]);
  // Height while the bottom edge is being dragged; null at rest.
  const [liveHeight, setLiveHeight] = useState<number | null>(null);
  const overlayHeight = liveHeight ?? savedHeight;
  const maxTop = Math.max(0, cardSpace - overlayHeight);
  const savedMaxTop = Math.max(0, cardSpace - savedHeight);

  // The ref mirrors state so drag gestures read the latest value synchronously.
  const overlayTopRef = useRef(0);
  const dragStartTopRef = useRef(0);
  const dragStartPageYRef = useRef(0);
  const draggingRef = useRef(false);
  const resizingRef = useRef(false);
  const resizeStartHeightRef = useRef(0);
  const resizeStartPageYRef = useRef(0);
  const liveHeightRef = useRef(0);
  const latestRef = useRef({
    dragEnabled,
    maxTop,
    onPositionChange,
    onSizeChange,
    cardSpace,
    overlayHeight,
  });

  useEffect(() => {
    latestRef.current = {
      dragEnabled,
      maxTop,
      onPositionChange,
      onSizeChange,
      cardSpace,
      overlayHeight,
    };
  }, [dragEnabled, maxTop, onPositionChange, onSizeChange, cardSpace, overlayHeight]);

  // Follow persisted position and layout changes, unless the user is dragging
  // or resizing the card.
  useEffect(() => {
    if (draggingRef.current || resizingRef.current) return;
    const next = position * maxTop;
    overlayTopRef.current = next;
    setOverlayTop(next);
  }, [position, maxTop]);

  // Settled position only (not every drag frame), so the screen does not
  // re-render while the card is being dragged.
  useEffect(() => {
    if (!hasFooter || !onFooterBottomChange || stageHeight <= 0) return;
    onFooterBottomChange(position * savedMaxTop + savedHeight + footerSpace);
  }, [
    hasFooter,
    onFooterBottomChange,
    stageHeight,
    position,
    savedMaxTop,
    savedHeight,
    footerSpace,
  ]);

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

  // Bottom-edge resize: the top edge stays put and the height follows the
  // finger, between a few lines and the bottom of the available space.
  const handleResizeGrant = useCallback((event: GestureResponderEvent) => {
    if (!latestRef.current.dragEnabled || !latestRef.current.onSizeChange) return;
    resizingRef.current = true;
    resizeStartPageYRef.current = event.nativeEvent.pageY;
    resizeStartHeightRef.current = latestRef.current.overlayHeight;
    liveHeightRef.current = latestRef.current.overlayHeight;
  }, []);

  const handleResizeMove = useCallback((event: GestureResponderEvent) => {
    if (!resizingRef.current) return;
    const space = latestRef.current.cardSpace;
    const dy = event.nativeEvent.pageY - resizeStartPageYRef.current;
    const tallest = Math.max(0, space - overlayTopRef.current);
    const shortest = Math.min(minOverlayHeight(space), tallest);
    const next = Math.round(
      Math.min(Math.max(resizeStartHeightRef.current + dy, shortest), tallest),
    );
    liveHeightRef.current = next;
    setLiveHeight(next);
  }, []);

  const finishResize = useCallback(() => {
    if (!resizingRef.current) return;
    resizingRef.current = false;
    const { cardSpace: space, onSizeChange: report } = latestRef.current;
    const height = liveHeightRef.current;
    if (report && space > 0) {
      const room = space - height;
      const nextPosition =
        room > 0 ? Math.min(Math.max(overlayTopRef.current / room, 0), 1) : 0;
      // Same batch as clearing the live height, so the card does not flash
      // back to its old size before the saved one arrives.
      report(height / space, nextPosition);
    }
    setLiveHeight(null);
  }, []);

  const resizeHandlers: GestureResponderHandlers = {
    onStartShouldSetResponder: handleStartShouldSetResponder,
    onMoveShouldSetResponder: handleStartShouldSetResponder,
    onResponderGrant: handleResizeGrant,
    onResponderMove: handleResizeMove,
    onResponderRelease: finishResize,
    onResponderTerminate: finishResize,
    onResponderTerminationRequest: handleResponderTerminationRequest,
  };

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
          resizeHandlers={onSizeChange ? resizeHandlers : undefined}
          wpm={wpm}
          paused={paused}
          scriptPaused={scriptPaused}
          onTogglePause={onTogglePause}
          recording={recording}
          practicing={practicing}
          showPlayButton={showPlayButton}
          preparing={preparing}
          dragEnabled={dragEnabled}
          onReachedEndChange={onReachedEndChange}
          onScrollFinished={onScrollFinished}
          checkpoint={checkpoint}
          onCheckpointPress={onCheckpointPress}
          palette={palette}
          onHoldChange={onHoldChange}
        />
      ) : null}
      {hasFooter ? (
        <View
          testID="stage-footer"
          pointerEvents="box-none"
          style={[styles.footer, { top: overlayTop + overlayHeight + STAGE_FOOTER_GAP }]}
        >
          {footer}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  stage: {
    flex: 1,
    marginHorizontal: 14,
    marginBottom: 8,
  },
  footer: {
    position: 'absolute',
    left: -14,
    right: -14,
    height: STAGE_FOOTER_HEIGHT,
  },
});
