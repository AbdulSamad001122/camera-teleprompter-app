import { Ionicons } from '@expo/vector-icons';
import type { ComponentProps } from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';

import { colors, greenTheme, spacing } from '../theme';
import { Sheet } from './Sheet';

export interface ReelMenuSheetProps {
  name: string;
  /** New takes already go into this reel. */
  current: boolean;
  canUpload: boolean;
  onRecord: () => void;
  onUpload: () => void;
  onRename: () => void;
  onDelete: () => void;
  onClose: () => void;
}

/** Everything that can be done with one reel. Mount it only while it is open. */
export function ReelMenuSheet({
  name,
  current,
  canUpload,
  onRecord,
  onUpload,
  onRename,
  onDelete,
  onClose,
}: ReelMenuSheetProps) {
  return (
    <Sheet visible title={name} onClose={onClose} testID="reel-menu" sheetStyle={styles.sheet}>
      <Item
        icon="videocam-outline"
        label={current ? 'Continue recording' : 'Record here'}
        onPress={onRecord}
        testID="reel-menu-record"
      />
      {canUpload ? (
        <Item
          icon="cloud-upload-outline"
          label="Upload to Google Drive"
          onPress={onUpload}
          testID="reel-menu-upload"
        />
      ) : null}
      <Item icon="pencil" label="Rename" onPress={onRename} testID="reel-rename-button" />
      <Item
        icon="trash-outline"
        label="Delete folder"
        danger
        onPress={onDelete}
        testID="reel-delete-button"
      />
    </Sheet>
  );
}

function Item({
  icon,
  label,
  onPress,
  testID,
  danger = false,
}: {
  icon: ComponentProps<typeof Ionicons>['name'];
  label: string;
  onPress: () => void;
  testID: string;
  danger?: boolean;
}) {
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => [styles.item, pressed && styles.pressed]}
    >
      <Ionicons name={icon} size={20} color={danger ? colors.accent : greenTheme.icon} />
      <Text style={[styles.label, danger && styles.danger]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  sheet: {
    backgroundColor: greenTheme.sheet,
    borderColor: greenTheme.sheetBorder,
  },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 54,
    paddingHorizontal: spacing.xs,
  },
  label: {
    flex: 1,
    marginLeft: spacing.lg,
    color: colors.text,
    fontSize: 16,
    fontWeight: '600',
  },
  danger: {
    color: colors.accent,
  },
  pressed: {
    opacity: 0.6,
  },
});
