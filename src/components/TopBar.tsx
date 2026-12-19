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
  onOpenQuality: () => void;
  onOpenSettings: () => void;
  /** Long-press on the status chip opens the hidden scroll diagnostics. */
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
  if (status === 'stopping' || status === 'saving')
    return { text: 'Saving', tone: 'neutral', spinner: true };
  return null;
}

/**
 * Top overlay: live status chip (REC timer / paused / saving) plus settings
 * and quality on the right. Camera flip lives in the bottom panel. Empty
 * areas ignore touches so holding them still pauses scrolling.
 */
export function TopBar({
  status,
  startedAt,
  paused,
  videoPaused = false,
  reachedEnd,
  qualityLabel,
  locked,
  onOpenQuality,
  onOpenSettings,
  onOpenDiagnostics,
}: TopBarProps) {
  const elapsed = useElapsedSeconds(startedAt, status === 'recording' && !videoPaused);
  const chip = buildChip(status, elapsed, paused, reachedEnd);

  return (
    <View style={styles.root} pointerEvents="box-none">
      <View style={styles.chipContainer} pointerEvents="box-none">
        {chip ? (
          // Long-press the status chip (visible during a take) for the hidden
          // scroll diagnostics.
          <Pressable
            testID="status-chip-button"
            onLongPress={onOpenDiagnostics}
            delayLongPress={700}
            accessibilityRole="button"
            accessibilityLabel="Recording status. Long press for scroll diagnostics."
          >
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
                <Ionicons
                  name="ellipsis-horizontal"
                  size={13}
                  color={colors.textSecondary}
                  style={styles.chipIcon}
                />
              ) : null}
              <Text style={[styles.chipText, chipToneStyles[chip.tone].text]} numberOfLines={1}>
                {chip.text}
              </Text>
            </View>
          </Pressable>
        ) : null}
      </View>

      <View style={styles.actions} pointerEvents="box-none">
        <PillButton
          label={qualityLabel}
          onPress={onOpenQuality}
          accessibilityLabel={`Recording quality: ${qualityLabel}. Tap to change.`}
          disabled={locked}
          testID="quality-button"
        />
        <IconButton
          name="settings-outline"
          onPress={onOpenSettings}
          accessibilityLabel="Settings"
          disabled={locked}
          testID="settings-button"
          style={styles.settingsButton}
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
    justifyContent: 'flex-end',
    paddingHorizontal: 14,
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
    marginRight: 7,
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
  settingsButton: {
    marginLeft: 8,
  },
});
