import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, Text, View } from 'react-native';

import { clampFontSize, FONT_SIZE_MAX, FONT_SIZE_MIN, lineHeightFor } from '../engine/scrollEngine';
import { colors, radii, spacing } from '../theme';
import { Sheet } from './Sheet';
import { StepButton } from './StepButton';

export interface FontSizeSheetProps {
  visible: boolean;
  fontSize: number;
  /** Change the size by a number of points (−/+ buttons). */
  onStep: (delta: number) => void;
  /** Called when a −/+ tap or hold ends, so the size is saved immediately. */
  onCommit?: () => void;
  onClose: () => void;
}

const PREVIEW_TEXT = 'Your script appears at this size while you read it.';

/** Points added or removed by one tap on − / + in the sheet. */
const SHEET_FONT_STEP = 1;

/** Bottom sheet with a live preview and −/+ buttons for the script font size. */
export function FontSizeSheet({
  visible,
  fontSize,
  onStep,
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

      <View style={styles.stepRow}>
        <StepButton
          onStep={() => onStep(-SHEET_FONT_STEP)}
          onCommit={onCommit}
          disabled={clamped <= FONT_SIZE_MIN}
          accessibilityLabel={`Smaller text, currently ${clamped} points`}
          testID="font-size-decrease"
          style={styles.stepButton}
          containerStyle={styles.stepCell}
          pressedStyle={styles.stepButtonPressed}
          disabledStyle={styles.stepButtonDisabled}
        >
          <Ionicons name="remove" size={18} color={colors.text} />
          <Text style={styles.aaSmall}>A</Text>
        </StepButton>
        <StepButton
          onStep={() => onStep(SHEET_FONT_STEP)}
          onCommit={onCommit}
          disabled={clamped >= FONT_SIZE_MAX}
          accessibilityLabel={`Larger text, currently ${clamped} points`}
          testID="font-size-increase"
          style={styles.stepButton}
          containerStyle={[styles.stepCell, styles.stepButtonGap]}
          pressedStyle={styles.stepButtonPressed}
          disabledStyle={styles.stepButtonDisabled}
        >
          <Ionicons name="add" size={18} color={colors.text} />
          <Text style={styles.aaLarge}>A</Text>
        </StepButton>
      </View>

      <Text style={styles.caption}>
        Font size changes how large the script looks. Reading speed stays the same in words per minute. Tap − or + for one point, or hold to change it quickly. Your size is saved automatically and kept for next time. While recording, use A− and A+ next to the record button.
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
  stepRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: spacing.md,
  },
  stepCell: {
    flex: 1,
  },
  stepButton: {
    height: 52,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.md,
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    borderWidth: 1,
    borderColor: colors.border,
  },
  stepButtonGap: {
    marginLeft: spacing.md,
  },
  stepButtonPressed: {
    opacity: 0.75,
    transform: [{ scale: 0.97 }],
  },
  stepButtonDisabled: {
    opacity: 0.4,
  },
  aaSmall: {
    marginLeft: 6,
    color: colors.textSecondary,
    fontSize: 14,
    fontWeight: '700',
  },
  aaLarge: {
    marginLeft: 6,
    color: colors.text,
    fontSize: 22,
    fontWeight: '700',
  },
  caption: {
    marginTop: spacing.md,
    color: colors.textMuted,
    fontSize: 12.5,
    lineHeight: 18,
  },
});
