import { Ionicons } from '@expo/vector-icons';
import type { ReactNode } from 'react';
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
import {
  BRIGHTNESS_DEFAULT,
  BRIGHTNESS_MAX,
  BRIGHTNESS_MIN,
  BRIGHTNESS_STEP,
  formatBrightness,
} from '../engine/cameraExposure';
import { ZOOM_DEFAULT, ZOOM_MAX, ZOOM_MIN, ZOOM_STEP, formatZoom } from '../engine/cameraZoom';
import type { QualityId, QualityPreset } from '../engine/quality';
import { colors, greenTheme, radii, spacing } from '../theme';
import { QualityOptions } from './QualityOptions';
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
  showLevelLine: boolean;
  onLevelLineChange: (value: boolean) => void;
  /** Flip saved front-camera videos (the preview never changes). */
  flipSavedVideo: boolean;
  onFlipSavedVideoChange: (value: boolean) => void;
  /** Bluetooth shutter remote / volume buttons control the app. */
  remoteControl?: boolean;
  onRemoteControlChange?: (value: boolean) => void;
  /** Camera brightness in exposure stops (EV). */
  brightness?: number;
  /** Change the brightness by a step (−/+ buttons). */
  onBrightnessStep?: (delta: number) => void;
  /** Framing zoom (1.0× – 2.0×). */
  zoom?: number;
  /** Change the zoom by a step (−/+ buttons). */
  onZoomStep?: (delta: number) => void;
  /** Recording presets the active camera supports (Video quality section). */
  qualityPresets?: readonly QualityPreset[];
  qualityId?: QualityId;
  /** Friendly name of the active camera, e.g. "Front Camera". */
  cameraName?: string;
  onQualityChange?: (id: QualityId) => void;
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

// ---------------------------------------------------------------- building blocks

type IconName = keyof typeof Ionicons.glyphMap;

function SectionHeader({ title }: { title: string }) {
  return (
    <Text style={styles.sectionHeader} accessibilityRole="header">
      {title}
    </Text>
  );
}

/** A rounded group of related settings, separated by thin dividers. */
function Card({ children }: { children: ReactNode }) {
  return <View style={styles.card}>{children}</View>;
}

function Divider() {
  return <View style={styles.divider} />;
}

/** Small tinted square holding a setting's icon. */
function RowIcon({ name }: { name: IconName }) {
  return (
    <View style={styles.rowIcon}>
      <Ionicons name={name} size={18} color={greenTheme.icon} />
    </View>
  );
}

interface RowLabelProps {
  title: string;
  subtitle?: string;
}

function RowLabel({ title, subtitle }: RowLabelProps) {
  return (
    <View style={styles.rowLabel}>
      <Text style={styles.rowTitle}>{title}</Text>
      {subtitle ? <Text style={styles.rowSubtitle}>{subtitle}</Text> : null}
    </View>
  );
}

interface StepperRowProps {
  icon: IconName;
  title: string;
  subtitle?: string;
  value: string;
  valueTestID: string;
  onDecrease: () => void;
  onIncrease: () => void;
  decreaseDisabled: boolean;
  increaseDisabled: boolean;
  decreaseLabel: string;
  increaseLabel: string;
  testIDPrefix: string;
  onCommit?: () => void;
}

/** A setting with a value changed by − / + (hold to repeat). */
function StepperRow({
  icon,
  title,
  subtitle,
  value,
  valueTestID,
  onDecrease,
  onIncrease,
  decreaseDisabled,
  increaseDisabled,
  decreaseLabel,
  increaseLabel,
  testIDPrefix,
  onCommit,
}: StepperRowProps) {
  return (
    <View style={styles.row}>
      <RowIcon name={icon} />
      <RowLabel title={title} subtitle={subtitle} />
      <View style={styles.stepper}>
        <StepButton
          onStep={onDecrease}
          onCommit={onCommit}
          disabled={decreaseDisabled}
          accessibilityLabel={decreaseLabel}
          testID={`${testIDPrefix}-decrease`}
          style={styles.stepButton}
          pressedStyle={styles.pressed}
          disabledStyle={styles.disabled}
        >
          <Ionicons name="remove" size={18} color={colors.text} />
        </StepButton>
        <Text style={styles.stepValue} testID={valueTestID} numberOfLines={1}>
          {value}
        </Text>
        <StepButton
          onStep={onIncrease}
          onCommit={onCommit}
          disabled={increaseDisabled}
          accessibilityLabel={increaseLabel}
          testID={`${testIDPrefix}-increase`}
          style={styles.stepButton}
          pressedStyle={styles.pressed}
          disabledStyle={styles.disabled}
        >
          <Ionicons name="add" size={18} color={colors.text} />
        </StepButton>
      </View>
    </View>
  );
}

