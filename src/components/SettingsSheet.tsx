import { Ionicons } from '@expo/vector-icons';
import { Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';

import {
  OVERLAY_COLOR_SWATCHES,
  OVERLAY_OPACITY_MAX,
  OVERLAY_OPACITY_MIN,
  OVERLAY_OPACITY_STEP,
  overlayPalette,
  TEXT_COLOR_SWATCHES,
  isLightColor,
  type ColorSwatch,
} from '../engine/overlayAppearance';
import type { HoldMode } from '../services/settingsStorage';
import { colors, radii, spacing } from '../theme';
import { Sheet } from './Sheet';
import { StepButton } from './StepButton';

export interface SettingsSheetProps {
  visible: boolean;
  holdMode: HoldMode;
  pauseVideoWithScript: boolean;
  /** False on phones whose recorder cannot pause (iOS below 18). */
  videoPauseSupported?: boolean;
  onHoldModeChange: (mode: HoldMode) => void;
  onPauseVideoChange: (value: boolean) => void;
  overlayColor: string;
  overlayOpacity: number;
  textColor: string;
  onOverlayColorChange: (color: string) => void;
  /** Change the overlay opacity by a step (−/+ buttons). */
  onOverlayOpacityStep: (delta: number) => void;
  onTextColorChange: (color: string) => void;
  /** Called when an opacity tap or hold ends, so it is saved immediately. */
  onAppearanceCommit?: () => void;
  /** Centre line and face outline over the camera view. */
  showCenterGuide: boolean;
  onCenterGuideChange: (value: boolean) => void;
  onClose: () => void;
}

interface SwatchRowProps {
  swatches: readonly ColorSwatch[];
  selected: string;
  onSelect: (color: string) => void;
  testIDPrefix: string;
  label: string;
}

function SwatchRow({ swatches, selected, onSelect, testIDPrefix, label }: SwatchRowProps) {
  return (
    <View style={styles.swatchRow} accessibilityRole="radiogroup">
      {swatches.map((swatch) => {
        const isSelected = swatch.hex.toUpperCase() === selected.toUpperCase();
        return (
          <Pressable
            key={swatch.hex}
            testID={`${testIDPrefix}-${swatch.name}`}
            onPress={() => onSelect(swatch.hex)}
            accessibilityRole="radio"
            accessibilityLabel={`${label} ${swatch.name}`}
            accessibilityState={{ selected: isSelected, checked: isSelected }}
            hitSlop={4}
            style={({ pressed }) => [
              styles.swatchRing,
              isSelected && styles.swatchRingSelected,
              pressed && styles.pressed,
            ]}
          >
            <View style={[styles.swatch, { backgroundColor: swatch.hex }]}>
              {isSelected ? (
                <Ionicons
                  name="checkmark"
                  size={16}
                  color={isLightColor(swatch.hex) ? '#000000' : '#FFFFFF'}
                />
              ) : null}
            </View>
          </Pressable>
        );
      })}
    </View>
  );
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
 * App settings: what the hold gesture does, whether stopping the script also
 * pauses the video, and the overlay's colours. Choices are saved straight
 * away and kept until the user changes them.
 */
export function SettingsSheet({
  visible,
  holdMode,
  pauseVideoWithScript,
  videoPauseSupported = true,
  onHoldModeChange,
  onPauseVideoChange,
  overlayColor,
  overlayOpacity,
  textColor,
  onOverlayColorChange,
  onOverlayOpacityStep,
  onTextColorChange,
  onAppearanceCommit,
  showCenterGuide,
  onCenterGuideChange,
  onClose,
}: SettingsSheetProps) {
  const pauseOn = videoPauseSupported && pauseVideoWithScript;
  const palette = overlayPalette(overlayColor, overlayOpacity, textColor);
  const opacityPercent = Math.round(overlayOpacity * 100);
  return (
    <Sheet
      visible={visible}
      title="Settings"
      onClose={onClose}
      heightRatio={0.86}
      testID="settings-sheet"
    >
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        testID="settings-scroll"
      >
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
            trackColor={{
              false: 'rgba(255, 255, 255, 0.18)',
              true: colors.accent,
            }}
            thumbColor={colors.text}
          />
        </Pressable>

        <Text style={[styles.sectionTitle, styles.sectionSpaced]}>Framing</Text>
        {/* As above: the row is the tap target, the Switch is what screen readers see. */}
        <Pressable
          testID="center-guide-row"
          onPress={() => onCenterGuideChange(!showCenterGuide)}
          accessible={false}
          style={({ pressed }) => [styles.option, pressed && styles.pressed]}
        >
          <Ionicons
            name="scan-outline"
            size={22}
            color={showCenterGuide ? colors.text : colors.textSecondary}
            style={styles.optionIcon}
          />
          <View style={styles.optionText}>
            <Text style={styles.optionTitle}>Face centre guide</Text>
            <Text style={styles.optionDescription}>
              {showCenterGuide
                ? 'On: a centre line and face outline help you keep your face in the middle. They are never recorded.'
                : 'Off: no guide on the camera view.'}
            </Text>
          </View>
          <Switch
            testID="center-guide-switch"
            value={showCenterGuide}
            onValueChange={onCenterGuideChange}
            accessibilityLabel="Face centre guide"
            trackColor={{ false: 'rgba(255, 255, 255, 0.18)', true: colors.accent }}
            thumbColor={colors.text}
          />
        </Pressable>

        <Text style={[styles.sectionTitle, styles.sectionSpaced]}>Script appearance</Text>
        <View style={styles.previewFrame}>
          <View
            testID="appearance-preview"
            style={[styles.preview, { backgroundColor: palette.background }]}
          >
            <Text
              style={[
                styles.previewText,
                { color: palette.text, textShadowColor: palette.textShadow },
              ]}
            >
              This is how your script will look.
            </Text>
          </View>
        </View>

        <Text style={styles.fieldLabel}>Background colour</Text>
        <SwatchRow
          swatches={OVERLAY_COLOR_SWATCHES}
          selected={overlayColor}
          onSelect={onOverlayColorChange}
          testIDPrefix="overlay-color"
          label="Background colour"
        />

        <View style={styles.opacityRow}>
          <View style={styles.optionText}>
            <Text style={styles.fieldLabelInline}>Background opacity</Text>
            <Text style={styles.opacityValue} testID="overlay-opacity-value">
              {opacityPercent}%
            </Text>
          </View>
          <StepButton
            onStep={() => onOverlayOpacityStep(-OVERLAY_OPACITY_STEP)}
            onCommit={onAppearanceCommit}
            disabled={overlayOpacity <= OVERLAY_OPACITY_MIN}
            accessibilityLabel={`Less opaque, currently ${opacityPercent} percent`}
            testID="overlay-opacity-decrease"
            style={styles.stepButton}
            pressedStyle={styles.pressed}
            disabledStyle={styles.optionDisabled}
          >
            <Ionicons name="remove" size={20} color={colors.text} />
          </StepButton>
          <StepButton
            onStep={() => onOverlayOpacityStep(OVERLAY_OPACITY_STEP)}
            onCommit={onAppearanceCommit}
            disabled={overlayOpacity >= OVERLAY_OPACITY_MAX}
            accessibilityLabel={`More opaque, currently ${opacityPercent} percent`}
            testID="overlay-opacity-increase"
            style={[styles.stepButton, styles.stepButtonGap]}
            pressedStyle={styles.pressed}
            disabledStyle={styles.optionDisabled}
          >
            <Ionicons name="add" size={20} color={colors.text} />
          </StepButton>
        </View>

        <Text style={styles.fieldLabel}>Text colour</Text>
        <SwatchRow
          swatches={TEXT_COLOR_SWATCHES}
          selected={textColor}
          onSelect={onTextColorChange}
          testIDPrefix="text-color"
          label="Text colour"
        />

        <Text style={styles.note}>
          Settings are saved automatically and kept until you change them.
        </Text>
      </ScrollView>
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
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingBottom: spacing.lg,
  },
  previewFrame: {
    borderRadius: radii.lg,
    overflow: 'hidden',
    // A checker-ish backdrop so the opacity is visible in the preview.
    backgroundColor: '#5B6472',
  },
  preview: {
    minHeight: 72,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    justifyContent: 'center',
  },
  previewText: {
    fontSize: 20,
    fontWeight: '600',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 6,
  },
  fieldLabel: {
    marginTop: spacing.lg,
    marginBottom: spacing.sm,
    color: colors.textSecondary,
    fontSize: 14,
    fontWeight: '700',
  },
  fieldLabelInline: {
    color: colors.textSecondary,
    fontSize: 14,
    fontWeight: '700',
  },
  swatchRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  swatchRing: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: 'transparent',
  },
  swatchRingSelected: {
    borderColor: colors.accent,
  },
  swatch: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  opacityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: spacing.lg,
  },
  opacityValue: {
    marginTop: 2,
    color: colors.text,
    fontSize: 17,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  stepButton: {
    width: 56,
    height: 44,
    borderRadius: radii.md,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    borderWidth: 1,
    borderColor: colors.border,
  },
  stepButtonGap: {
    marginLeft: spacing.sm,
  },
  note: {
    marginTop: spacing.lg,
    color: colors.textMuted,
    fontSize: 12.5,
    lineHeight: 18,
  },
});
