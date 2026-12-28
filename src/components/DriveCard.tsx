import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import type { UseDriveResult } from '../hooks/useDrive';
import { colors, greenTheme, radii, spacing } from '../theme';
import { DriveSheet } from './DriveSheets';
import { alertConnect, alertOldApp, describeDrive } from './driveText';

/** Google Drive on the My Reels page: connect it, or see how uploads are going. */
export function DriveCard({ drive }: { drive: UseDriveResult }) {
  const [open, setOpen] = useState(false);
  const { text, problem } = describeDrive(drive);
  const { connected } = drive.state;

  const handlePress = () => {
    if (!drive.supported) alertOldApp();
    else if (connected) setOpen(true);
    else {
      void drive.connect().then((result) => {
        alertConnect(result);
        // Straight on to the main folder.
        if (result === 'connected') setOpen(true);
      });
    }
  };

  return (
    <>
      <Pressable
        testID="drive-card"
        onPress={handlePress}
        disabled={drive.connecting}
        accessibilityRole="button"
        accessibilityLabel={`Google Drive. ${text}.`}
        style={({ pressed }) => [styles.card, pressed && styles.pressed]}
      >
        <View style={styles.icon}>
          {drive.connecting ? (
            <ActivityIndicator size="small" color={greenTheme.icon} />
          ) : (
            <Ionicons
              name={problem ? 'alert-circle-outline' : 'logo-google'}
              size={18}
              color={problem ? colors.pause : greenTheme.icon}
            />
          )}
        </View>
        <View style={styles.texts}>
          <Text style={styles.title}>{connected ? 'Google Drive' : 'Connect Google Drive'}</Text>
          <Text
            testID="drive-status"
            style={[styles.subtitle, problem && styles.problem]}
            numberOfLines={2}
          >
            {text}
          </Text>
        </View>
        <Ionicons name="chevron-forward" size={18} color={greenTheme.icon} />
      </Pressable>
      {open && connected ? <DriveSheet drive={drive} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

/**
 * The upload in progress, with a way out. Hidden when there is none. Keep it
 * mounted (`show`), so the sheet it opened survives the end of the upload.
 */
export function UploadStrip({ drive, show = true }: { drive: UseDriveResult; show?: boolean }) {
  const [open, setOpen] = useState(false);
  const { text, problem } = describeDrive(drive);
  const active = show && drive.state.connected && drive.waitingCount > 0;

  return (
    <>
      {active ? (
        <View style={styles.strip}>
          <Pressable
            testID="upload-strip"
            onPress={() => setOpen(true)}
            accessibilityRole="button"
            accessibilityLabel={`Google Drive. ${text}.`}
            style={({ pressed }) => [styles.stripMain, pressed && styles.pressed]}
          >
            <Ionicons
              name={problem ? 'alert-circle-outline' : 'cloud-upload-outline'}
              size={18}
              color={problem ? colors.pause : greenTheme.icon}
            />
            <Text style={[styles.stripText, problem && styles.problem]} numberOfLines={1}>
              {text}
            </Text>
          </Pressable>
          <Pressable
            testID="upload-strip-cancel"
            onPress={drive.cancelUploads}
            accessibilityRole="button"
            accessibilityLabel="Cancel upload"
            style={({ pressed }) => [styles.stripCancel, pressed && styles.pressed]}
          >
            <Text style={styles.stripCancelLabel}>Cancel</Text>
          </Pressable>
        </View>
      ) : null}
      {open ? <DriveSheet drive={drive} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: spacing.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    borderRadius: radii.md,
    backgroundColor: greenTheme.card,
  },
  icon: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: spacing.md,
    backgroundColor: greenTheme.iconWell,
  },
  texts: {
    flex: 1,
    marginRight: spacing.sm,
  },
  title: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '700',
  },
  subtitle: {
    marginTop: 2,
    color: greenTheme.textSecondary,
    fontSize: 13,
  },
  problem: {
    color: colors.pause,
  },
  strip: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: spacing.lg,
    borderRadius: radii.md,
    backgroundColor: greenTheme.card,
  },
  stripMain: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    height: 46,
    paddingLeft: spacing.lg,
  },
  stripText: {
    flex: 1,
    marginLeft: spacing.sm,
    color: colors.text,
    fontSize: 14,
    fontVariant: ['tabular-nums'],
  },
  stripCancel: {
    height: 46,
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
  },
  stripCancelLabel: {
    color: greenTheme.textSecondary,
    fontSize: 14,
    fontWeight: '700',
  },
  pressed: {
    opacity: 0.7,
  },
});