interface SwitchRowProps {
  icon: IconName;
  title: string;
  subtitle?: string;
  value: boolean;
  onChange: (value: boolean) => void;
  disabled?: boolean;
  testIDPrefix: string;
  accessibilityLabel: string;
}

/**
 * An on/off setting. The whole row is the tap target; the Switch is the one
 * control screen readers see, so the setting is announced once.
 */
function SwitchRow({
  icon,
  title,
  subtitle,
  value,
  onChange,
  disabled = false,
  testIDPrefix,
  accessibilityLabel,
}: SwitchRowProps) {
  return (
    <Pressable
      testID={`${testIDPrefix}-row`}
      onPress={() => onChange(!value)}
      disabled={disabled}
      accessible={false}
      style={({ pressed }) => [styles.row, disabled && styles.disabled, pressed && styles.pressed]}
    >
      <RowIcon name={icon} />
      <RowLabel title={title} subtitle={subtitle} />
      <Switch
        testID={`${testIDPrefix}-switch`}
        value={value}
        disabled={disabled}
        onValueChange={onChange}
        accessibilityLabel={accessibilityLabel}
        trackColor={{ false: greenTheme.track, true: greenTheme.accent }}
        thumbColor={colors.text}
      />
    </Pressable>
  );
}

// ---------------------------------------------------------------- hold modes

interface HoldOption {
  mode: HoldMode;
  title: string;
  description: string;
}

const HOLD_OPTIONS: readonly HoldOption[] = [
  {
    mode: 'holdToPause',
    title: 'Hold to pause',
    description: 'The script scrolls by itself. Touch and hold the screen to stop it.',
  },
  {
    mode: 'holdToScroll',
    title: 'Hold to scroll',
    description: 'The script only moves while you hold the screen.',
  },
];

