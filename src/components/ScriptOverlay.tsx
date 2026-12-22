import { Ionicons } from '@expo/vector-icons';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  type GestureResponderEvent,
  type GestureResponderHandlers,
  type LayoutChangeEvent,
  type TextProps,
} from 'react-native';

import {
  checkpointAtOffset,
  mapLinesToScript,
  offsetOfCheckpoint,
  type ScriptLine,
} from '../engine/checkpoint';
import {
  computeOverlayPaddings,
  computeScrollableHeight,
  countScrollWords,
  countWords,
  estimateTextHeight,
  letterSpacingFor,
  lineHeightFor,
  wpmToPxPerSec,
} from '../engine/scrollEngine';
import { useTeleprompterScroll } from '../hooks/useTeleprompterScroll';
import {
  hasScrollDiagnosticsListeners,
  setScrollOffsetSource,
  updateScrollDiagnostics,
} from '../services/scrollDiagnostics';
import {
  OVERLAY_COLOR_DEFAULT,
  OVERLAY_OPACITY_DEFAULT,
  overlayPalette,
  TEXT_COLOR_DEFAULT,
  type OverlayPalette,
} from '../engine/overlayAppearance';
import { colors, radii } from '../theme';

const DEFAULT_PALETTE = overlayPalette(
  OVERLAY_COLOR_DEFAULT,
  OVERLAY_OPACITY_DEFAULT,
  TEXT_COLOR_DEFAULT,
);
const HANDLE_HEIGHT = 18;
/** Finger travel (px) before a press on the script becomes a scroll drag. */
export const SCRIPT_DRAG_THRESHOLD = 6;
/**
 * How long a finger must rest on the script, without moving, before it counts
 * as holding the screen. Until then the touch may still become a scroll, and
 * a scroll must never pause the script or the video.
 */
export const SCRIPT_HOLD_DELAY_MS = 250;
const CONTENT_HORIZONTAL_PADDING = 20;

export interface ScriptOverlayProps {
  script: string;
  fontSize: number;
  /** Total height of the overlay card (handle + viewport). */
  height: number;
  /** Vertical position driven by dragging the handle. */
  topOffset: number;
  /** Responder handlers for the drag handle at the top of the overlay. */
  dragHandlers: GestureResponderHandlers;
  /**
   * Responder handlers for the grip on the bottom edge that resizes the card.
   * No grip is shown without them.
   */
  resizeHandlers?: GestureResponderHandlers;
  /** Reading speed in words per minute. */
  wpm: number;
  /** True while the script is paused (screen held or pause button toggled). */
  paused: boolean;
  /** True when the overlay's pause button is the active pause. */
  scriptPaused: boolean;
  /**
   * The overlay's play/pause button: pauses and resumes the script during a
   * take, and starts or stops a practice scroll outside one.
   */
  onTogglePause: () => void;
  recording: boolean;
  /** Practice scroll (no recording) is running. */
  practicing?: boolean;
  /**
   * Show the play/pause button. Shown while idle (to practice) and during a
   * take; hidden while a take starts or saves.
   */
  showPlayButton?: boolean;
  /** True during the countdown: a hand-scrolled script jumps back to its start. */
  preparing?: boolean;
  /** Dragging is only allowed while idle. */
  dragEnabled: boolean;
  /** Reports the scroll end so the top bar and control hint can follow it. */
  onReachedEndChange: (reachedEnd: boolean) => void;
  /** Called once when the script reaches its end during a take. */
  onScrollFinished: () => void;
  /** Where takes start (character index in the script); null for the top. */
  checkpoint?: number | null;
  /**
   * The flag button was pressed: a script position to start takes from, null
   * to remove the checkpoint, or 0 when the script is already at the top and
   * there is nothing to mark. No button is shown without it.
   */
  onCheckpointPress?: (checkpoint: number | null) => void;
  /** Background, fade and text colours chosen in Settings. */
  palette?: OverlayPalette;
  /**
   * A press on the script counts as holding the screen (the same as the
   * HoldLayer behind it), so hold-to-pause / hold-to-scroll still work there.
   */
  onHoldChange?: (holding: boolean) => void;
  testID?: string;
}

/**
 * Floating, semi-transparent script panel near the camera lens. It measures
 * its own viewport and text, drives the scroll offset, fades at the top/bottom
 * edges and shows paused/finished badges. Dragging the script with a finger
 * scrolls it by hand; a press that does not move acts like holding the
 * screen anywhere else (reported through `onHoldChange`).
 */
