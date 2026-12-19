import { Ionicons } from '@expo/vector-icons';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { isRecordingLocked, type RecordingStatus } from '../engine/recordingMachine';
import {
  FONT_SIZE_MAX,
  FONT_SIZE_MIN,
  WPM_MAX,
  WPM_MIN,
  WPM_STEP,
} from '../engine/scrollEngine';
import type { HoldMode } from '../services/settingsStorage';
import { colors, radii, shadows } from '../theme';
import { RecordButton } from './RecordButton';
import { StepButton } from './StepButton';

export interface ControlBarProps {
  wpm: number;
  /** Change the speed by a number of words per minute (−/+ buttons). */
  onWpmStep: (delta: number) => void;
  /** Called when a −/+ tap or hold ends, so the value is saved immediately. */
  onSettingsCommit?: () => void;
  fontSize: number;
  onOpenFontSize: () => void;
  /** Change the font size by a step (used by A−/A+ while a take is running). */
  onFontStep: (delta: number) => void;
  onOpenScript: () => void;
  status: RecordingStatus;
  paused: boolean;
  /** True when the pause came from the overlay's tap-to-pause button. */
  scriptPaused: boolean;
  /** What holding the screen does (from Settings). */
  holdMode: HoldMode;
  /** True while the video file itself is paused along with the script. */
  videoPaused: boolean;
  reachedEnd: boolean;
  hasScript: boolean;
  recordDisabled: boolean;
  onRecordPress: () => void;
  micPermissionMissing: boolean;
  /** Opens system settings so the user can enable the microphone. */
  onEnableMic: () => void;
}

/** Points added or removed by one tap on A− / A+ during a take. */
export const FONT_STEP = 2;

/**
 * Speed and font size can be adjusted from before the countdown until the
 * take stops; they are only locked while the file is being finalised.
 */
export function canAdjustLive(status: RecordingStatus): boolean {
  return status !== 'stopping' && status !== 'saving';
}

function hintFor(
  status: RecordingStatus,
  hasScript: boolean,
  paused: boolean,
  scriptPaused: boolean,
  holdMode: HoldMode,
  videoPaused: boolean,
  reachedEnd: boolean,
): string {
  const holdToScroll = holdMode === 'holdToScroll';
  const videoNote = videoPaused ? ' · video paused' : '';
  switch (status) {
    case 'countdown':
      return 'Get ready — recording starts in a moment';
    case 'starting':
      return 'Starting the recorder…';
    case 'recording':
      if (scriptPaused) return `Script stopped${videoNote} — tap ▶ on the script to resume`;
      if (paused) {
        return holdToScroll
          ? `Stopped${videoNote} — hold anywhere to scroll`
          : `Paused${videoNote} — release to resume scrolling`;
      }
      if (reachedEnd) return 'End of script — recording continues';
      return holdToScroll
        ? 'Scrolling — release to stop · or tap ❚❚ on the script'
        : 'Hold to pause · or tap ❚❚ on the script to stop it';
    case 'stopping':
    case 'saving':
      return 'Saving to your gallery…';
    default:
      return hasScript
        ? holdToScroll
          ? 'Hold anywhere to scroll the script'
          : 'Hold anywhere to pause scrolling'
        : 'Add a script, then record with a 3-second countdown';
  }
}

interface SideControlProps {
  onPress: () => void;
  accessibilityLabel: string;
  testID: string;
  children: ReactNode;
}

function SideControl({ onPress, accessibilityLabel, testID, children }: SideControlProps) {
  // The wrapper always claims the touch so a tap never falls through to the
  // HoldLayer and pauses the script.
  return (
    <View onStartShouldSetResponder={() => true} testID={`${testID}-guard`}>
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        hitSlop={4}
        testID={testID}
        style={({ pressed }) => [styles.sideButton, pressed && styles.sideButtonPressed]}
      >
        {children}
      </Pressable>
    </View>
  );
}

/**
 * Bottom glass panel: WPM speed −/+ stepper, capture controls and a contextual
 * hint. Speed and font size stay adjustable during a take (A−/A+ replace the
 * Aa and Script buttons); editing the script itself is only possible while idle.
 */