/**
 * App settings, in four plain groups:
 * - Video quality: the recording resolution / frame rate.
 * - Script look: how the text box looks (with a live preview).
 * - Camera: brightness, zoom and the face guide.
 * - Pausing: what holding the screen does, and whether the video pauses too.
 * Everything is saved straight away and kept until changed.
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
  showLevelLine,
  onLevelLineChange,
  flipSavedVideo,
  onFlipSavedVideoChange,
  remoteControl = true,
  onRemoteControlChange,
  brightness = BRIGHTNESS_DEFAULT,
  onBrightnessStep,
  zoom = ZOOM_DEFAULT,
  onZoomStep,
  qualityPresets,
  qualityId,
  cameraName,
  onQualityChange,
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
      swipeFromBody={false}
      testID="settings-sheet"
      sheetStyle={styles.sheet}
    >
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        testID="settings-scroll"
      >
        {/* ---------------------------------------------- Video quality */}
        {qualityPresets && qualityId && onQualityChange ? (
          <>
            <SectionHeader title="Video quality" />
            <QualityOptions
              presets={qualityPresets}
              selectedId={qualityId}
              cameraName={cameraName}
              onSelect={onQualityChange}
            />
          </>
        ) : null}

        {/* ------------------------------------------------ Script look */}
        <SectionHeader title="Script look" />
        <Card>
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

          <View style={styles.block}>
            <Text style={styles.blockTitle}>Overlay colour</Text>
            <SwatchRow
              swatches={OVERLAY_COLOR_SWATCHES}
              selected={overlayColor}
              onSelect={onOverlayColorChange}
              testIDPrefix="overlay-color"
              label="Overlay colour"
            />
          </View>
          <Divider />
          <StepperRow
            icon="contrast-outline"
            title="Overlay opacity"
            value={`${opacityPercent}%`}
            valueTestID="overlay-opacity-value"
            onDecrease={() => onOverlayOpacityStep(-OVERLAY_OPACITY_STEP)}
            onIncrease={() => onOverlayOpacityStep(OVERLAY_OPACITY_STEP)}
            decreaseDisabled={overlayOpacity <= OVERLAY_OPACITY_MIN}
            increaseDisabled={overlayOpacity >= OVERLAY_OPACITY_MAX}
            decreaseLabel={`Less opaque, currently ${opacityPercent} percent`}
            increaseLabel={`More opaque, currently ${opacityPercent} percent`}
            testIDPrefix="overlay-opacity"
            onCommit={onAppearanceCommit}
          />
          <Divider />
          <View style={styles.block}>
            <Text style={styles.blockTitle}>Text colour</Text>
            <SwatchRow
              swatches={TEXT_COLOR_SWATCHES}
              selected={textColor}
              onSelect={onTextColorChange}
              testIDPrefix="text-color"
              label="Text colour"
            />
          </View>
        </Card>

        {/* ----------------------------------------------------- Camera */}
        <SectionHeader title="Camera" />
        <Card>
          <StepperRow
            icon="sunny-outline"
            title="Brightness"
            value={formatBrightness(brightness)}
            valueTestID="brightness-value"
            onDecrease={() => onBrightnessStep?.(-BRIGHTNESS_STEP)}
            onIncrease={() => onBrightnessStep?.(BRIGHTNESS_STEP)}
            decreaseDisabled={!onBrightnessStep || brightness <= BRIGHTNESS_MIN}
            increaseDisabled={!onBrightnessStep || brightness >= BRIGHTNESS_MAX}
            decreaseLabel={`Darker, currently ${formatBrightness(brightness)}`}
            increaseLabel={`Brighter, currently ${formatBrightness(brightness)}`}
            testIDPrefix="brightness"
            onCommit={onAppearanceCommit}
          />
          <Divider />
          <StepperRow
            icon="scan-circle-outline"
            title="Zoom"
            value={formatZoom(zoom)}
            valueTestID="zoom-value"
            onDecrease={() => onZoomStep?.(-ZOOM_STEP)}
            onIncrease={() => onZoomStep?.(ZOOM_STEP)}
            decreaseDisabled={!onZoomStep || zoom <= ZOOM_MIN}
            increaseDisabled={!onZoomStep || zoom >= ZOOM_MAX}
            decreaseLabel={`Zoom out, currently ${formatZoom(zoom)}`}
            increaseLabel={`Zoom in, currently ${formatZoom(zoom)}`}
            testIDPrefix="zoom"
            onCommit={onAppearanceCommit}
          />
          <Divider />
          <SwitchRow
            icon="person-circle-outline"
            title="Face guide"
            value={showCenterGuide}
            onChange={onCenterGuideChange}
            testIDPrefix="center-guide"
            accessibilityLabel="Face centre guide"
          />
          <Divider />
          <SwitchRow
            icon="remove-outline"
            title="Level line"
            subtitle="Shows how far the camera is tilted. Turns green when it's straight."
            value={showLevelLine}
            onChange={onLevelLineChange}
            testIDPrefix="level-line"
            accessibilityLabel="Camera level line"
          />
          <Divider />
          <SwitchRow
            icon="swap-horizontal-outline"
            title="Flip saved video"
            subtitle="Front camera only. Off: saved just like the preview."
            value={flipSavedVideo}
            onChange={onFlipSavedVideoChange}
            testIDPrefix="flip-saved-video"
            accessibilityLabel="Flip saved front camera videos"
          />
        </Card>

        {/* ---------------------------------------------------- Pausing */}
        <SectionHeader title="Pausing" />
        <Card>
          <View style={styles.block}>
            <Text style={styles.blockTitle}>When you hold the screen</Text>
            <View style={styles.segmented} accessibilityRole="radiogroup">
              {HOLD_OPTIONS.map((option) => {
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
                      styles.segment,
                      selected && styles.segmentSelected,
                      pressed && !selected && styles.pressed,
                    ]}
                  >
                    <Text style={[styles.segmentText, selected && styles.segmentTextSelected]}>
                      {option.title}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
          <Divider />
          <SwitchRow
            icon="videocam-outline"
            title="Pause video too"
            subtitle={
              videoPauseSupported ? undefined : 'Needs iOS 18 or later. The video keeps recording.'
            }
            value={pauseOn}
            onChange={onPauseVideoChange}
            disabled={!videoPauseSupported}
            testIDPrefix="pause-video"
            accessibilityLabel="Pause the video too when the script stops"
          />
        </Card>

        {/* ----------------------------------------------------- Remote */}
        {onRemoteControlChange ? (
          <>
            <SectionHeader title="Bluetooth remote" />
            <Card>
              <SwitchRow
                icon="bluetooth-outline"
                title="Shutter remote"
                subtitle="Press: record / stop · Hold: pause script · 2 sec: restart · 4 sec: delete"
                value={remoteControl}
                onChange={onRemoteControlChange}
                testIDPrefix="remote-control"
                accessibilityLabel="Control the app with a Bluetooth shutter remote or the volume buttons"
              />
            </Card>
          </>
        ) : null}

        <Text style={styles.footnote}>Changes are saved automatically.</Text>
      </ScrollView>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  sheet: {
    backgroundColor: greenTheme.sheet,
    borderColor: greenTheme.sheetBorder,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingBottom: spacing.lg,
  },
  sectionHeader: {
    marginTop: spacing.lg,
    marginBottom: spacing.sm,
    marginLeft: 4,
    color: greenTheme.heading,
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 1.1,
    textTransform: 'uppercase',
  },
  card: {
    borderRadius: radii.lg,
    backgroundColor: greenTheme.card,
    borderWidth: 1,
    borderColor: greenTheme.cardBorder,
    overflow: 'hidden',
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    marginLeft: 58,
    backgroundColor: greenTheme.divider,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 62,
    paddingVertical: 10,
    paddingHorizontal: 14,
  },
  rowIcon: {
    width: 32,
    height: 32,
    borderRadius: 9,
    marginRight: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: greenTheme.iconWell,
  },
  rowLabel: {
    flex: 1,
    marginRight: 10,
  },
  rowTitle: {
    color: colors.text,
    fontSize: 15.5,
    fontWeight: '700',
  },
  rowSubtitle: {
    marginTop: 2,
    color: greenTheme.textMuted,
    fontSize: 12.5,
    lineHeight: 17,
  },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  stepButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: greenTheme.control,
  },
  stepValue: {
    width: 50,
    textAlign: 'center',
    color: colors.text,
    fontSize: 15,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  block: {
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 14,
  },
  blockTitle: {
    marginBottom: 10,
    color: colors.text,
    fontSize: 15.5,
    fontWeight: '700',
  },
  segmented: {
    flexDirection: 'row',
    padding: 3,
    borderRadius: radii.md,
    backgroundColor: greenTheme.well,
  },
  segment: {
    flex: 1,
    height: 38,
    borderRadius: radii.md - 3,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentSelected: {
    backgroundColor: greenTheme.accentDeep,
  },
  segmentText: {
    color: greenTheme.textSecondary,
    fontSize: 14,
    fontWeight: '700',
  },
  segmentTextSelected: {
    color: colors.text,
  },
  previewFrame: {
    margin: 12,
    marginBottom: 0,
    borderRadius: radii.md,
    overflow: 'hidden',
    // Grey backdrop stands in for the camera so the box strength is visible.
    backgroundColor: '#5B6472',
  },
  preview: {
    minHeight: 64,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    justifyContent: 'center',
  },
  previewText: {
    fontSize: 19,
    letterSpacing: 1,
    fontWeight: '600',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 6,
  },
  swatchRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  swatchRing: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: 'transparent',
  },
  swatchRingSelected: {
    borderColor: greenTheme.accentBright,
  },
  swatch: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  pressed: {
    opacity: 0.75,
  },
  disabled: {
    opacity: 0.4,
  },
  footnote: {
    marginTop: spacing.lg,
    textAlign: 'center',
    color: greenTheme.textMuted,
    fontSize: 12,
  },
});
