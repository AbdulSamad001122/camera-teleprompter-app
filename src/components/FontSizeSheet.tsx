import { StyleSheet, Text, View } from 'react-native';

import { clampFontSize, FONT_SIZE_MAX, FONT_SIZE_MIN, lineHeightFor } from '../engine/scrollEngine';
import { colors, radii, spacing } from '../theme';
import { hapticSelection } from '../utils/haptics';
import { Sheet } from './Sheet';
import { Slider } from './Slider';

export interface FontSizeSheetProps {
  visible: boolean;
  fontSize: number;
  onChange: (fontSize: number) => void;
  /** Called when a slider drag ends, so the size is saved immediately. */
  onCommit?: () => void;
  onClose: () => void;
}

const PREVIEW_TEXT = 'Your script appears at this size while you read it.';

/** Bottom sheet with a live preview and a slider for the script font size. */
export function FontSizeSheet({
  visible,
  fontSize,
  onChange,
  onCommit,
  onClose,
}: FontSizeSheetProps) {
  const clamped = clampFontSize(fontSize);
  const previewLineHeight = lineHeightFor(clamped);

  return (
    <Sheet visible={visible} title="Script size" onClose={onClose} testID="font-size-sheet">
      <View style={styles.preview} testID="font-size-preview">
        <Text
          testID="font-size-preview-text"
          style={[styles.previewText, { fontSize: clamped, lineHeight: previewLineHeight }]}
          numberOfLines={2}
        >
          {PREVIEW_TEXT}
        </Text>
      </View>

      <View style={styles.valueRow}>
        <Text style={styles.valueLabel}>Font size</Text>
        <Text style={styles.valueText} testID="font-size-value">
          {clamped} pt
        </Text>
      </View>

      <View style={styles.sliderRow}>
        <Text style={styles.aaSmall} pointerEvents="none">
          Aa
        </Text>
        <Slider
          value={clamped}
          min={FONT_SIZE_MIN}
          max={FONT_SIZE_MAX}
          step={1}
          onChange={onChange}
          onSlidingComplete={() => {
            hapticSelection();
            onCommit?.();
          }}
          accessibilityLabel="Script font size"
          formatValue={(value) => `${value} points`}
          testID="font-size-slider"
          style={styles.slider}
        />
        <Text style={styles.aaLarge} pointerEvents="none">
          Aa
        </Text>
      </View>

      <Text style={styles.caption}>
        Font size changes how large the script looks. Reading speed stays the same in words per minute. Your size is saved automatically and kept for next time. While recording, use A− and A+ next to the record button.
      </Text>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  preview: {
    height: 128,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: 'rgba(255, 255, 255, 0.04)',
    paddingHorizontal: spacing.lg,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  previewText: {
    color: colors.text,
    fontWeight: '600',
    letterSpacing: 0.2,
    textAlign: 'center',
  },
  valueRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: spacing.xl,
    marginBottom: 2,
  },
  valueLabel: {
    color: colors.textSecondary,
    fontSize: 14,
    fontWeight: '600',
  },
  valueText: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  sliderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: spacing.xs,
  },
  aaSmall: {
    color: colors.textSecondary,
    fontSize: 14,
    fontWeight: '700',
    width: 30,
  },
  aaLarge: {
    color: colors.text,
    fontSize: 24,
    fontWeight: '700',
    width: 42,
    textAlign: 'right',
  },
  slider: {
    flex: 1,
    marginHorizontal: spacing.md,
  },
  caption: {
    marginTop: spacing.md,
    color: colors.textMuted,
    fontSize: 12.5,
    lineHeight: 18,
  },
});
