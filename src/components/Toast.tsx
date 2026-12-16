import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, Text, View } from 'react-native';

import { colors, radii } from '../theme';
import type { IconName } from './IconButton';

export type ToastTone = 'success' | 'error' | 'info';

export interface ToastData {
  id: number;
  message: string;
  tone: ToastTone;
}

export interface ToastProps {
  toast: ToastData | null;
  /** Distance from the top of the screen, below the top bar. */
  topOffset: number;
}

const TONES: Record<ToastTone, { icon: IconName; color: string; backgroundColor: string; borderColor: string }> = {
  success: {
    icon: 'checkmark-circle',
    color: colors.success,
    backgroundColor: 'rgba(10, 28, 20, 0.94)',
    borderColor: 'rgba(61, 220, 151, 0.45)',
  },
  error: {
    icon: 'alert-circle',
    color: colors.accent,
    backgroundColor: 'rgba(34, 10, 14, 0.95)',
    borderColor: 'rgba(255, 74, 94, 0.5)',
  },
  info: {
    icon: 'information-circle',
    color: colors.textSecondary,
    backgroundColor: colors.surfaceElevated,
    borderColor: colors.border,
  },
};

/** Non-blocking status message shown briefly below the top bar. */
export function Toast({ toast, topOffset }: ToastProps) {
  if (!toast) return null;
  const tone = TONES[toast.tone];

  return (
    <View pointerEvents="none" style={[styles.container, { top: topOffset }]}>
      <View
        testID="toast"
        accessibilityRole="alert"
        accessibilityLiveRegion="polite"
        style={[styles.toast, { backgroundColor: tone.backgroundColor, borderColor: tone.borderColor }]}
      >
        <Ionicons name={tone.icon} size={16} color={tone.color} />
        <Text style={styles.text} numberOfLines={2}>
          {toast.message}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
    paddingHorizontal: 24,
  },
  toast: {
    flexDirection: 'row',
    alignItems: 'center',
    maxWidth: '100%',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: radii.pill,
    borderWidth: 1,
  },
  text: {
    flexShrink: 1,
    marginLeft: 8,
    color: colors.text,
    fontSize: 13,
    fontWeight: '600',
    lineHeight: 18,
  },
});
