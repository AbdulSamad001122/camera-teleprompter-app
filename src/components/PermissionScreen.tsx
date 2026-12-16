import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors, radii, spacing } from '../theme';

export interface PermissionScreenProps {
  /** True while the OS still allows showing the camera permission prompt. */
  canRequest: boolean;
  onRequest: () => void;
  onOpenSettings: () => void;
}

/** Shown when camera access has not been granted yet (or was denied). */
export function PermissionScreen({ canRequest, onRequest, onOpenSettings }: PermissionScreenProps) {
  const insets = useSafeAreaInsets();

  return (
    <View
      testID="permission-screen"
      style={[
        styles.root,
        { paddingTop: insets.top + spacing.xl, paddingBottom: insets.bottom + spacing.xl },
      ]}
    >
      <View style={styles.content}>
        <View style={styles.iconCircle}>
          <Ionicons name="videocam-outline" size={38} color={colors.text} />
        </View>
        <Text style={styles.title}>Camera access needed</Text>
        <Text style={styles.body}>
          Teleprompter Camera shows a live preview and records video straight from your camera. Allow
          access to start recording.
        </Text>

        <Pressable
          testID="permission-primary-button"
          onPress={canRequest ? onRequest : onOpenSettings}
          accessibilityRole="button"
          style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}
        >
          <Text style={styles.primaryLabel}>
            {canRequest ? 'Allow camera access' : 'Open Settings'}
          </Text>
        </Pressable>

        {canRequest ? (
          <Pressable
            testID="permission-settings-button"
            onPress={onOpenSettings}
            accessibilityRole="button"
            hitSlop={8}
            style={({ pressed }) => [styles.secondaryButton, pressed && styles.pressed]}
          >
            <Text style={styles.secondaryLabel}>Open Settings instead</Text>
          </Pressable>
        ) : null}

        <Text style={styles.footnote}>
          Microphone access is requested next so your recordings include sound.
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.background,
    justifyContent: 'center',
    paddingHorizontal: spacing.xxl,
  },
  content: {
    alignItems: 'center',
  },
  iconCircle: {
    width: 92,
    height: 92,
    borderRadius: 46,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: spacing.xl,
  },
  title: {
    color: colors.text,
    fontSize: 24,
    fontWeight: '800',
    letterSpacing: 0.2,
    textAlign: 'center',
  },
  body: {
    marginTop: 10,
    color: colors.textSecondary,
    fontSize: 15,
    lineHeight: 22,
    textAlign: 'center',
  },
  primaryButton: {
    alignSelf: 'stretch',
    height: 54,
    marginTop: spacing.xxl,
    borderRadius: radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.text,
  },
  primaryLabel: {
    color: colors.background,
    fontSize: 16,
    fontWeight: '800',
    letterSpacing: 0.1,
  },
  secondaryButton: {
    marginTop: spacing.md,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.lg,
  },
  secondaryLabel: {
    color: colors.textSecondary,
    fontSize: 14,
    fontWeight: '600',
  },
  footnote: {
    marginTop: spacing.md,
    color: colors.textMuted,
    fontSize: 12.5,
    lineHeight: 18,
    textAlign: 'center',
  },
  pressed: {
    opacity: 0.8,
    transform: [{ scale: 0.98 }],
  },
});
