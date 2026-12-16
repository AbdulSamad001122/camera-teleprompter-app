import { Ionicons } from '@expo/vector-icons';
import type { ComponentProps } from 'react';
import { Pressable, StyleSheet, Text, type StyleProp, type ViewStyle } from 'react-native';

import { colors, radii } from '../theme';

export type IconName = ComponentProps<typeof Ionicons>['name'];

const pressedStyle = { opacity: 0.75, transform: [{ scale: 0.94 }] };

export interface IconButtonProps {
  name: IconName;
  onPress: () => void;
  accessibilityLabel: string;
  disabled?: boolean;
  size?: number;
  iconSize?: number;
  testID?: string;
  style?: StyleProp<ViewStyle>;
}

/** Round dark-glass icon button used in the top bar and sheets. */
export function IconButton({
  name,
  onPress,
  accessibilityLabel,
  disabled = false,
  size = 38,
  iconSize = 19,
  testID,
  style,
}: IconButtonProps) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      pointerEvents={disabled ? 'none' : 'auto'}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled }}
      hitSlop={6}
      testID={testID}
      style={({ pressed }) => [
        styles.iconButton,
        { width: size, height: size, borderRadius: size / 2 },
        disabled && styles.disabled,
        pressed && !disabled && pressedStyle,
        style,
      ]}
    >
      <Ionicons name={name} size={iconSize} color={colors.text} />
    </Pressable>
  );
}

export interface PillButtonProps {
  label: string;
  onPress: () => void;
  accessibilityLabel: string;
  iconName?: IconName;
  disabled?: boolean;
  testID?: string;
  style?: StyleProp<ViewStyle>;
}

/** Compact pill-shaped glass button (e.g. the quality selector). */
export function PillButton({
  label,
  onPress,
  accessibilityLabel,
  iconName,
  disabled = false,
  testID,
  style,
}: PillButtonProps) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      pointerEvents={disabled ? 'none' : 'auto'}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled }}
      hitSlop={6}
      testID={testID}
      style={({ pressed }) => [
        styles.pillButton,
        disabled && styles.disabled,
        pressed && !disabled && pressedStyle,
        style,
      ]}
    >
      {iconName ? <Ionicons name={iconName} size={14} color={colors.text} style={styles.pillIcon} /> : null}
      <Text style={styles.pillLabel}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  iconButton: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.pill,
  },
  pillButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    height: 38,
    paddingHorizontal: 12,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.pill,
  },
  pillIcon: {
    marginRight: 5,
  },
  pillLabel: {
    color: colors.text,
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: 0.2,
    fontVariant: ['tabular-nums'],
  },
  disabled: {
    opacity: 0.4,
  },
});
