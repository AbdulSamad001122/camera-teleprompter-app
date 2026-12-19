import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { RecordingStatus } from '../engine/recordingMachine';
import { useElapsedSeconds } from '../hooks/useElapsedSeconds';
import { colors, radii } from '../theme';
import { formatDuration } from '../utils/format';
import { IconButton, PillButton } from './IconButton';

export interface TopBarProps {
  status: RecordingStatus;
  startedAt: number | null;
  paused: boolean;
  /** True while the video file itself is paused; the timer freezes. */
  videoPaused?: boolean;
  reachedEnd: boolean;
  qualityLabel: string;
  /** True whenever the UI is locked (countdown, recording, saving). */
  locked: boolean;
  /** Whether the flip button is usable right now (also during a take). */
  canFlip: boolean;
  onOpenQuality: () => void;
  onOpenSettings: () => void;
  onFlipCamera: () => void;
  /** Long-press on the brand mark opens the hidden scroll diagnostics. */
  onOpenDiagnostics: () => void;
}

type ChipTone = 'rec' | 'pause' | 'success' | 'neutral';

interface ChipModel {
  text: string;
  tone: ChipTone;
  icon?: 'pause' | 'checkmark';
  dot?: boolean;
  spinner?: boolean;
}

function buildChip(
  status: RecordingStatus,
  elapsed: number,
  paused: boolean,
  reachedEnd: boolean,
): ChipModel | null {
  if (status === 'recording') {
    const time = formatDuration(elapsed);
    if (paused) return { text: `Paused ${time}`, tone: 'pause', icon: 'pause' };
    if (reachedEnd) return { text: `Done ${time}`, tone: 'success', icon: 'checkmark' };
    return { text: `REC ${time}`, tone: 'rec', dot: true };
  }
  if (status === 'starting') return { text: 'Starting', tone: 'neutral', spinner: true };
  if (status === 'stopping' || status === 'saving') return { text: 'Saving', tone: 'neutral', spinner: true };
  return null;
}

/**
 * Top overlay: brand mark, live status chip (REC timer / paused / saving),
 * quality selector and camera flip. Non-interactive parts ignore touches so
 * holding them still pauses scrolling.
 */
export function TopBar({
  status,
  startedAt,
  paused,
  videoPaused = false,
  reachedEnd,
  qualityLabel,
  locked,
  canFlip,
  onOpenQuality,
  onOpenSettings,
  onFlipCamera,
  onOpenDiagnostics,
}: TopBarProps) {
  const elapsed = useElapsedSeconds(startedAt, status === 'recording' && !videoPaused);
  const chip = buildChip(status, elapsed, paused, reachedEnd);

  return (
    <View style={styles.root} pointerEvents="box-none">
      <Pressable
        testID="brand-button"
        style={styles.brand}
        onLongPress={onOpenDiagnostics}
        delayLongPress={700}
        accessibilityRole="button"
        accessibilityLabel="Teleprompter Camera. Long press for scroll diagnostics."
      >
        <Ionicons name="videocam" size={17} color={colors.text} />
      </Pressable>

      <View style={styles.chipContainer} pointerEvents="none">
        {chip ? (
          <View
            testID="status-chip"
            accessibilityLiveRegion="polite"
            style={[styles.chip, chipToneStyles[chip.tone].container]}
          >
            {chip.dot ? <View style={styles.recDot} /> : null}
            {chip.icon ? (
              <Ionicons
                name={chip.icon}
                size={12}
                color={chipToneStyles[chip.tone].text.color}
                style={styles.chipIcon}
              />
            ) : null}
            {chip.spinner ? (
              <Ionicons name="ellipsis-horizontal" size={13} color={colors.textSecondary} style={styles.chipIcon} />
            ) : null}
            <Text style={[styles.chipText, chipToneStyles[chip.tone].text]} numberOfLines={1}>
              {chip.text}
            </Text>
          </View>
        ) : null}
      </View>

      <View style={styles.actions} pointerEvents="box-none">
        <IconButton
          name="settings-outline"
          onPress={onOpenSettings}
          accessibilityLabel="Settings"
          disabled={locked}
          testID="settings-button"
          style={styles.settingsButton}
        />
        <PillButton
          label={qualityLabel}
          onPress={onOpenQuality}
          accessibilityLabel={`Recording quality: ${qualityLabel}. Tap to change.`}
          disabled={locked}
          testID="quality-button"
        />
        <IconButton
          name="camera-reverse-outline"
          onPress={onFlipCamera}
          accessibilityLabel="Switch camera"
          disabled={!canFlip}
          testID="flip-camera-button"
          style={styles.flipButton}
        />
      </View>
    </View>
  );
}

const chipToneStyles: Record<ChipTone, { container: object; text: { color: string } }> = {
  rec: {
    container: { backgroundColor: colors.accentSoft, borderColor: 'rgba(255, 74, 94, 0.5)' },
    text: { color: '#FFDCE0' },
  },
  pause: {
    container: { backgroundColor: colors.pauseSoft, borderColor: 'rgba(255, 178, 36, 0.5)' },
    text: { color: colors.pause },
  },
  success: {
    container: { backgroundColor: colors.successSoft, borderColor: 'rgba(61, 220, 151, 0.45)' },
    text: { color: colors.success },
  },
  neutral: {
    container: { backgroundColor: colors.surface, borderColor: colors.border },
    text: { color: colors.textSecondary },
  },
};

const styles = StyleSheet.create({
  root: {
    height: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
  },
  brand: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  chipContainer: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 30,
    paddingHorizontal: 11,
    borderRadius: radii.pill,
    borderWidth: 1,
  },
  recDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.accent,
  },
  chipIcon: {
    marginRight: 5,
  },
  chipText: {
    fontSize: 12.5,
    fontWeight: '700',
    letterSpacing: 0.3,
    fontVariant: ['tabular-nums'],
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  flipButton: {
    marginLeft: 8,
  },
  settingsButton: {
    marginRight: 8,
  },
});
