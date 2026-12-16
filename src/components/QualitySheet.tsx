import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { QualityId, QualityPreset } from '../engine/quality';
import { colors, radii, spacing } from '../theme';
import { Sheet } from './Sheet';

export interface QualitySheetProps {
  visible: boolean;
  /** Presets supported by the currently active camera. */
  presets: readonly QualityPreset[];
  selectedId: QualityId;
  /** Friendly name of the active camera, e.g. "Front Camera". */
  cameraName?: string;
  onSelect: (id: QualityId) => void;
  onClose: () => void;
}

/** Bottom sheet listing the recording presets the active camera supports. */
export function QualitySheet({
  visible,
  presets,
  selectedId,
  cameraName,
  onSelect,
  onClose,
}: QualitySheetProps) {
  return (
    <Sheet visible={visible} title="Recording quality" onClose={onClose} testID="quality-sheet">
      <Text style={styles.intro}>
        {cameraName ? `Available on ${cameraName}:` : 'Available on this camera:'}
      </Text>

      <View style={styles.list}>
        {presets.map((preset, index) => {
          const selected = preset.id === selectedId;
          return (
            <Pressable
              key={preset.id}
              testID={`quality-option-${preset.id}`}
              onPress={() => onSelect(preset.id)}
              accessibilityRole="radio"
              accessibilityLabel={`${preset.title}. ${preset.description}`}
              accessibilityState={{ selected }}
              style={({ pressed }) => [
                styles.option,
                index > 0 && styles.optionSpaced,
                selected && styles.optionSelected,
                pressed && styles.optionPressed,
              ]}
            >
              <View style={styles.optionText}>
                <Text style={styles.optionTitle}>{preset.title}</Text>
                <Text style={styles.optionDescription}>{preset.description}</Text>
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

      <Text style={styles.note}>
        Only modes reported by the active camera are shown. If a mode isn’t listed, switch cameras or use
        1080p at 30 fps, which is always supported. Higher modes need more storage and battery.
      </Text>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  intro: {
    color: colors.textSecondary,
    fontSize: 13.5,
    fontWeight: '600',
    marginBottom: spacing.md,
  },
  list: {
    marginBottom: spacing.lg,
  },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14,
    paddingLeft: spacing.lg,
    paddingRight: spacing.md,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: 'rgba(255, 255, 255, 0.04)',
  },
  optionSpaced: {
    marginTop: spacing.sm,
  },
  optionSelected: {
    borderColor: 'rgba(255, 74, 94, 0.65)',
    backgroundColor: colors.accentSoft,
  },
  optionPressed: {
    opacity: 0.8,
  },
  optionText: {
    flex: 1,
    marginRight: spacing.md,
  },
  optionTitle: {
    color: colors.text,
    fontSize: 16,
    fontWeight: '800',
    letterSpacing: 0.1,
  },
  optionDescription: {
    marginTop: 3,
    color: colors.textSecondary,
    fontSize: 13,
    fontWeight: '500',
    lineHeight: 18,
  },
  note: {
    color: colors.textMuted,
    fontSize: 12.5,
    lineHeight: 18,
  },
});
