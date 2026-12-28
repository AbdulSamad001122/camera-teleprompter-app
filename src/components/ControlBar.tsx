import { Ionicons } from '@expo/vector-icons';
import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { isRecordingLocked, type RecordingStatus } from '../engine/recordingMachine';
import { FONT_SIZE_MAX, FONT_SIZE_MIN, WPM_MAX, WPM_MIN, WPM_STEP } from '../engine/scrollEngine';
import type { HoldMode } from '../services/settingsStorage';
import { colors, radii } from '../theme';
import { LastRecordingButton } from './LastRecordingButton';
import { RecordButton } from './RecordButton';
import { FOLDER_BUTTON_HEIGHT } from './FolderButton';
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
  recordDisabled: boolean;
  onRecordPress: () => void;
  /**
   * Throw the current take away and start again from a 3-2-1 countdown.
   * Shown next to the stop button while recording.
   */
  onRestartPress?: () => void;
  /** Delete the current take without saving it (record button dragged down). */
  onDiscard: () => void;
  /** Opens the Settings page (also where the video quality is chosen). */
  onOpenSettings?: () => void;
  micPermissionMissing: boolean;
  /** Opens system settings so the user can enable the microphone. */
  onEnableMic: () => void;
  /** Shown under the record button between takes, where a take has its hint. */
  belowRecord?: ReactNode;
  /** Shown between takes in the bottom-left corner, opposite Settings. */
  corner?: ReactNode;
  /** Gallery id of the latest saved take (thumbnail button), or null. */
  lastRecordingId?: string | null;
  onOpenLastRecording?: () => void;
  /** Flip between front and back camera (also mid-take, when supported). */
  onFlipCamera?: () => void;
  /** Whether the flip button is usable right now. */
  canFlip?: boolean;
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
      return '';
  }
}

interface ToolButtonProps {
  onPress: () => void;
  accessibilityLabel: string;
  testID: string;
  children: ReactNode;
}

/** Compact square button for the tools row (Aa, edit script). */
function ToolButton({ onPress, accessibilityLabel, testID, children }: ToolButtonProps) {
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
        style={({ pressed }) => [styles.toolButton, pressed && styles.pressed]}
      >
        {children}
      </Pressable>
    </View>
  );
}

