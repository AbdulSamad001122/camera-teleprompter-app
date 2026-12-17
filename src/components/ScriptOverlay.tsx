import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useCallback, useState } from 'react';
import {
  StyleSheet,
  Text,
  View,
  type GestureResponderHandlers,
  type LayoutChangeEvent,
  type ViewStyle,
} from 'react-native';
import Animated, { type AnimatedStyle } from 'react-native-reanimated';

import { computeOverlayPaddings, lineHeightFor } from '../engine/scrollEngine';
import { colors, radii, shadows } from '../theme';

const TOP_FADE_COLORS = [colors.overlayEdge, 'rgba(8, 9, 14, 0)'] as const;
const BOTTOM_FADE_COLORS = ['rgba(8, 9, 14, 0)', colors.overlayEdge] as const;
const HANDLE_HEIGHT = 26;

export interface ScriptOverlayProps {
  script: string;
  fontSize: number;
  /** Total height of the overlay card (handle + viewport). */
  height: number;
  /** Animated vertical position driven by dragging the handle. */
  animatedTopStyle: AnimatedStyle<ViewStyle>;
  /** Animated vertical scroll offset of the script text. */
  animatedTextStyle: AnimatedStyle<ViewStyle>;
  /** Responder handlers for the drag handle at the top of the overlay. */
  dragHandlers: GestureResponderHandlers;
  paused: boolean;
  reachedEnd: boolean;
  recording: boolean;
  /** Dragging is only allowed while idle. */
  dragEnabled: boolean;
  onViewportHeightChange: (height: number) => void;
  onTextHeightChange: (height: number) => void;
  testID?: string;
}

/**
 * Floating, semi-transparent script panel near the camera lens. It renders
 * the script text, fades at the top/bottom edges, shows paused/finished
 * badges, and reports layout measurements so the scroll engine can compute
 * the exact scrollable distance. All visual children ignore touches so a
 * press anywhere over the script pauses scrolling via the HoldLayer.
 */
export function ScriptOverlay({
  script,
  fontSize,
  height,
  animatedTopStyle,
  animatedTextStyle,
  dragHandlers,
  paused,
  reachedEnd,
  recording,
  dragEnabled,
  onViewportHeightChange,
  onTextHeightChange,
  testID = 'script-overlay',
}: ScriptOverlayProps) {
  const [viewportHeight, setViewportHeight] = useState(0);
  const paddings = computeOverlayPaddings(viewportHeight);
  const lineHeight = lineHeightFor(fontSize);
  const hasScript = script.trim().length > 0;

  const handleViewportLayout = useCallback(
    (event: LayoutChangeEvent) => {
      const nextHeight = event.nativeEvent.layout.height;
      setViewportHeight(nextHeight);
      onViewportHeightChange(nextHeight);
    },
    [onViewportHeightChange],
  );

  const handleTextLayout = useCallback(
    (event: LayoutChangeEvent) => {
      onTextHeightChange(event.nativeEvent.layout.height);
    },
    [onTextHeightChange],
  );

  const showFinished = recording && reachedEnd && !paused;

  return (
    <Animated.View
      pointerEvents="box-none"
      testID={testID}
      style={[
        styles.overlay,
        { height },
        paused && styles.overlayPaused,
        showFinished && styles.overlayFinished,
        animatedTopStyle,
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
          <Animated.View
            testID="script-content"
            style={[
              styles.content,
              { paddingTop: paddings.top, paddingBottom: paddings.bottom },
              animatedTextStyle,
            ]}
          >
            <Text
              testID="script-text"
              style={[styles.scriptText, { fontSize, lineHeight }]}
              onLayout={handleTextLayout}
            >
              {script}
            </Text>
          </Animated.View>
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
    </Animated.View>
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
    paddingHorizontal: 20,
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
