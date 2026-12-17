import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, Switch, Text, View } from 'react-native';

import type { HoldMode } from '../services/settingsStorage';
import { colors, radii, spacing } from '../theme';
import { Sheet } from './Sheet';

export interface SettingsSheetProps {
  visible: boolean;
  holdMode: HoldMode;
  pauseVideoWithScript: boolean;
  /** False on phones whose recorder cannot pause (iOS below 18). */
  videoPauseSupported?: boolean;
  onHoldModeChange: (mode: HoldMode) => void;
  onPauseVideoChange: (value: boolean) => void;
  onClose: () => void;
}

interface HoldOption {
  mode: HoldMode;
  title: string;
  description: string;
  icon: keyof typeof Ionicons.glyphMap;
}

const HOLD_OPTIONS: readonly HoldOption[] = [
  {
    mode: 'holdToPause',
    title: 'Hold to pause',
    description: 'The script scrolls on its own. Press and hold to stop it, release to continue.',
    icon: 'hand-left-outline',
  },
  {
    mode: 'holdToScroll',
    title: 'Hold to scroll',
    description: 'The script only moves while you hold the screen. Release to stop it.',
    icon: 'finger-print-outline',
  },
];

/**
 * App settings: what the hold gesture does, and whether stopping the script
 * also pauses the video. Choices are saved straight away and kept until the
 * user changes them.
 */
export function SettingsSheet({
  visible,
  holdMode,
  pauseVideoWithScript,
  videoPauseSupported = true,
  onHoldModeChange,
  onPauseVideoChange,
  onClose,
}: SettingsSheetProps) {
  const pauseOn = videoPauseSupported && pauseVideoWithScript;
  return (
    <Sheet visible={visible} title="Settings" onClose={onClose} testID="settings-sheet">
      <Text style={styles.sectionTitle}>Holding the screen</Text>
      <View accessibilityRole="radiogroup">
        {HOLD_OPTIONS.map((option, index) => {
          const selected = option.mode === holdMode;
          return (
            <Pressable
              key={option.mode}
              testID={`hold-mode-${option.mode}`}
              onPress={() => onHoldModeChange(option.mode)}
              accessibilityRole="radio"
              accessibilityLabel={`${option.title}. ${option.description}`}
              accessibilityState={{ selected, checked: selected }}
              style={({ pressed }) => [
                styles.option,
                index > 0 && styles.optionSpaced,
                selected && styles.optionSelected,
                pressed && styles.pressed,
              ]}
            >
              <Ionicons
                name={option.icon}
                size={22}
                color={selected ? colors.text : colors.textSecondary}
                style={styles.optionIcon}
              />
              <View style={styles.optionText}>
                <Text style={styles.optionTitle}>{option.title}</Text>
                <Text style={styles.optionDescription}>{option.description}</Text>
              </View>
              <Ionicons
                name={selected ? 'checkmark-circle' : 'ellipse-outline'}
                size={24}
                color={selected ? colors.accent : colors.textMuted}
              />
            </Pressable>
          );
        })}
      </View>

      <Text style={[styles.sectionTitle, styles.sectionSpaced]}>When the script stops</Text>
      {/* The row is a big tap target; the Switch is the one control screen
          readers see, so the setting is announced once. */}
      <Pressable
        testID="pause-video-row"
        onPress={() => onPauseVideoChange(!pauseVideoWithScript)}
        disabled={!videoPauseSupported}
        accessible={false}
        style={({ pressed }) => [
          styles.option,
          !videoPauseSupported && styles.optionDisabled,
          pressed && styles.pressed,
        ]}
      >
        <Ionicons
          name="videocam-outline"
          size={22}
          color={pauseOn ? colors.text : colors.textSecondary}
          style={styles.optionIcon}
        />
        <View style={styles.optionText}>
          <Text style={styles.optionTitle}>Pause the video too</Text>
          <Text style={styles.optionDescription}>
            {!videoPauseSupported
              ? 'Needs iOS 18 or later. On this phone the video keeps recording while the script is stopped.'
              : pauseVideoWithScript
                ? 'On: the video pauses with the script and continues in the same file when it resumes.'
                : 'Off: only the script stops; the video keeps recording.'}
          </Text>
        </View>
        <Switch
          testID="pause-video-switch"
          value={pauseOn}
          disabled={!videoPauseSupported}
          onValueChange={onPauseVideoChange}
          accessibilityLabel="Pause the video too when the script stops"
          trackColor={{ false: 'rgba(255, 255, 255, 0.18)', true: colors.accent }}
          thumbColor={colors.text}
        />
      </Pressable>

      <Text style={styles.note}>Settings are saved automatically and kept until you change them.</Text>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  sectionTitle: {
    color: colors.textMuted,
    fontSize: 11.5,
    fontWeight: '700',
    letterSpacing: 1.2,
    textTransform: 'uppercase',
    marginBottom: spacing.sm,
  },
  sectionSpaced: {
    marginTop: spacing.xl,
  },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14,
    paddingLeft: spacing.md,
    paddingRight: spacing.md,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: 'rgba(255, 255, 255, 0.04)',
  },
  optionDisabled: {
    opacity: 0.55,
  },
  optionSpaced: {
    marginTop: spacing.sm,
  },
  optionSelected: {
    borderColor: 'rgba(255, 74, 94, 0.65)',
    backgroundColor: colors.accentSoft,
  },
  pressed: {
    opacity: 0.8,
  },
  optionIcon: {
    marginRight: spacing.md,
  },
  optionText: {
    flex: 1,
    marginRight: spacing.md,
  },
  optionTitle: {
    color: colors.text,
    fontSize: 15.5,
    fontWeight: '800',
  },
  optionDescription: {
    marginTop: 3,
    color: colors.textSecondary,
    fontSize: 13,
    fontWeight: '500',
    lineHeight: 18,
  },
  note: {
    marginTop: spacing.lg,
    color: colors.textMuted,
    fontSize: 12.5,
    lineHeight: 18,
  },
});
