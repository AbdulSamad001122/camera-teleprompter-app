import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, Switch, Text, View } from 'react-native';

import { DRIVE_ROOT_NAME } from '../engine/drive';
import type { ConnectResult, UseDriveResult } from '../hooks/useDrive';
import type { DriveStatus } from '../services/driveUploader';
import { colors, greenTheme, radii, spacing } from '../theme';
import { Sheet } from './Sheet';

const PROBLEMS: Record<Extract<DriveStatus, { phase: 'stopped' }>['reason'], string> = {
  auth: 'Connect again to keep uploading',
  full: 'Your Google Drive is full',
  setup: 'Google setup is not finished',
  failed: 'Some takes could not be uploaded',
};

const CONNECT_MESSAGES: Record<Exclude<ConnectResult, 'connected' | 'cancelled'>, string> = {
  offline: 'Check your internet connection and try again.',
  setup:
    'The Google Cloud setup for this app is not finished yet. New setups can take a few minutes to start working.',
  failed:
    'Google sign-in did not work. If you just did the Google Cloud setup, wait a few minutes and try again.',
};

function takes(count: number): string {
  return `${count} best ${count === 1 ? 'take' : 'takes'}`;
}

/** One short line about what Drive is doing right now. */
export function describeDrive(drive: UseDriveResult): { text: string; problem: boolean } {
  const { status, waitingCount, state } = drive;
  if (!drive.supported) return { text: 'Needs the newest version of the app', problem: false };
  if (drive.connecting) return { text: 'Connecting…', problem: false };
  if (!state.connected) return { text: 'Upload your best takes automatically', problem: false };
  if (status.phase === 'stopped') return { text: PROBLEMS[status.reason], problem: true };
  if (status.phase === 'uploading') {
    const percent = Math.floor(status.progress * 100);
    const more = waitingCount > 1 ? ` · ${waitingCount - 1} more` : '';
    return { text: `Uploading ${percent}%${more}`, problem: false };
  }
  if (waitingCount === 0) return { text: 'All best takes are in Drive', problem: false };
  if (status.phase === 'waiting' && status.reason === 'wifi') {
    return { text: `${takes(waitingCount)} waiting for Wi-Fi`, problem: false };
  }
  if (status.phase === 'waiting' && status.reason === 'offline') {
    return { text: `${takes(waitingCount)} waiting for internet`, problem: false };
  }
  return { text: `${takes(waitingCount)} waiting to upload`, problem: false };
}

/** Google Drive on the My Reels page: connect it, or see how uploads are going. */
export function DriveCard({ drive }: { drive: UseDriveResult }) {
  const [open, setOpen] = useState(false);
  const { text, problem } = describeDrive(drive);
  const { connected } = drive.state;

  const connect = () => {
    void drive.connect().then((result) => {
      if (result === 'connected' || result === 'cancelled') return;
      Alert.alert('Could not connect Google Drive', CONNECT_MESSAGES[result]);
    });
  };

  const handlePress = () => {
    if (!drive.supported) {
      Alert.alert(
        'Install the newest version',
        'This version of the app was built before Google Drive was added.',
      );
    } else if (connected) setOpen(true);
    else connect();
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

      {open && connected ? (
        <DriveSheet
          drive={drive}
          onReconnect={() => {
            setOpen(false);
            connect();
          }}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </>
  );
}

function DriveSheet({
  drive,
  onReconnect,
  onClose,
}: {
  drive: UseDriveResult;
  onReconnect: () => void;
  onClose: () => void;
}) {
  const { text, problem } = describeDrive(drive);
  const { status, state } = drive;
  const needsLogin = status.phase === 'stopped' && status.reason === 'auth';

  return (
    <Sheet
      visible
      title="Google Drive"
      onClose={onClose}
      testID="drive-sheet"
      sheetStyle={styles.sheet}
    >
      <Text style={styles.account} numberOfLines={1}>
        {state.account}
      </Text>
      <Text style={[styles.status, problem && styles.problem]}>{text}</Text>
      <Text style={styles.note}>
        Best takes go into “{DRIVE_ROOT_NAME}”, in a folder named after the reel. Uploads run while
        the app is open and rest while you record.
      </Text>

      <Pressable
        testID="drive-wifi-row"
        onPress={() => drive.setWifiOnly(!state.wifiOnly)}
        accessible={false}
        style={styles.switchRow}
      >
        <View style={styles.texts}>
          <Text style={styles.title}>Upload only on Wi-Fi</Text>
          <Text style={styles.subtitle}>Off also uses your mobile data</Text>
        </View>
        <Switch
          testID="drive-wifi-switch"
          value={state.wifiOnly}
          onValueChange={drive.setWifiOnly}
          accessibilityLabel="Upload only on Wi-Fi"
          trackColor={{ false: greenTheme.track, true: greenTheme.accent }}
          thumbColor={colors.text}
        />
      </Pressable>

      {problem ? (
        <SheetButton
          testID="drive-fix-button"
          label={needsLogin ? 'Connect again' : 'Try again'}
          onPress={needsLogin ? onReconnect : drive.retry}
          primary
        />
      ) : null}
      <SheetButton
        testID="drive-disconnect-button"
        label="Disconnect"
        onPress={() => {
          drive.disconnect();
          onClose();
        }}
      />
      <Text style={styles.footnote}>Disconnecting keeps everything that is already in Drive.</Text>
    </Sheet>
  );
}

function SheetButton({
  label,
  onPress,
  testID,
  primary = false,
}: {
  label: string;
  onPress: () => void;
  testID: string;
  primary?: boolean;
}) {
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => [
        styles.button,
        primary && styles.buttonPrimary,
        pressed && styles.pressed,
      ]}
    >
      <Text style={styles.buttonLabel}>{label}</Text>
    </Pressable>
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
  sheet: {
    backgroundColor: greenTheme.sheet,
    borderColor: greenTheme.sheetBorder,
  },
  account: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '700',
  },
  status: {
    marginTop: spacing.xs,
    color: greenTheme.textSecondary,
    fontSize: 14,
  },
  note: {
    marginTop: spacing.md,
    color: greenTheme.textMuted,
    fontSize: 13,
    lineHeight: 19,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: spacing.lg,
    marginBottom: spacing.sm,
  },
  button: {
    height: 48,
    marginTop: spacing.sm,
    borderRadius: radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: greenTheme.control,
  },
  buttonPrimary: {
    backgroundColor: greenTheme.accent,
  },
  buttonLabel: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '700',
  },
  footnote: {
    marginTop: spacing.sm,
    color: greenTheme.textMuted,
    fontSize: 12.5,
    textAlign: 'center',
  },
  pressed: {
    opacity: 0.7,
  },
});
