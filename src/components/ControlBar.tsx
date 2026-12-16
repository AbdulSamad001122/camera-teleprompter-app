import { Ionicons } from '@expo/vector-icons';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { isRecordingLocked, type RecordingStatus } from '../engine/recordingMachine';
import { WPM_MAX, WPM_MIN, WPM_STEP } from '../engine/scrollEngine';
import { colors, radii, shadows } from '../theme';
import { hapticSelection } from '../utils/haptics';
import { RecordButton } from './RecordButton';
import { Slider } from './Slider';

export interface ControlBarProps {
  wpm: number;
  onWpmChange: (wpm: number) => void;
  fontSize: number;
  onOpenFontSize: () => void;
  onOpenScript: () => void;
  status: RecordingStatus;
  paused: boolean;
  reachedEnd: boolean;
  hasScript: boolean;
  recordDisabled: boolean;
  onRecordPress: () => void;
  micPermissionMissing: boolean;
  /** Opens system settings so the user can enable the microphone. */
  onEnableMic: () => void;
}

function hintFor(
  status: RecordingStatus,
  hasScript: boolean,
  paused: boolean,
  reachedEnd: boolean,
): string {
  switch (status) {
    case 'countdown':
      return 'Get ready — recording starts in a moment';
    case 'starting':
      return 'Starting the recorder…';
    case 'recording':
      if (paused) return 'Paused — release to resume scrolling';
      if (reachedEnd) return 'End of script — recording continues';
      return 'Hold anywhere to pause · release to resume';
    case 'stopping':
    case 'saving':
      return 'Saving to your gallery…';
    default:
      return hasScript
        ? 'Hold anywhere to pause scrolling'
        : 'Add a script, then record with a 3-second countdown';
  }
}

interface SideControlProps {
  onPress: () => void;
  disabled: boolean;
  accessibilityLabel: string;
  testID: string;
  children: ReactNode;
}

function SideControl({ onPress, disabled, accessibilityLabel, testID, children }: SideControlProps) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      pointerEvents={disabled ? 'none' : 'auto'}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled }}
      hitSlop={4}
      testID={testID}
      style={({ pressed }) => [
        styles.sideButton,
        disabled && styles.sideButtonDisabled,
        pressed && !disabled && styles.sideButtonPressed,
      ]}
    >
      {children}
    </Pressable>
  );
}

/**
 * Bottom glass panel: WPM speed slider, capture controls and a contextual
 * hint. Settings buttons are locked during a take so the scroll and camera
 * configuration stay stable while recording.
 */
export function ControlBar({
  wpm,
  onWpmChange,
  fontSize,
  onOpenFontSize,
  onOpenScript,
  status,
  paused,
  reachedEnd,
  hasScript,
  recordDisabled,
  onRecordPress,
  micPermissionMissing,
  onEnableMic,
}: ControlBarProps) {
  const locked = isRecordingLocked(status);
  const hint = hintFor(status, hasScript, paused, reachedEnd);
  const showMicNotice = micPermissionMissing && status === 'idle';

  return (
    <View style={styles.wrapper} pointerEvents="box-none">
      <View style={styles.panel} pointerEvents="box-none">
        <View style={[styles.panelBackground, shadows.floating]} pointerEvents="none" />

        {showMicNotice ? (
          <Pressable
            onPress={onEnableMic}
            accessibilityRole="button"
            accessibilityLabel="Microphone is off. Open settings to enable audio for recordings."
            testID="mic-notice"
            style={({ pressed }) => [styles.micNotice, pressed && styles.micNoticePressed]}
          >
            <Ionicons name="mic-off-outline" size={15} color={colors.pause} />
            <Text style={styles.micNoticeText}>Microphone is off — tap to enable audio</Text>
          </Pressable>
        ) : null}

        <View style={styles.speedRow} pointerEvents="box-none">
          <View style={styles.speedInfo} pointerEvents="none">
            <View style={styles.speedLabelRow}>
              <Ionicons name="speedometer-outline" size={13} color={colors.textMuted} />
              <Text style={styles.eyebrow}>SPEED</Text>
            </View>
            <Text testID="wpm-value" style={styles.speedValue}>
              {wpm} <Text style={styles.speedUnit}>WPM</Text>
            </Text>
          </View>
          <Slider
            value={wpm}
            min={WPM_MIN}
            max={WPM_MAX}
            step={WPM_STEP}
            onChange={onWpmChange}
            onSlidingComplete={() => hapticSelection()}
            disabled={locked}
            accessibilityLabel="Scroll speed"
            formatValue={(value) => `${value} words per minute`}
            testID="wpm-slider"
            style={styles.slider}
          />
        </View>

        <View style={styles.transportRow} pointerEvents="box-none">
          <SideControl
            onPress={onOpenFontSize}
            disabled={locked}
            accessibilityLabel={`Script font size, currently ${fontSize}`}
            testID="font-size-button"
          >
            <Text style={styles.aaLabel}>Aa</Text>
          </SideControl>

          <RecordButton status={status} onPress={onRecordPress} recordDisabled={recordDisabled} />

          <SideControl
            onPress={onOpenScript}
            disabled={locked}
            accessibilityLabel="Edit script"
            testID="script-button"
          >
            <Ionicons name="create-outline" size={22} color={colors.text} />
          </SideControl>
        </View>

        <View style={styles.hintWrap} pointerEvents="none">
          <Text style={styles.hintText} testID="control-hint">
            {hint}
          </Text>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    paddingHorizontal: 14,
    paddingBottom: 4,
  },
  panel: {
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 12,
    borderRadius: radii.xl,
  },
  panelBackground: {
    ...StyleSheet.absoluteFill,
    borderRadius: radii.xl,
    backgroundColor: 'rgba(10, 11, 17, 0.86)',
    borderWidth: 1,
    borderColor: colors.border,
  },
  micNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    height: 34,
    marginBottom: 10,
    paddingHorizontal: 12,
    borderRadius: radii.md,
    backgroundColor: colors.pauseSoft,
    borderWidth: 1,
    borderColor: 'rgba(255, 178, 36, 0.4)',
  },
  micNoticePressed: {
    opacity: 0.75,
  },
  micNoticeText: {
    marginLeft: 7,
    color: colors.pause,
    fontSize: 12.5,
    fontWeight: '700',
  },
  speedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 44,
  },
  speedInfo: {
    minWidth: 92,
  },
  speedLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  eyebrow: {
    marginLeft: 5,
    color: colors.textMuted,
    fontSize: 10.5,
    fontWeight: '700',
    letterSpacing: 1.3,
  },
  speedValue: {
    marginTop: 1,
    color: colors.text,
    fontSize: 18,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  speedUnit: {
    color: colors.textSecondary,
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.4,
  },
  slider: {
    flex: 1,
    marginLeft: 10,
  },
  transportRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 6,
    paddingHorizontal: 4,
  },
  sideButton: {
    width: 56,
    height: 48,
    borderRadius: radii.md,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  sideButtonPressed: {
    opacity: 0.75,
    transform: [{ scale: 0.95 }],
  },
  sideButtonDisabled: {
    opacity: 0.4,
  },
  aaLabel: {
    color: colors.text,
    fontSize: 18,
    fontWeight: '700',
    letterSpacing: -0.3,
  },
  hintWrap: {
    marginTop: 8,
    alignItems: 'center',
  },
  hintText: {
    color: colors.textSecondary,
    fontSize: 12,
    fontWeight: '600',
    letterSpacing: 0.2,
    textAlign: 'center',
  },
});