/**
 * Bottom glass panel, laid out like a camera app:
 *
 * - Tools row: reading speed (− value +) on the left; text size (Aa) and
 *   edit script on the right. During a take these become A− / A+ so the size
 *   can change live without a sheet covering the script.
 * - Capture row: the record button alone in the middle, flip camera on the
 *   left and the latest-recording thumbnail on the right, each centred in its
 *   half so nothing crowds the record button.
 * - Underneath: a contextual hint during a take, `belowRecord` between takes.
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
  recordDisabled,
  onRecordPress,
  onRestartPress,
  onDiscard,
  onOpenSettings,
  micPermissionMissing,
  onEnableMic,
  belowRecord,
  corner,
  lastRecordingId = null,
  onOpenLastRecording,
  onFlipCamera,
  canFlip = false,
}: ControlBarProps) {
  const locked = isRecordingLocked(status);
  // The bin under the record button takes the hint's place while it shows.
  const [binShown, setBinShown] = useState(false);
  const adjustable = canAdjustLive(status);
  const hint = hintFor(status, paused, scriptPaused, holdMode, videoPaused, reachedEnd);
  const showMicNotice = micPermissionMissing && status === 'idle';
  const flipDisabled = !canFlip || !onFlipCamera;

  return (
    <View style={styles.wrapper} pointerEvents="box-none">
      <View style={styles.panel} pointerEvents="box-none">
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

        {/* ---------------------------------------------------- tools row */}
        <View style={styles.toolsRow} pointerEvents="box-none">
          <View style={styles.speedGroup} pointerEvents="box-none">
            <StepButton
              onStep={() => onWpmStep(-WPM_STEP)}
              onCommit={onSettingsCommit}
              disabled={!adjustable || wpm <= WPM_MIN}
              accessibilityLabel={`Slower, currently ${wpm} words per minute`}
              testID="wpm-decrease"
              style={styles.stepperButton}
              pressedStyle={styles.pressed}
              disabledStyle={styles.disabled}
            >
              <Ionicons name="remove" size={20} color={colors.text} />
            </StepButton>
            <View style={styles.speedInfo} pointerEvents="none">
              <Text style={styles.eyebrow}>SPEED</Text>
              <Text testID="wpm-value" style={styles.speedValue}>
                {wpm} <Text style={styles.speedUnit}>WPM</Text>
              </Text>
            </View>
            <StepButton
              onStep={() => onWpmStep(WPM_STEP)}
              onCommit={onSettingsCommit}
              disabled={!adjustable || wpm >= WPM_MAX}
              accessibilityLabel={`Faster, currently ${wpm} words per minute`}
              testID="wpm-increase"
              style={styles.stepperButton}
              pressedStyle={styles.pressed}
              disabledStyle={styles.disabled}
            >
              <Ionicons name="add" size={20} color={colors.text} />
            </StepButton>
          </View>

          <View style={styles.toolGroup} pointerEvents="box-none">
            {locked ? (
              // During a take the font sheet would cover the script, so the
              // tools become inline size steppers that apply instantly.
              <>
                <StepButton
                  onStep={() => onFontStep(-FONT_STEP)}
                  onCommit={onSettingsCommit}
                  disabled={!adjustable || fontSize <= FONT_SIZE_MIN}
                  accessibilityLabel={`Smaller script text, currently ${fontSize}`}
                  testID="font-decrease-button"
                  style={styles.toolButton}
                  pressedStyle={styles.pressed}
                  disabledStyle={styles.disabled}
                >
                  <Text style={styles.stepLabel}>A−</Text>
                  <Text style={styles.stepValue}>{fontSize}</Text>
                </StepButton>
                <StepButton
                  onStep={() => onFontStep(FONT_STEP)}
                  onCommit={onSettingsCommit}
                  disabled={!adjustable || fontSize >= FONT_SIZE_MAX}
                  accessibilityLabel={`Larger script text, currently ${fontSize}`}
                  testID="font-increase-button"
                  style={styles.toolButton}
                  pressedStyle={styles.pressed}
                  disabledStyle={styles.disabled}
                >
                  <Text style={styles.stepLabelLarge}>A+</Text>
                  <Text style={styles.stepValue}>{fontSize}</Text>
                </StepButton>
              </>
            ) : (
              <>
                <ToolButton
                  onPress={onOpenFontSize}
                  accessibilityLabel={`Script font size, currently ${fontSize}`}
                  testID="font-size-button"
                >
                  <Text style={styles.aaLabel}>Aa</Text>
                </ToolButton>
                <ToolButton
                  onPress={onOpenScript}
                  accessibilityLabel="Edit script"
                  testID="script-button"
                >
                  <Ionicons name="create-outline" size={21} color={colors.text} />
                </ToolButton>
              </>
            )}
          </View>
        </View>

        {/* -------------------------------------------------- capture row */}
        <View style={styles.captureRow} pointerEvents="box-none">
          <View style={styles.captureSide} pointerEvents="box-none">
            <View onStartShouldSetResponder={() => true} testID="flip-camera-button-guard">
              <Pressable
                onPress={() => onFlipCamera?.()}
                disabled={flipDisabled}
                accessibilityRole="button"
                accessibilityLabel="Switch camera"
                accessibilityState={{ disabled: flipDisabled }}
                hitSlop={6}
                testID="flip-camera-button"
                style={({ pressed }) => [
                  styles.flipButton,
                  flipDisabled && styles.disabled,
                  pressed && !flipDisabled && styles.pressed,
                ]}
              >
                <Ionicons name="camera-reverse-outline" size={24} color={colors.text} />
              </Pressable>
            </View>
          </View>

          <RecordButton
            status={status}
            onPress={onRecordPress}
            onDiscard={onDiscard}
            onBinShownChange={setBinShown}
            recordDisabled={recordDisabled}
          />

          <View style={styles.captureSide} pointerEvents="box-none">
            {status === 'recording' && onRestartPress ? (
              // Same spot as the thumbnail, which is unusable during a take.
              <View onStartShouldSetResponder={() => true} testID="restart-button-guard">
                <Pressable
                  onPress={onRestartPress}
                  accessibilityRole="button"
                  accessibilityLabel="Restart take"
                  accessibilityHint="Throws this take away without saving it and counts down to a new one"
                  hitSlop={6}
                  testID="restart-button"
                  style={({ pressed }) => [styles.flipButton, pressed && styles.pressed]}
                >
                  <Ionicons name="refresh" size={24} color={colors.text} />
                </Pressable>
              </View>
            ) : (
              <LastRecordingButton
                assetId={lastRecordingId}
                disabled={locked || !onOpenLastRecording}
                onPress={() => onOpenLastRecording?.()}
              />
            )}
          </View>
        </View>

        {status === 'idle' ? (
          <View style={styles.idleRow} pointerEvents="box-none">
            {belowRecord}
          </View>
        ) : (
          <View style={[styles.hintWrap, binShown && styles.hintHidden]} pointerEvents="none">
            <Text style={styles.hintText} testID="control-hint">
              {hint}
            </Text>
          </View>
        )}

        {status === 'idle' && corner ? <View style={styles.leftCorner}>{corner}</View> : null}

        {onOpenSettings ? (
          // On its own in the bottom-right corner of the screen; locked from
          // the countdown until the take is saved.
          <View
            style={styles.settingsCorner}
            onStartShouldSetResponder={() => true}
            testID="settings-button-guard"
          >
            <Pressable
              onPress={onOpenSettings}
              disabled={locked}
              accessibilityRole="button"
              accessibilityLabel="Settings"
              accessibilityState={{ disabled: locked }}
              hitSlop={8}
              testID="settings-button"
              style={({ pressed }) => [
                styles.settingsButton,
                locked && styles.disabled,
                pressed && !locked && styles.pressed,
              ]}
            >
              <Ionicons name="settings-outline" size={24} color={colors.text} />
            </Pressable>
          </View>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    paddingHorizontal: 12,
    paddingBottom: 4,
  },
  // No panel background: the controls float straight on the camera image,
  // each with its own soft see-through fill, for a clean minimal look.
  panel: {
    paddingHorizontal: 10,
    paddingTop: 8,
    paddingBottom: 8,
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
  // Tools row ---------------------------------------------------------------
  toolsRow: {
    marginBottom: 18,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  speedGroup: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  stepperButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.glass,
  },
  speedInfo: {
    width: 82,
    alignItems: 'center',
  },
  eyebrow: {
    textShadowColor: colors.textHalo,
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 4,
    color: colors.textSecondary,
    fontSize: 9.5,
    fontWeight: '700',
    letterSpacing: 1.3,
  },
  speedValue: {
    textShadowColor: colors.textHalo,
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 4,
    color: colors.text,
    fontSize: 17,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  speedUnit: {
    color: colors.textSecondary,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.4,
  },
  toolGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    columnGap: 8,
  },
  toolButton: {
    width: 46,
    height: 42,
    borderRadius: radii.sm,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.glass,
  },
  aaLabel: {
    textShadowColor: colors.textHalo,
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 4,
    color: colors.text,
    fontSize: 17,
    fontWeight: '700',
    letterSpacing: -0.3,
  },
  stepLabel: {
    textShadowColor: colors.textHalo,
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 4,
    color: colors.text,
    fontSize: 14,
    fontWeight: '800',
    lineHeight: 17,
  },
  stepLabelLarge: {
    textShadowColor: colors.textHalo,
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 4,
    color: colors.text,
    fontSize: 17,
    fontWeight: '800',
    lineHeight: 20,
  },
  stepValue: {
    textShadowColor: colors.textHalo,
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 4,
    color: colors.textMuted,
    fontSize: 9.5,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  // Capture row -------------------------------------------------------------
  captureRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  captureSide: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // Lifted a little and set in from the edge, clear of the screen corner.
  settingsCorner: {
    position: 'absolute',
    right: 8,
    bottom: 16,
  },
  leftCorner: {
    position: 'absolute',
    left: 8,
    bottom: 16,
  },
  settingsButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.glass,
  },
  flipButton: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.glass,
  },
  pressed: {
    opacity: 0.75,
    transform: [{ scale: 0.95 }],
  },
  disabled: {
    opacity: 0.4,
  },
  // As tall as the hint, so nothing moves when a take starts.
  idleRow: {
    marginTop: 8,
    // Clear of both corners, and so exactly under the record button.
    paddingHorizontal: 50,
    minHeight: FOLDER_BUTTON_HEIGHT,
    alignItems: 'center',
  },
  hintWrap: {
    marginTop: 8,
    // Clear of the settings button in the bottom-right corner.
    paddingHorizontal: 44,
    minHeight: FOLDER_BUTTON_HEIGHT,
    alignItems: 'center',
    justifyContent: 'center',
  },
  hintHidden: {
    opacity: 0,
  },
  hintText: {
    textShadowColor: colors.textHalo,
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 4,
    color: colors.textSecondary,
    fontSize: 12,
    fontWeight: '600',
    letterSpacing: 0.2,
    textAlign: 'center',
  },
});
