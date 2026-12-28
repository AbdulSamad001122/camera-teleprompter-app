import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, Text } from 'react-native';

import { colors, greenTheme, radii } from '../theme';

/** The hint shown in its place during a take is as tall. */
export const FOLDER_BUTTON_HEIGHT = 36;
const HIT_SLOP = { top: 6, bottom: 6, left: 4, right: 4 };

/** The folder new takes go into; opens it, or My Folders to choose one. */
export function FolderButton({ name, onPress }: { name: string | null; onPress: () => void }) {
  return (
    <Pressable
      testID="reel-chip"
      onPress={onPress}
      hitSlop={HIT_SLOP}
      accessibilityRole="button"
      accessibilityLabel={
        name
          ? `Recording in ${name}. Open this folder.`
          : 'No folder chosen for new takes. Open My Folders to choose one.'
      }
      style={({ pressed }) => [
        styles.chip,
        !name && styles.attention,
        pressed && styles.pressed,
      ]}
    >
      <Ionicons
        name={name ? 'folder' : 'folder-open-outline'}
        size={16}
        color={name ? greenTheme.folderIcon : colors.pause}
      />
      <Text style={[styles.label, !name && styles.attentionLabel]} numberOfLines={1}>
        {name ?? 'Choose folder'}
      </Text>
    </Pressable>
  );
}

/** Marks the take that was just saved as a best take. As big as Settings. */
export function BestTakeButton({ best, onPress }: { best: boolean; onPress: () => void }) {
  return (
    <Pressable
      testID="best-take-button"
      onPress={onPress}
      hitSlop={HIT_SLOP}
      accessibilityRole="button"
      accessibilityState={{ selected: best }}
      accessibilityLabel={
        best ? 'The last take is a best take. Remove the mark.' : 'Mark the last take as best'
      }
      style={({ pressed }) => [
        styles.best,
        best && styles.attention,
        pressed && styles.pressed,
      ]}
    >
      <Ionicons
        name={best ? 'star' : 'star-outline'}
        size={17}
        color={best ? colors.pause : colors.text}
      />
      <Text style={[styles.bestLabel, best && styles.attentionLabel]} maxFontSizeMultiplier={1.1}>
        Best
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    maxWidth: '100%',
    height: FOLDER_BUTTON_HEIGHT,
    paddingHorizontal: 14,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: 'transparent',
    // Darker than the other controls: the label has to read over any camera image.
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
  },
  best: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
  },
  bestLabel: {
    color: colors.text,
    fontSize: 10,
    lineHeight: 12,
    fontWeight: '800',
  },
  attention: {
    borderColor: 'rgba(255, 178, 36, 0.55)',
  },
  label: {
    flexShrink: 1,
    color: colors.text,
    fontSize: 13,
    fontWeight: '700',
  },
  attentionLabel: {
    color: colors.pause,
  },
  pressed: {
    opacity: 0.7,
  },
});
