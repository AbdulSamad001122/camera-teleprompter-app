import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Easing,
  Pressable,
  StyleSheet,
  Text,
  View,
  type AccessibilityActionEvent,
  type GestureResponderEvent,
} from 'react-native';

import type { RecordingStatus } from '../engine/recordingMachine';
import { colors, radii } from '../theme';
import { hapticImpact, hapticSelection } from '../utils/haptics';

const BUTTON_SIZE = 78;
const BIN_SIZE = 50;
/** How far below the button's centre the bin sits: just above the screen edge. */
const BIN_OFFSET = 76;
/** Holding the button this long shows the bin, before any dragging. */
export const BIN_REVEAL_MS = 250;
/** With the bin showing, moving this far down starts the drag. */
export const DRAG_START_DISTANCE = 10;
/**
 * Before the bin shows it takes a clear pull: a quick tap on "stop" whose
 * finger slides a little must still stop and save.
 */
export const QUICK_DRAG_START_DISTANCE = 30;
/** Letting go from here on deletes the take... */
export const DELETE_DISTANCE = 56;
/** ...until the finger is back above this, so the bin never flickers. */
const KEEP_DISTANCE = 44;

export interface RecordButtonProps {
  status: RecordingStatus;
  onPress: () => void;
  /** Dragged down onto the bin while recording: delete the take, unsaved. */
  onDiscard: () => void;
  /** The bin below the button appeared or went away. */
  onBinShownChange?: (shown: boolean) => void;
  /** Disabled while idle if the camera is not ready. */
  recordDisabled?: boolean;
}

/** The finger that started the gesture; a second one must not move the button. */
function trackedPageY(event: GestureResponderEvent, touchId: number | null): number | null {
  const { nativeEvent } = event;
  if (touchId === null || !nativeEvent.touches?.length) return nativeEvent.pageY;
  const touch = nativeEvent.touches.find((item) => item.identifier === touchId);
  return touch ? touch.pageY : null;
}

/**
 * Primary capture button. Idle: white ring with red dot. Recording: a red
 * ring around a rounded stop square. Busy states show a spinner.
 *
 * While recording, a tap stops and saves. Holding the button shows a bin
 * below it; dragging the button onto the bin and letting go deletes the take.
 * Letting go anywhere before the bin keeps recording.
 */
