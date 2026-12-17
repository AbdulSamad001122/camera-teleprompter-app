import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  StyleSheet,
  Text,
  View,
  type GestureResponderHandlers,
  type LayoutChangeEvent,
} from 'react-native';

import {
  computeOverlayPaddings,
  computeScrollableHeight,
  countScrollWords,
  countWords,
  estimateTextHeight,
  lineHeightFor,
  wpmToPxPerSec,
} from '../engine/scrollEngine';
import { useTeleprompterScroll } from '../hooks/useTeleprompterScroll';
import { updateScrollDiagnostics } from '../services/scrollDiagnostics';
import { colors, radii, shadows } from '../theme';

const TOP_FADE_COLORS = [colors.overlayEdge, 'rgba(8, 9, 14, 0)'] as const;
const BOTTOM_FADE_COLORS = ['rgba(8, 9, 14, 0)', colors.overlayEdge] as const;
const HANDLE_HEIGHT = 26;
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
  /** Reading speed in words per minute. */
  wpm: number;
  /** True while the user is holding the screen; the scroll freezes. */
  isHolding: boolean;
  paused: boolean;
  recording: boolean;
  /** Dragging is only allowed while idle. */
  dragEnabled: boolean;
  /** Reports the scroll end so the top bar and control hint can follow it. */
  onReachedEndChange: (reachedEnd: boolean) => void;
  /** Called once when the script reaches its end during a take. */
  onScrollFinished: () => void;
  testID?: string;
}

/**
 * Floating, semi-transparent script panel near the camera lens. It measures
 * its own viewport and text, drives the scroll offset, fades at the top/bottom
 * edges, shows paused/finished badges, and ignores touches so a press anywhere
 * over the script pauses scrolling via the HoldLayer.
 */
export function ScriptOverlay({
  script,
  fontSize,
  height,
  topOffset,
  dragHandlers,
  wpm,
  isHolding,
  paused,
  recording,
  dragEnabled,
  onReachedEndChange,
  onScrollFinished,
  testID = 'script-overlay',
}: ScriptOverlayProps) {
  const [viewport, setViewport] = useState({ width: 0, height: 0 });
  const [textHeight, setTextHeight] = useState(0);

  const viewportHeight = viewport.height;
  const viewportWidth = viewport.width;
  const paddings = computeOverlayPaddings(viewportHeight);
  const lineHeight = lineHeightFor(fontSize);
  const wordCount = useMemo(() => countWords(script), [script]);
  const paceWordCount = useMemo(() => countScrollWords(script), [script]);
  const hasScript = wordCount > 0;

  const estimatedTextHeight = useMemo(
    () =>
      estimateTextHeight(
        script,
        fontSize,
        Math.max(0, viewportWidth - CONTENT_HORIZONTAL_PADDING * 2),
      ),
    [script, fontSize, viewportWidth],
  );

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
    textHeight > 0 && !looksClamped
      ? textHeight
      : Math.max(textHeight, estimatedTextHeight);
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

  const handleTextLayout = useCallback((event: LayoutChangeEvent) => {
    setTextHeight(event.nativeEvent.layout.height);
  }, []);

  const { offset, reachedEnd } = useTeleprompterScroll({
    wordCount: paceWordCount,
    wpm,
    scrollableHeight,
    isActive: recording,
    isHolding,
    onFinished: onScrollFinished,
  });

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
      offset,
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
    offset,
  ]);

  const showFinished = recording && reachedEnd && !paused;

  return (
    <View
      pointerEvents="box-none"
      testID={testID}
      style={[
        styles.overlay,
        { height, transform: [{ translateY: topOffset }] },
        paused && styles.overlayPaused,
        showFinished && styles.overlayFinished,
      ]}
    >
      <View
        testID="overlay-drag-handle"
        style={[styles.handleArea, !dragEnabled && styles.handleAreaDisabled]}
        pointerEvents={dragEnabled ? 'auto' : 'none'}
        accessibilityLabel="Script position"
        accessibilityHint="Drag up or down to move the script near the camera lens"
        hitSlop={{ top: 8, bottom: 4, left: 24, right: 24 }}
        {...dragHandlers}
      >
        <View style={styles.grabber} pointerEvents="none" />
      </View>

      <View
        testID="script-viewport"
        style={styles.viewport}
        pointerEvents="none"
        onLayout={handleViewportLayout}
      >
        {hasScript ? (
          <View
            testID="script-content"
            style={[
              styles.content,
              {
                paddingTop: paddings.top,
                paddingBottom: paddings.bottom,
                transform: [{ translateY: -offset }],
              },
            ]}
          >
            <Text
              testID="script-text"
              style={[styles.scriptText, { fontSize, lineHeight }]}
              onLayout={handleTextLayout}
            >
              {script}
            </Text>
          </View>
        ) : (
          <View style={styles.emptyState} testID="script-empty-state">
            <View style={styles.emptyIcon}>
              <Ionicons name="document-text-outline" size={24} color={colors.textSecondary} />
            </View>
            <Text style={styles.emptyTitle}>No script yet</Text>
            <Text style={styles.emptyBody}>Tap Script below to paste or write your teleprompter text.</Text>
          </View>
        )}

        <LinearGradient pointerEvents="none" colors={TOP_FADE_COLORS} style={styles.topFade} />
        <LinearGradient pointerEvents="none" colors={BOTTOM_FADE_COLORS} style={styles.bottomFade} />
      </View>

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
    borderRadius: radii.xl,
    backgroundColor: colors.overlay,
    borderWidth: 1,
    borderColor: colors.overlayBorder,
    overflow: 'hidden',
    ...shadows.floating,
  },
  overlayPaused: {
    borderColor: 'rgba(255, 178, 36, 0.65)',
  },
  overlayFinished: {
    borderColor: 'rgba(61, 220, 151, 0.55)',
  },
  handleArea: {
    height: HANDLE_HEIGHT,
    alignItems: 'center',
    justifyContent: 'center',
  },
  handleAreaDisabled: {
    opacity: 0.45,
  },
  grabber: {
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(255, 255, 255, 0.38)',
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
    letterSpacing: 0.2,
    textAlign: 'left',
    textShadowColor: 'rgba(0, 0, 0, 0.85)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 6,
  },
  topFade: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 18,
  },
  bottomFade: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    height: 24,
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
    borderWidth: 1,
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
