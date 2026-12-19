import { Ionicons } from '@expo/vector-icons';
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { countWords, estimateReadSeconds } from '../engine/scrollEngine';
import { colors, radii, spacing } from '../theme';
import { formatDuration, formatWordCount } from '../utils/format';
import { Sheet } from './Sheet';

const MAX_SCRIPT_LENGTH = 20_000;

export interface ScriptEditorModalProps {
  visible: boolean;
  script: string;
  /** Current scroll speed, used for the read-time estimate. */
  wpm: number;
  onClose: () => void;
  onSave: (script: string) => void;
}

/**
 * Script editor sheet. Unmounted while hidden so the draft always starts from
 * the saved script.
 */
export function ScriptEditorModal(props: ScriptEditorModalProps) {
  if (!props.visible) return null;
  return <ScriptEditorSheet {...props} />;
}

function ScriptEditorSheet({ script, wpm, onClose, onSave }: ScriptEditorModalProps) {
  const [draft, setDraft] = useState(script);

  const words = useMemo(() => countWords(draft), [draft]);
  const readTime = useMemo(() => formatDuration(estimateReadSeconds(words, wpm)), [words, wpm]);
  const canSave = draft !== script;
  const isEmpty = draft.trim().length === 0;

  const handleClear = () => {
    setDraft('');
  };

  const handleSave = () => {
    onSave(draft);
  };

  return (
    <Sheet
      visible
      title="Script"
      onClose={onClose}
      heightRatio={0.84}
      swipeFromBody={false}
      testID="script-sheet"
    >
      <View style={styles.metaRow}>
        <Text style={styles.metaText} testID="script-word-count">
          {formatWordCount(words)}
        </Text>
        <View style={styles.metaDot} />
        <Text style={styles.metaText}>
          about {readTime} at {wpm} WPM
        </Text>
      </View>

      <View style={styles.inputFrame}>
        <TextInput
          testID="script-input"
          style={styles.input}
          value={draft}
          onChangeText={setDraft}
          placeholder="Paste or type your script here…"
          placeholderTextColor={colors.textMuted}
          multiline
          autoFocus
          textAlignVertical="top"
          maxLength={MAX_SCRIPT_LENGTH}
          selectionColor={colors.accent}
          accessibilityLabel="Teleprompter script"
          scrollEnabled
        />
      </View>

      <View style={styles.footer}>
        <Pressable
          testID="script-clear-button"
          onPress={handleClear}
          disabled={isEmpty}
          accessibilityRole="button"
          accessibilityLabel="Clear script"
          accessibilityState={{ disabled: isEmpty }}
          style={({ pressed }) => [
            styles.secondaryButton,
            isEmpty && styles.buttonDisabled,
            pressed && !isEmpty && styles.pressed,
          ]}
        >
          <Ionicons name="trash-outline" size={16} color={colors.textSecondary} />
          <Text style={styles.secondaryLabel}>Clear</Text>
        </Pressable>

        <Pressable
          testID="script-save-button"
          onPress={handleSave}
          disabled={!canSave}
          accessibilityRole="button"
          accessibilityLabel="Save script"
          accessibilityState={{ disabled: !canSave }}
          style={({ pressed }) => [
            styles.primaryButton,
            !canSave && styles.buttonDisabled,
            pressed && canSave && styles.pressed,
          ]}
        >
          <Text style={styles.primaryLabel}>Save script</Text>
        </Pressable>
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    marginBottom: spacing.sm,
  },
  metaText: {
    color: colors.textSecondary,
    fontSize: 13,
    fontWeight: '600',
  },
  metaDot: {
    width: 3,
    height: 3,
    borderRadius: 1.5,
    marginHorizontal: 8,
    backgroundColor: colors.textMuted,
  },
  inputFrame: {
    flex: 1,
    minHeight: 140,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: 'rgba(255, 255, 255, 0.04)',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  input: {
    flex: 1,
    color: colors.text,
    fontSize: 17,
    lineHeight: 25,
    fontWeight: '500',
    padding: 0,
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: spacing.md,
  },
  secondaryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    height: 50,
    paddingHorizontal: spacing.xl,
    marginRight: spacing.md,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
  },
  secondaryLabel: {
    marginLeft: 6,
    color: colors.textSecondary,
    fontSize: 15,
    fontWeight: '700',
  },
  primaryButton: {
    flex: 1,
    height: 50,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.pill,
    backgroundColor: colors.text,
  },
  primaryLabel: {
    color: colors.background,
    fontSize: 15.5,
    fontWeight: '800',
    letterSpacing: 0.1,
  },
  buttonDisabled: {
    opacity: 0.4,
  },
  pressed: {
    opacity: 0.8,
    transform: [{ scale: 0.98 }],
  },
});