export function ControlBar({
  wpm,
  onWpmStep,
  onSettingsCommit,
  fontSize,
  onOpenFontSize,
  onFontStep,
  onOpenScript,
  status,
  paused,
  scriptPaused,
  holdMode,
  videoPaused,
  reachedEnd,
  hasScript,
  recordDisabled,
  onRecordPress,
  micPermissionMissing,
  onEnableMic,
}: ControlBarProps) {
  const locked = isRecordingLocked(status);
  const adjustable = canAdjustLive(status);
  const hint = hintFor(
    status,
    hasScript,
    paused,
    scriptPaused,
    holdMode,
    videoPaused,
    reachedEnd,
  );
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
          <View style={styles.speedSteppers} pointerEvents="box-none">
            <StepButton
              onStep={() => onWpmStep(-WPM_STEP)}
              onCommit={onSettingsCommit}
              disabled={!adjustable || wpm <= WPM_MIN}
              accessibilityLabel={`Slower, currently ${wpm} words per minute`}
              testID="wpm-decrease"
              style={styles.speedButton}
              pressedStyle={styles.sideButtonPressed}
              disabledStyle={styles.sideButtonDisabled}
            >
              <Ionicons name="remove" size={22} color={colors.text} />
            </StepButton>
            <StepButton
              onStep={() => onWpmStep(WPM_STEP)}
              onCommit={onSettingsCommit}
              disabled={!adjustable || wpm >= WPM_MAX}
              accessibilityLabel={`Faster, currently ${wpm} words per minute`}
              testID="wpm-increase"
              style={[styles.speedButton, styles.speedButtonGap]}
              pressedStyle={styles.sideButtonPressed}
              disabledStyle={styles.sideButtonDisabled}
            >
              <Ionicons name="add" size={22} color={colors.text} />
            </StepButton>
          </View>
        </View>

        <View style={styles.transportRow} pointerEvents="box-none">
          {locked ? (
            // During a take the font sheet would cover the script, so the side
            // buttons become inline size steppers that apply instantly.
            <StepButton
              onStep={() => onFontStep(-FONT_STEP)}
              onCommit={onSettingsCommit}
              disabled={!adjustable || fontSize <= FONT_SIZE_MIN}
              accessibilityLabel={`Smaller script text, currently ${fontSize}`}
              testID="font-decrease-button"
              style={styles.sideButton}
              pressedStyle={styles.sideButtonPressed}
              disabledStyle={styles.sideButtonDisabled}
            >
              <Text style={styles.stepLabel}>A−</Text>
              <Text style={styles.stepValue}>{fontSize}</Text>
            </StepButton>
          ) : (
            <SideControl
              onPress={onOpenFontSize}
              accessibilityLabel={`Script font size, currently ${fontSize}`}
              testID="font-size-button"
            >
              <Text style={styles.aaLabel}>Aa</Text>
            </SideControl>
          )}

          <RecordButton status={status} onPress={onRecordPress} recordDisabled={recordDisabled} />

          {locked ? (
            <StepButton
              onStep={() => onFontStep(FONT_STEP)}
              onCommit={onSettingsCommit}
              disabled={!adjustable || fontSize >= FONT_SIZE_MAX}
              accessibilityLabel={`Larger script text, currently ${fontSize}`}
              testID="font-increase-button"
              style={styles.sideButton}
              pressedStyle={styles.sideButtonPressed}
              disabledStyle={styles.sideButtonDisabled}
            >
              <Text style={styles.stepLabelLarge}>A+</Text>
              <Text style={styles.stepValue}>{fontSize}</Text>
            </StepButton>
          ) : (
            <SideControl
              onPress={onOpenScript}
              accessibilityLabel="Edit script"
              testID="script-button"
            >
              <Ionicons name="create-outline" size={22} color={colors.text} />
            </SideControl>
          )}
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
  speedSteppers: {
    flex: 1,
    flexDirection: 'row',
    justifyContent: 'flex-end',
  },
  speedButton: {
    width: 64,
    height: 44,
    borderRadius: radii.md,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  speedButtonGap: {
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
  stepLabel: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '800',
    lineHeight: 18,
  },
  stepLabelLarge: {
    color: colors.text,
    fontSize: 19,
    fontWeight: '800',
    lineHeight: 22,
  },
  stepValue: {
    color: colors.textMuted,
    fontSize: 10,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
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