export function RecordButton({
  status,
  onPress,
  onDiscard,
  onBinShownChange,
  recordDisabled = false,
}: RecordButtonProps) {
  const isRecording = status === 'recording';
  const busy =
    status === 'countdown' ||
    status === 'starting' ||
    status === 'stopping' ||
    status === 'saving';
  const isDisabled = busy || (status === 'idle' && recordDisabled);

  const accessibilityLabel = isRecording ? 'Stop recording' : 'Start recording';

  const [binShown, setBinShown] = useState(false);
  const [armed, setArmed] = useState(false);
  // How far the button is pulled down, how visible the bin is, and how far its
  // lid is open. Each only moves with the finger or for a moment after it.
  const [drag] = useState(() => new Animated.Value(0));
  const [bin] = useState(() => new Animated.Value(0));
  const [lid] = useState(() => new Animated.Value(0));

  const startYRef = useRef<number | null>(null);
  const touchIdRef = useRef<number | null>(null);
  const shownRef = useRef(false);
  const draggingRef = useRef(false);
  const armedRef = useRef(false);
  const revealTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearRevealTimer = useCallback(() => {
    if (revealTimerRef.current !== null) clearTimeout(revealTimerRef.current);
    revealTimerRef.current = null;
  }, []);

  const showBin = useCallback(() => {
    clearRevealTimer();
    shownRef.current = true;
    setBinShown(true);
    Animated.spring(bin, { toValue: 1, friction: 7, tension: 90, useNativeDriver: true }).start();
  }, [bin, clearRevealTimer]);

  const setLidOpen = useCallback(
    (open: boolean) => {
      armedRef.current = open;
      setArmed(open);
      Animated.spring(lid, {
        toValue: open ? 1 : 0,
        friction: 5,
        tension: 140,
        useNativeDriver: true,
      }).start();
    },
    [lid],
  );

  /** Button back in place, bin gone. */
  const settle = useCallback(() => {
    clearRevealTimer();
    draggingRef.current = false;
    if (!shownRef.current) return;
    shownRef.current = false;
    if (armedRef.current) setLidOpen(false);
    Animated.spring(drag, {
      toValue: 0,
      friction: 7,
      tension: 80,
      useNativeDriver: true,
    }).start();
    Animated.timing(bin, {
      toValue: 0,
      duration: 220,
      // The lid is seen closing before the bin goes.
      delay: 120,
      easing: Easing.in(Easing.quad),
      useNativeDriver: true,
    }).start(({ finished }) => {
      if (finished) setBinShown(false);
    });
  }, [bin, drag, clearRevealTimer, setLidOpen]);

  useEffect(() => clearRevealTimer, [clearRevealTimer]);
  useEffect(() => {
    onBinShownChange?.(binShown);
  }, [binShown, onBinShownChange]);
  // The take ended some other way (remote, app left, error) mid-gesture.
  useEffect(() => {
    if (!isRecording) settle();
  }, [isRecording, settle]);

  // Never claims the touch; only notes where it began. The button inside
  // handles taps until the finger clearly moves down.
  const handleStartCapture = useCallback((event: GestureResponderEvent) => {
    if ((event.nativeEvent.touches?.length ?? 1) <= 1) {
      startYRef.current = event.nativeEvent.pageY;
      touchIdRef.current = event.nativeEvent.identifier ?? null;
    }
    return false;
  }, []);
  const handleMoveCapture = useCallback(
    (event: GestureResponderEvent) => {
      if (!isRecording || startYRef.current === null) return false;
      const y = trackedPageY(event, touchIdRef.current);
      const needed = shownRef.current ? DRAG_START_DISTANCE : QUICK_DRAG_START_DISTANCE;
      return y !== null && y - startYRef.current >= needed;
    },
    [isRecording],
  );
  const handleMove = useCallback(
    (event: GestureResponderEvent) => {
      if (!draggingRef.current || startYRef.current === null) return;
      const y = trackedPageY(event, touchIdRef.current);
      if (y === null) return;
      const distance = y - startYRef.current;
      drag.setValue(Math.min(Math.max(distance, 0), BIN_OFFSET));
      const open = distance >= (armedRef.current ? KEEP_DISTANCE : DELETE_DISTANCE);
      if (open === armedRef.current) return;
      setLidOpen(open);
      if (open) hapticImpact('medium');
      else hapticSelection();
    },
    [drag, setLidOpen],
  );
  const handleGrant = useCallback(
    (event: GestureResponderEvent) => {
      draggingRef.current = true;
      showBin();
      handleMove(event);
    },
    [showBin, handleMove],
  );
  const handleRelease = useCallback(() => {
    // Goes by the last position while the finger was still down.
    const shouldDelete = draggingRef.current && armedRef.current;
    settle();
    if (shouldDelete) onDiscard();
  }, [settle, onDiscard]);

  const handlePressIn = useCallback(() => {
    if (!isRecording) return;
    clearRevealTimer();
    revealTimerRef.current = setTimeout(showBin, BIN_REVEAL_MS);
  }, [isRecording, clearRevealTimer, showBin]);
  const handlePressOut = useCallback(() => {
    // Also reported when a drag takes the touch over from the button.
    if (!draggingRef.current) settle();
  }, [settle]);

  const handleAccessibilityAction = useCallback(
    (event: AccessibilityActionEvent) => {
      if (event.nativeEvent.actionName === 'delete' && isRecording) onDiscard();
    },
    [isRecording, onDiscard],
  );

  const buttonMotion = {
    transform: [
      { translateY: drag },
      // Shrinks as it goes into the bin.
      { scale: drag.interpolate({ inputRange: [0, BIN_OFFSET], outputRange: [1, 0.45] }) },
    ],
  };
  const binMotion = {
    opacity: bin,
    transform: [
      { translateY: bin.interpolate({ inputRange: [0, 1], outputRange: [-24, 0] }) },
      { scale: bin.interpolate({ inputRange: [0, 1], outputRange: [0.5, 1] }) },
      { scale: lid.interpolate({ inputRange: [0, 1], outputRange: [1, 1.16] }) },
    ],
  };
  const lidMotion = {
    transform: [
      { translateY: lid.interpolate({ inputRange: [0, 1], outputRange: [0, -5] }) },
      { rotate: lid.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '-24deg'] }) },
    ],
  };

  return (
    <View
      style={styles.wrapper}
      pointerEvents="box-none"
      testID="record-button-drag"
      onStartShouldSetResponderCapture={handleStartCapture}
      onMoveShouldSetResponderCapture={handleMoveCapture}
      onResponderGrant={handleGrant}
      onResponderMove={handleMove}
      onResponderRelease={handleRelease}
      onResponderTerminate={settle}
      onResponderTerminationRequest={() => false}
    >
      <Animated.View style={[styles.wrapper, buttonMotion]} pointerEvents="box-none">
        {/* A steady glow, not an endless pulse: an animation running for the
            whole take keeps the screen redrawing every frame (battery, heat). */}
        {isRecording ? (
          <View pointerEvents="none" style={styles.recordingRing} testID="record-ring" />
        ) : null}
        <Pressable
          testID="record-button"
          onPress={onPress}
          onPressIn={handlePressIn}
          onPressOut={handlePressOut}
          disabled={isDisabled}
          accessibilityRole="button"
          accessibilityLabel={accessibilityLabel}
          accessibilityHint={
            isRecording
              ? 'Stops and saves. Hold and drag down to delete without saving'
              : 'Starts a 3 second countdown before recording begins'
          }
          accessibilityState={{ disabled: isDisabled, busy }}
          accessibilityActions={
            isRecording ? [{ name: 'delete', label: 'Delete without saving' }] : undefined
          }
          onAccessibilityAction={handleAccessibilityAction}
          hitSlop={8}
          style={({ pressed }) => [
            styles.button,
            isDisabled && styles.disabled,
            pressed && !isDisabled && styles.pressed,
          ]}
        >
          {busy ? (
            <ActivityIndicator color={colors.text} />
          ) : isRecording ? (
            <View style={styles.stopSquare} testID="record-stop-icon" />
          ) : (
            <View style={styles.recordDot} testID="record-dot-icon" />
          )}
        </Pressable>
      </Animated.View>

      {binShown ? (
        <>
          {isRecording ? (
            <Animated.View pointerEvents="none" style={[styles.labelWrap, { opacity: bin }]}>
              <Text style={[styles.label, armed && styles.labelArmed]} testID="record-delete-label">
                {armed ? 'Release to delete' : 'Drag down to delete'}
              </Text>
            </Animated.View>
          ) : null}
          <Animated.View
            pointerEvents="none"
            testID="record-delete-bin"
            style={[styles.bin, armed && styles.binArmed, binMotion]}
          >
            <Animated.View style={[styles.binLid, lidMotion]}>
              <View style={styles.binHandle} />
              <View style={styles.binLidBar} />
            </Animated.View>
            <View style={styles.binBody}>
              <View style={styles.binLine} />
              <View style={styles.binLine} />
            </View>
          </Animated.View>
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    width: BUTTON_SIZE,
    height: BUTTON_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
  },
  recordingRing: {
    position: 'absolute',
    width: BUTTON_SIZE + 12,
    height: BUTTON_SIZE + 12,
    borderRadius: (BUTTON_SIZE + 12) / 2,
    borderWidth: 3,
    borderColor: colors.accent,
    opacity: 0.55,
  },
  button: {
    width: BUTTON_SIZE,
    height: BUTTON_SIZE,
    borderRadius: BUTTON_SIZE / 2,
    borderWidth: 4,
    borderColor: 'rgba(255, 255, 255, 0.95)',
    backgroundColor: 'rgba(10, 11, 16, 0.35)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: {
    transform: [{ scale: 0.93 }],
  },
  disabled: {
    opacity: 0.55,
  },
  recordDot: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: colors.accent,
  },
  stopSquare: {
    width: 30,
    height: 30,
    borderRadius: 9,
    backgroundColor: colors.accent,
  },
  // Above the button, where the finger does not cover it.
  labelWrap: {
    position: 'absolute',
    bottom: BUTTON_SIZE + 12,
    left: (BUTTON_SIZE - 220) / 2,
    width: 220,
    alignItems: 'center',
  },
  label: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: radii.md,
    overflow: 'hidden',
    backgroundColor: colors.surfaceElevated,
    color: colors.text,
    fontSize: 13,
    fontWeight: '700',
  },
  labelArmed: {
    backgroundColor: colors.accent,
  },
  bin: {
    position: 'absolute',
    top: BUTTON_SIZE / 2 + BIN_OFFSET - BIN_SIZE / 2,
    left: (BUTTON_SIZE - BIN_SIZE) / 2,
    width: BIN_SIZE,
    height: BIN_SIZE,
    borderRadius: BIN_SIZE / 2,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surfaceElevated,
  },
  binArmed: {
    backgroundColor: colors.accent,
  },
  binLid: {
    alignItems: 'center',
    marginBottom: 2,
  },
  binHandle: {
    width: 8,
    height: 3,
    borderTopLeftRadius: 2,
    borderTopRightRadius: 2,
    backgroundColor: colors.text,
  },
  binLidBar: {
    width: 22,
    height: 3,
    borderRadius: 1.5,
    backgroundColor: colors.text,
  },
  binBody: {
    width: 17,
    height: 17,
    borderWidth: 2,
    borderTopWidth: 0,
    borderColor: colors.text,
    borderBottomLeftRadius: 4,
    borderBottomRightRadius: 4,
    flexDirection: 'row',
    justifyContent: 'space-evenly',
    paddingTop: 2,
    paddingBottom: 3,
  },
  binLine: {
    width: 2,
    borderRadius: 1,
    backgroundColor: colors.text,
  },
});