export function ScriptOverlay({
  script,
  fontSize,
  height,
  topOffset,
  dragHandlers,
  resizeHandlers,
  wpm,
  paused,
  scriptPaused,
  onTogglePause,
  recording,
  practicing = false,
  showPlayButton = recording,
  dragEnabled,
  onReachedEndChange,
  onScrollFinished,
  checkpoint = null,
  onCheckpointPress,
  palette = DEFAULT_PALETTE,
  onHoldChange,
  preparing = false,
  testID = 'script-overlay',
}: ScriptOverlayProps) {
  // True while a finger is dragging the script by hand; the automatic
  // scroll waits until the finger lifts.
  const [dragging, setDragging] = useState(false);
  const [viewport, setViewport] = useState({ width: 0, height: 0 });
  // The measured text height plus the font size it was measured
  // at, so a mid-take font change can be bridged until the next layout pass.
  const [measured, setMeasured] = useState({ height: 0, fontSize });

  // Where each line sits, for placing the checkpoint. Tagged with what was
  // laid out, so lines from before an edit or a font change are not used.
  const [lineLayout, setLineLayout] = useState<{
    script: string;
    fontSize: number;
    lines: ScriptLine[] | null;
  } | null>(null);

  const viewportHeight = viewport.height;
  const viewportWidth = viewport.width;
  const paddings = computeOverlayPaddings(viewportHeight);
  const lineHeight = lineHeightFor(fontSize);
  const wordCount = useMemo(() => countWords(script), [script]);
  const paceWordCount = useMemo(() => countScrollWords(script), [script]);
  const hasScript = wordCount > 0;

  const contentWidth = Math.max(0, viewportWidth - CONTENT_HORIZONTAL_PADDING * 2);
  const estimatedTextHeight = useMemo(
    () => estimateTextHeight(script, fontSize, contentWidth),
    [script, fontSize, contentWidth],
  );

  // When the font size changes, the native re-measure arrives a frame or two
  // later. Until then, scale the last measurement by how much the estimate
  // changed, so the scroll range (and the rescaled reading position) update
  // in the same render as the new font instead of flickering.
  const measuredEstimate = useMemo(
    () =>
      measured.fontSize === fontSize
        ? estimatedTextHeight
        : estimateTextHeight(script, measured.fontSize, contentWidth),
    [measured.fontSize, fontSize, estimatedTextHeight, script, contentWidth],
  );
  const textHeight =
    measured.height > 0 && measured.fontSize !== fontSize && measuredEstimate > 0
      ? (measured.height * estimatedTextHeight) / measuredEstimate
      : measured.height;

  // Native layout is authoritative, but if it reports a height that exactly
  // fills the viewport minus padding, the text was clamped by a flex parent
  // rather than measured freely (the bug that left the script clipped and
  // unscrollable on device). In that case fall back to the estimate so the
  // script still gets a scroll range. The content is absolutely positioned so
  // a correct measurement should be the full text height.
  const looksClamped =
    textHeight > 0 &&
    viewportHeight > 0 &&
    Math.abs(textHeight + paddings.top + paddings.bottom - viewportHeight) < 1;
  const effectiveTextHeight =
    textHeight > 0 && !looksClamped ? textHeight : Math.max(textHeight, estimatedTextHeight);
  const scrollableHeight = useMemo(
    () => computeScrollableHeight(hasScript ? effectiveTextHeight : 0, viewportHeight),
    [hasScript, effectiveTextHeight, viewportHeight],
  );

  const handleViewportLayout = useCallback((event: LayoutChangeEvent) => {
    const { width, height: nextHeight } = event.nativeEvent.layout;
    setViewport((previous) =>
      previous.width === width && previous.height === nextHeight
        ? previous
        : { width, height: nextHeight },
    );
  }, []);

  const handleTextLayout = useCallback(
    (event: LayoutChangeEvent) => {
      setMeasured({ height: event.nativeEvent.layout.height, fontSize });
    },
    [fontSize],
  );

  const handleLinesLayout = useCallback<NonNullable<TextProps['onTextLayout']>>(
    (event) => {
      const lines = mapLinesToScript(script, event.nativeEvent.lines);
      setLineLayout({ script, fontSize, lines });
    },
    [script, fontSize],
  );
  const scriptLines =
    lineLayout?.script === script && lineLayout.fontSize === fontSize ? lineLayout.lines : null;
  const checkpointOffset = useMemo(
    () => offsetOfCheckpoint(script, checkpoint, scriptLines, effectiveTextHeight),
    [script, checkpoint, scriptLines, effectiveTextHeight],
  );
  // Any line can be the start, down to the last one at the top of the card.
  const startOffset =
    scrollableHeight > 0
      ? Math.min(checkpointOffset, Math.max(scrollableHeight, effectiveTextHeight - lineHeight))
      : 0;

  const { offset, reachedEnd, scrollTo, getOffset } = useTeleprompterScroll({
    wordCount: paceWordCount,
    wpm,
    scrollableHeight,
    startOffset,
    textHeight: effectiveTextHeight,
    lineHeight,
    isActive: recording,
    practicing: practicing && !recording,
    isPaused: paused || dragging,
    onFinished: onScrollFinished,
  });

  // ------------------------------------------------------------ finger scroll
  // The viewport claims touches so the script can be dragged by hand at any
  // time (idle, recording, or paused). A press that does not move behaves
  // exactly like holding the screen elsewhere.
  const gestureRef = useRef<{
    startY: number;
    lastY: number;
    startOffset: number;
    dragging: boolean;
    holding: boolean;
  } | null>(null);

  // True while the script rests at its start (checkpoint or top), rather than
  // where a finger or a practice run left it. It then follows the start as the
  // layout changes: on app launch, font size, card height, script edits.
  const restingRef = useRef(true);
  useLayoutEffect(() => {
    restingRef.current = !recording;
  }, [recording]);
  useLayoutEffect(() => {
    if (practicing) restingRef.current = false;
  }, [practicing]);
  useLayoutEffect(() => {
    if (preparing) restingRef.current = true;
  }, [preparing]);
  useLayoutEffect(() => {
    if (restingRef.current && !recording) scrollTo(startOffset);
  }, [startOffset, scrollableHeight, preparing, recording, scrollTo]);

  // A take always starts from there, so it shows during the countdown; and if a finger is still on the script when the offset is
  // reset (countdown or take start), re-anchor the drag so it does not jump.
  useEffect(() => {
    const gesture = gestureRef.current;
    if (gesture) {
      gesture.startY = gesture.lastY;
      gesture.startOffset = getOffset();
    }
  }, [preparing, recording, getOffset]);
  const holdTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clearHoldTimer = useCallback(() => {
    if (holdTimerRef.current) clearTimeout(holdTimerRef.current);
    holdTimerRef.current = null;
  }, []);
  const onHoldChangeRef = useRef(onHoldChange);
  useEffect(() => {
    onHoldChangeRef.current = onHoldChange;
  }, [onHoldChange]);

  const handleScriptGrant = useCallback(
    (event: GestureResponderEvent) => {
      const gesture = {
        startY: event.nativeEvent.pageY,
        lastY: event.nativeEvent.pageY,
        startOffset: getOffset(),
        dragging: false,
        holding: false,
      };
      gestureRef.current = gesture;
      // Only a still finger becomes a hold (pause / scroll, per Settings).
      clearHoldTimer();
      holdTimerRef.current = setTimeout(() => {
        holdTimerRef.current = null;
        if (gestureRef.current !== gesture || gesture.dragging) return;
        gesture.holding = true;
        onHoldChangeRef.current?.(true);
      }, SCRIPT_HOLD_DELAY_MS);
    },
    [getOffset, clearHoldTimer],
  );

  const handleScriptMove = useCallback(
    (event: GestureResponderEvent) => {
      const gesture = gestureRef.current;
      if (!gesture) return;
      const pageY = event.nativeEvent.pageY;
      gesture.lastY = pageY;
      if (!gesture.dragging) {
        if (Math.abs(pageY - gesture.startY) < SCRIPT_DRAG_THRESHOLD) return;
        // Start from here so crossing the threshold does not jump the text.
        gesture.dragging = true;
        // Scrolling is not holding: cancel a pending hold, and end one that
        // already began, so the script and video carry on while dragging.
        clearHoldTimer();
        if (gesture.holding) {
          gesture.holding = false;
          onHoldChangeRef.current?.(false);
        }
        gesture.startY = pageY;
        gesture.startOffset = getOffset();
        setDragging(true);
        return;
      }
      // Finger up → text moves up (later lines), like any scroll view.
      restingRef.current = false;
      scrollTo(gesture.startOffset - (pageY - gesture.startY));
    },
    [getOffset, scrollTo, clearHoldTimer],
  );

  const handleScriptEnd = useCallback(() => {
    clearHoldTimer();
    const gesture = gestureRef.current;
    gestureRef.current = null;
    if (!gesture) return;
    if (gesture.dragging) setDragging(false);
    if (gesture.holding) onHoldChangeRef.current?.(false);
  }, [clearHoldTimer]);

  // Never leave the screen "held" if the overlay unmounts mid-press.
  useEffect(
    () => () => {
      clearHoldTimer();
      if (gestureRef.current?.holding) onHoldChangeRef.current?.(false);
      gestureRef.current = null;
    },
    [clearHoldTimer],
  );

  // ------------------------------------------------------------ checkpoint
  // Marks the line at the top of the card. Outside a take, pressing it again
  // on that line removes it; during a take it only ever marks, so a press
  // just after starting from the checkpoint cannot throw it away.
  const handleCheckpointPress = useCallback(() => {
    if (!onCheckpointPress) return;
    const current = getOffset();
    if (
      !recording &&
      checkpoint !== null &&
      Math.abs(current - startOffset) <= lineHeight / 2
    ) {
      // The text stays where it is, so a mistaken press can be undone.
      restingRef.current = false;
      onCheckpointPress(null);
      return;
    }
    const next = checkpointAtOffset(script, current, scriptLines, effectiveTextHeight);
    if (next === 0) {
      onCheckpointPress(checkpoint === null || recording ? 0 : null);
      return;
    }
    if (!recording && !practicing) restingRef.current = true;
    onCheckpointPress(next);
    // Same line as before: nothing changes, so line it up again here.
    if (next === checkpoint && restingRef.current) scrollTo(startOffset);
  }, [
    onCheckpointPress,
    getOffset,
    recording,
    practicing,
    checkpoint,
    startOffset,
    lineHeight,
    script,
    scriptLines,
    effectiveTextHeight,
    scrollTo,
  ]);

  useEffect(() => {
    onReachedEndChange(reachedEnd);
  }, [reachedEnd, onReachedEndChange]);

  useEffect(() => {
    updateScrollDiagnostics({
      recording,
      reachedEnd,
      wpm,
      fontSize,
      wordCount,
      paceWordCount,
      viewportWidth,
      viewportHeight,
      textHeight,
      estimatedTextHeight,
      scrollableHeight,
      offset: getOffset(),
      pxPerSec: wpmToPxPerSec(wpm, paceWordCount, scrollableHeight),
    });
  }, [
    recording,
    reachedEnd,
    wpm,
    fontSize,
    wordCount,
    paceWordCount,
    viewportWidth,
    viewportHeight,
    textHeight,
    estimatedTextHeight,
    scrollableHeight,
    getOffset,
  ]);
  // The live offset changes every scroll step: only publish it while the
  // diagnostics panel is open.
  useEffect(() => {
    if (hasScrollDiagnosticsListeners()) updateScrollDiagnostics({ offset });
  }, [offset]);
  useEffect(() => {
    setScrollOffsetSource(getOffset);
    return () => setScrollOffsetSource(null);
  }, [getOffset]);

  // The script text is the heaviest part of the overlay. Built once per
  // change of text or style, so a scroll step only moves its container
  // instead of rebuilding it (about 30 times a second while scrolling).
  const scriptText = useMemo(
    () => (
      <Text
        testID="script-text"
        style={[
          styles.scriptText,
          {
            fontSize,
            lineHeight,
            letterSpacing: letterSpacingFor(fontSize),
            color: palette.text,
            textShadowColor: palette.textShadow,
          },
        ]}
        onLayout={handleTextLayout}
        onTextLayout={handleLinesLayout}
      >
        {script}
      </Text>
    ),
    [script, fontSize, lineHeight, palette.text, palette.textShadow, handleTextLayout, handleLinesLayout],
  );

  const showFinished = recording && reachedEnd && !paused;

  // During a take the button pauses / resumes the script; outside one it
  // starts / stops a practice scroll that does not record.
  const playing = recording ? !scriptPaused : practicing;
  const playLabel = recording
    ? scriptPaused
      ? 'Resume script'
      : 'Pause script'
    : practicing
      ? 'Pause practice'
      : 'Practice script';
  const playHint = recording
    ? scriptPaused
      ? 'Continues scrolling the script'
      : 'Stops the script until you tap play'
    : practicing
      ? 'Stops the practice scroll'
      : 'Scrolls the script to practice, without recording';

  return (
    <View
      pointerEvents="box-none"
      testID={testID}
      style={[
        styles.overlay,
        { height, backgroundColor: palette.background, transform: [{ translateY: topOffset }] },
      ]}
    >
      <View
        testID="overlay-drag-handle"
        // Thin invisible strip along the top edge: drag it to move the
        // script card. Kept short so the text starts near the top; it has
        // its own space so it never steals touches from the text. Kept as a
        // real native view so Android delivers its touches.
        style={styles.handleArea}
        collapsable={false}
        pointerEvents={dragEnabled ? 'auto' : 'none'}
        accessibilityLabel="Script position"
        accessibilityHint="Drag up or down to move the script near the camera lens"
        hitSlop={{ top: 8, bottom: 4, left: 24, right: 24 }}
        {...dragHandlers}
      ></View>

      <View
        testID="script-viewport"
        style={styles.viewport}
        onLayout={handleViewportLayout}
        accessible={false}
        onStartShouldSetResponder={() => true}
        onMoveShouldSetResponder={() => true}
        onResponderGrant={handleScriptGrant}
        onResponderMove={handleScriptMove}
        onResponderRelease={handleScriptEnd}
        onResponderTerminate={handleScriptEnd}
        onResponderTerminationRequest={() => false}
      >
        {hasScript ? (
          <View
            testID="script-content"
            pointerEvents="none"
            style={[
              styles.content,
              {
                paddingTop: paddings.top,
                paddingBottom: paddings.bottom,
                transform: [{ translateY: -offset }],
              },
            ]}
          >
            {scriptText}
            {checkpoint !== null ? (
              <View
                testID="checkpoint-marker"
                style={[
                  styles.checkpointMarker,
                  { top: paddings.top + checkpointOffset, height: lineHeight },
                ]}
              >
                <Ionicons name="flag" size={13} color={colors.success} />
              </View>
            ) : null}
          </View>
        ) : (
          <View style={styles.emptyState} testID="script-empty-state" pointerEvents="none">
            <View style={styles.emptyIcon}>
              <Ionicons name="document-text-outline" size={24} color={colors.textSecondary} />
            </View>
            <Text style={[styles.emptyTitle, { color: palette.text }]}>No script yet</Text>
            <Text style={[styles.emptyBody, { color: palette.muted }]}>
              Tap Script below to paste or write your teleprompter text.
            </Text>
          </View>
        )}
      </View>

      {resizeHandlers ? (
        <View
          testID="overlay-resize-handle"
          // Strip along the bottom edge, between the corners: drag it to make
          // the card taller or shorter. After the viewport so it wins the
          // touch over the script; hidden and inert while recording.
          style={styles.resizeArea}
          collapsable={false}
          pointerEvents={dragEnabled ? 'auto' : 'none'}
          accessibilityLabel="Script height"
          accessibilityHint="Drag up or down to make the script shorter or taller"
          hitSlop={{ top: 4, bottom: 10, left: 0, right: 0 }}
          {...resizeHandlers}
        >
          {dragEnabled ? (
            <View style={[styles.resizeGrip, { backgroundColor: palette.muted }]} />
          ) : null}
        </View>
      ) : null}

      {/* After the viewport so they sit above the draggable script. */}
      {showPlayButton &&
      hasScript &&
      onCheckpointPress &&
      (scrollableHeight > 0 || checkpoint !== null) ? (
        <Pressable
          testID="checkpoint-button"
          onPress={handleCheckpointPress}
          accessibilityRole="button"
          accessibilityLabel="Script checkpoint"
          accessibilityHint={
            checkpoint === null
              ? 'Takes will start from the line at the top of the script card'
              : 'Moves the checkpoint to the line at the top of the script card, or removes it if it is already there'
          }
          accessibilityState={{ selected: checkpoint !== null }}
          style={styles.checkpointButton}
        >
          {({ pressed }) => (
            <View style={[styles.pauseChip, pressed && styles.pauseButtonPressed]}>
              <Ionicons
                name={checkpoint === null ? 'flag-outline' : 'flag'}
                size={15}
                color={checkpoint === null ? colors.text : colors.success}
              />
            </View>
          )}
        </Pressable>
      ) : null}
      {showPlayButton && hasScript ? (
        <Pressable
          testID="script-pause-button"
          onPress={onTogglePause}
          accessibilityRole="button"
          accessibilityLabel={playLabel}
          accessibilityHint={playHint}
          accessibilityState={{ selected: recording ? scriptPaused : practicing }}
          style={styles.pauseButton}
        >
          {({ pressed }) => (
            <View
              style={[
                styles.pauseChip,
                recording && scriptPaused && styles.pauseChipPaused,
                pressed && styles.pauseButtonPressed,
              ]}
            >
              <Ionicons
                name={playing ? 'pause' : 'play'}
                size={15}
                color={recording && scriptPaused ? colors.pause : colors.text}
              />
            </View>
          )}
        </Pressable>
      ) : null}

      <View style={styles.badgeLayer} pointerEvents="none">
        {paused ? (
          <View style={[styles.badge, styles.badgePaused]} testID="paused-badge">
            <Ionicons name="pause" size={11} color={colors.pause} />
            <Text style={[styles.badgeText, { color: colors.pause }]}>Paused</Text>
          </View>
        ) : showFinished ? (
          <View style={[styles.badge, styles.badgeFinished]} testID="finished-badge">
            <Ionicons name="checkmark" size={12} color={colors.success} />
            <Text style={[styles.badgeText, { color: colors.success }]}>End of script</Text>
          </View>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    // A plain, borderless card: just the chosen colour at the chosen opacity.
    borderRadius: radii.lg,
    backgroundColor: colors.overlay,
    overflow: 'hidden',
  },
  handleArea: {
    height: HANDLE_HEIGHT,
  },
  resizeArea: {
    // Clear of the bottom corners, where the pause button sits.
    position: 'absolute',
    left: 56,
    right: 56,
    bottom: 0,
    height: 22,
    alignItems: 'center',
    justifyContent: 'flex-end',
    paddingBottom: 6,
  },
  resizeGrip: {
    width: 40,
    height: 4,
    borderRadius: 2,
    opacity: 0.8,
  },
  pauseButton: {
    // A 48x44 touch target in the bottom-right corner, fully inside the
    // overlay so `overflow: hidden` cannot clip it; the visible chip sits
    // inside. Kept off the top so it never hides the line being read.
    position: 'absolute',
    bottom: 0,
    right: 0,
    width: 48,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkpointButton: {
    // The same touch target in the opposite corner.
    position: 'absolute',
    bottom: 0,
    left: 0,
    width: 48,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkpointMarker: {
    // In the margin beside the line, so it never covers the words.
    position: 'absolute',
    left: 0,
    width: CONTENT_HORIZONTAL_PADDING,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pauseChip: {
    width: 34,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.glass,
  },
  pauseChipPaused: {
    backgroundColor: 'rgba(255, 178, 36, 0.24)',
  },
  pauseButtonPressed: {
    opacity: 0.7,
    transform: [{ scale: 0.94 }],
  },
  viewport: {
    flex: 1,
    overflow: 'hidden',
  },
  content: {
    // Absolute so the text is measured at its full height instead of being
    // clamped by the fixed-height viewport, which would clip the last lines
    // and make the layout report a text height that fits (zero scroll range).
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    paddingHorizontal: CONTENT_HORIZONTAL_PADDING,
  },
  scriptText: {
    color: colors.text,
    fontWeight: '600',
    textAlign: 'left',
    textShadowColor: 'rgba(0, 0, 0, 0.85)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 6,
  },
  emptyState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 28,
    paddingBottom: 12,
  },
  emptyIcon: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.overlayEmpty,
    borderWidth: 1,
    borderColor: colors.overlayBorder,
    marginBottom: 10,
  },
  emptyTitle: {
    color: colors.text,
    fontSize: 16,
    fontWeight: '700',
    marginBottom: 4,
  },
  emptyBody: {
    color: colors.textSecondary,
    fontSize: 13,
    lineHeight: 18,
    textAlign: 'center',
  },
  badgeLayer: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 12,
    alignItems: 'center',
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radii.pill,
  },
  badgePaused: {
    backgroundColor: 'rgba(30, 22, 8, 0.9)',
    borderColor: 'rgba(255, 178, 36, 0.45)',
  },
  badgeFinished: {
    backgroundColor: 'rgba(8, 24, 18, 0.9)',
    borderColor: 'rgba(61, 220, 151, 0.4)',
  },
  badgeText: {
    marginLeft: 5,
    fontSize: 11.5,
    fontWeight: '700',
    letterSpacing: 0.3,
  },
});
