import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { QualityId, QualityPreset } from '../engine/quality';
import { colors, greenTheme, radii, spacing } from '../theme';
export interface QualityOptionsProps {
  /** Presets supported by the currently active camera. */
  presets: readonly QualityPreset[];
  selectedId: QualityId;
  /** Friendly name of the active camera, e.g. "Front Camera". */
  cameraName?: string;
  onSelect: (id: QualityId) => void;
}

/**
 * The recording presets the active camera supports, as a pick-one list. Shown
 * in the Settings page; the choice is saved straight away.
 */
export function QualityOptions({ presets, selectedId, cameraName, onSelect }: QualityOptionsProps) {
  return (
    <View testID="quality-options">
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
                color={selected ? greenTheme.accentBright : greenTheme.textMuted}
              />
            </Pressable>
          );
        })}
      </View>

      <Text style={styles.note}>
        Only modes reported by the active camera are shown. If a mode isn’t listed, switch cameras or use
        1080p at 30 fps, which is always supported. Higher modes need more storage and battery.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  intro: {
    color: greenTheme.textSecondary,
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
    borderColor: greenTheme.cardBorder,
    backgroundColor: greenTheme.card,
  },
  optionSpaced: {
    marginTop: spacing.sm,
  },
  optionSelected: {
    borderColor: greenTheme.accentBorder,
    backgroundColor: greenTheme.accentSoft,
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
    color: greenTheme.textSecondary,
    fontSize: 13,
    fontWeight: '500',
    lineHeight: 18,
  },
  note: {
    color: greenTheme.textMuted,
    fontSize: 12.5,
    lineHeight: 18,
  },
});
