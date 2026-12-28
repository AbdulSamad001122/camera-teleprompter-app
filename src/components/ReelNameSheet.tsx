import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput } from 'react-native';

import { cleanReelName, REEL_NAME_MAX_LENGTH } from '../engine/reels';
import { colors, greenTheme, radii, spacing } from '../theme';
import { Sheet } from './Sheet';

export interface ReelNameSheetProps {
  title: string;
  saveLabel: string;
  initialName: string;
  /** True when another reel already uses the name. */
  isTaken: (name: string) => boolean;
  onSave: (name: string) => void;
  onClose: () => void;
}

/** Asks for a reel's name. Mount it only while it is open. */
export function ReelNameSheet({
  title,
  saveLabel,
  initialName,
  isTaken,
  onSave,
  onClose,
}: ReelNameSheetProps) {
  const [name, setName] = useState(initialName);
  const clean = cleanReelName(name);
  const taken = clean.length > 0 && isTaken(clean);
  const canSave = clean.length > 0 && !taken;

  const handleSave = () => {
    if (canSave) onSave(clean);
  };

  return (
    <Sheet
      visible
      title={title}
      onClose={onClose}
      swipeFromBody={false}
      testID="reel-name-sheet"
      sheetStyle={styles.sheet}
    >
      <TextInput
        testID="reel-name-input"
        style={styles.input}
        value={name}
        onChangeText={setName}
        placeholder="Day 4, Product video…"
        placeholderTextColor={greenTheme.textMuted}
        autoFocus
        selectTextOnFocus
        maxLength={REEL_NAME_MAX_LENGTH}
        returnKeyType="done"
        onSubmitEditing={handleSave}
        selectionColor={greenTheme.accentBright}
        accessibilityLabel="Folder name"
      />
      <Text style={styles.hint} testID="reel-name-hint">
        {taken ? 'You already have a folder with this name.' : ' '}
      </Text>
      <Pressable
        testID="reel-name-save"
        onPress={handleSave}
        disabled={!canSave}
        accessibilityRole="button"
        accessibilityState={{ disabled: !canSave }}
        style={({ pressed }) => [
          styles.button,
          !canSave && styles.disabled,
          pressed && canSave && styles.pressed,
        ]}
      >
        <Text style={styles.buttonLabel}>{saveLabel}</Text>
      </Pressable>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  sheet: {
    backgroundColor: greenTheme.sheet,
    borderColor: greenTheme.sheetBorder,
  },
  input: {
    height: 52,
    borderRadius: radii.md,
    paddingHorizontal: spacing.lg,
    backgroundColor: greenTheme.control,
    color: colors.text,
    fontSize: 17,
    fontWeight: '600',
  },
  hint: {
    marginTop: spacing.sm,
    marginBottom: spacing.sm,
    color: colors.pause,
    fontSize: 13,
  },
  button: {
    height: 50,
    borderRadius: radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: greenTheme.accent,
  },
  buttonLabel: {
    color: colors.text,
    fontSize: 15.5,
    fontWeight: '800',
  },
  disabled: {
    opacity: 0.4,
  },
  pressed: {
    opacity: 0.8,
  },
});
