import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { RecordingStatus } from '../engine/recordingMachine';
import { useElapsedSeconds } from '../hooks/useElapsedSeconds';
import { colors, radii } from '../theme';
import { formatDuration } from '../utils/format';

export interface TopBarProps {
  status: RecordingStatus;
  startedAt: number | null;
  paused: boolean;
  /** True while the video file itself is paused; the timer freezes. */
  videoPaused?: boolean;
  reachedEnd: boolean;
  /** Long-press on the status chip opens the hidden scroll diagnostics. */
  onOpenDiagnostics: () => void;
  /** The reel new takes go into, or null when none is chosen. */
  reelName: string | null;
  onOpenReels: () => void;
  /**
   * Whether the take that was just saved is marked as best, or null when
   * there is none to mark.
   */
  lastTakeBest: boolean | null;
  onToggleBest: () => void;
}

/** Makes the 34 px chips as tall to the touch as the row itself. */
const IDLE_HIT_SLOP = { top: 5, bottom: 5, left: 2, right: 2 };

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
 * Row under the script card. During a take: the live status chip (REC timer /
 * paused / saving). Between takes: the current reel, which opens My Reels,
 * and the "Best take" button for the take that was just saved. Empty areas
 * ignore touches so holding them still pauses scrolling.
 */
export function TopBar({
  status,
  startedAt,
  paused,
  videoPaused = false,
  reachedEnd,
  onOpenDiagnostics,
  reelName,
  onOpenReels,
  lastTakeBest,
  onToggleBest,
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
        {status === 'idle' ? (
          <View style={styles.idleRow} pointerEvents="box-none">
            {lastTakeBest !== null ? (
              <Pressable
                testID="best-take-button"
                onPress={onToggleBest}
                hitSlop={IDLE_HIT_SLOP}
                accessibilityRole="button"
                accessibilityState={{ selected: lastTakeBest }}
                accessibilityLabel={
                  lastTakeBest
                    ? 'The last take is a best take. Remove the mark.'
                    : 'Mark the last take as best'
                }
                style={({ pressed }) => [
                  styles.chip,
                  styles.idleChip,
                  lastTakeBest ? chipToneStyles.pause.container : chipToneStyles.neutral.container,
                  pressed && styles.pressed,
                ]}
              >
                <Ionicons
                  name={lastTakeBest ? 'star' : 'star-outline'}
                  size={14}
                  color={lastTakeBest ? colors.pause : colors.text}
                  style={styles.chipIcon}
                />
                <Text style={[styles.chipText, { color: lastTakeBest ? colors.pause : colors.text }]}>
                  Best take
                </Text>
              </Pressable>
            ) : null}
            <Pressable
              testID="reel-chip"
              onPress={onOpenReels}
              hitSlop={IDLE_HIT_SLOP}
              accessibilityRole="button"
              accessibilityLabel={
                reelName ? `Recording in ${reelName}. Open My Reels.` : 'Open My Reels'
              }
              style={({ pressed }) => [
                styles.chip,
                styles.idleChip,
                styles.reelChip,
                chipToneStyles.neutral.container,
                pressed && styles.pressed,
              ]}
            >
              <Ionicons
                name={reelName ? 'folder' : 'folder-outline'}
                size={14}
                color={colors.text}
                style={styles.chipIcon}
              />
              <Text style={[styles.chipText, styles.reelChipText]} numberOfLines={1}>
                {reelName ?? 'My Reels'}
              </Text>
            </Pressable>
          </View>
        ) : null}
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
  idleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    maxWidth: '100%',
    paddingHorizontal: 14,
  },
  idleChip: {
    height: 34,
    paddingHorizontal: 13,
  },
  reelChip: {
    flexShrink: 1,
  },
  reelChipText: {
    flexShrink: 1,
    color: colors.text,
  },
  pressed: {
    opacity: 0.7,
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
});
