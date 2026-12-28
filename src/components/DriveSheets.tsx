import { Ionicons } from '@expo/vector-icons';
import { useState, type ComponentProps } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  Pressable,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';

import {
  folderName,
  MAIN_FOLDER_MAX_LENGTH,
  MAIN_FOLDER_NAME,
  takeInDrive,
} from '../engine/drive';
import type { Reel, Take } from '../engine/reels';
import type { FolderResult, UseDriveResult } from '../hooks/useDrive';
import { colors, greenTheme, radii, spacing } from '../theme';
import { hapticSelection } from '../utils/haptics';
import { alertConnect, alertFolder, clips, describeDrive } from './driveText';
import { Sheet } from './Sheet';

type IconName = ComponentProps<typeof Ionicons>['name'];

/** Drive is connected and knows where uploads go. */
export function isDriveReady(drive: UseDriveResult): boolean {
  return drive.state.connected && drive.state.rootId !== null;
}

// -------------------------------------------------------------------- settings

/** Google Drive's own page: main folder, Wi-Fi rule, problems, disconnect. */
export function DriveSheet({ drive, onClose }: { drive: UseDriveResult; onClose: () => void }) {
  const { state, status } = drive;
  const [changingFolder, setChangingFolder] = useState(false);
  const { text, problem } = describeDrive(drive);
  const reason = problem && status.phase === 'stopped' ? status.reason : null;

  if (!isDriveReady(drive) || changingFolder) {
    return (
      <SetupSheet drive={drive} onDone={() => setChangingFolder(false)} onClose={onClose} />
    );
  }

  const openInDrive = () => {
    Linking.openURL(`https://drive.google.com/drive/folders/${state.rootId}`).catch(() =>
      Alert.alert('Could not open Google Drive'),
    );
  };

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

      {drive.waitingCount > 0 ? (
        <View style={styles.statusRow}>
          <Text style={[styles.status, problem && styles.problem]}>{text}</Text>
          <TextButton
            label="Cancel upload"
            onPress={drive.cancelUploads}
            testID="drive-cancel-uploads"
          />
        </View>
      ) : null}
      {reason === 'auth' ? (
        <SheetButton
          testID="drive-fix-button"
          label="Connect again"
          onPress={() => void drive.connect().then(alertConnect)}
        />
      ) : reason ? (
        <SheetButton testID="drive-fix-button" label="Try again" onPress={drive.retry} />
      ) : null}

      <View style={styles.group}>
        <Row
          testID="drive-folder-row"
          icon="folder-outline"
          title={state.rootName}
          detail="Main folder · each reel gets its own folder inside"
          action="Change"
          onPress={() => setChangingFolder(true)}
        />
        <Row
          testID="drive-open-row"
          icon="open-outline"
          title="Open in Google Drive"
          onPress={openInDrive}
        />
        <Pressable
          testID="drive-wifi-row"
          onPress={() => drive.setWifiOnly(!state.wifiOnly)}
          accessible={false}
          style={styles.row}
        >
          <Ionicons name="wifi-outline" size={20} color={greenTheme.icon} />
          <View style={styles.rowTexts}>
            <Text style={styles.rowTitle}>Upload only on Wi-Fi</Text>
            <Text style={styles.rowDetail}>Off also uses your mobile data</Text>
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
      </View>

      <SheetButton
        quiet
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

// -------------------------------------------------------------------- setup

/** The steps before the first upload: connect, then a main folder. */
function SetupSheet({
  drive,
  onDone,
  onClose,
}: {
  drive: UseDriveResult;
  onDone: () => void;
  onClose: () => void;
}) {
  const { connected } = drive.state;
  return (
    <Sheet
      visible
      title={connected ? 'Main folder in Drive' : 'Connect Google Drive'}
      onClose={onClose}
      swipeFromBody={false}
      testID="drive-setup-sheet"
      sheetStyle={styles.sheet}
    >
      {connected ? (
        <FolderStep drive={drive} onDone={onDone} onClose={onClose} />
      ) : (
        <>
          <Text style={styles.body}>
            Sign in with your Google account to save clips to your own Drive. Nothing uploads until
            you ask for it, and the app cannot see your other files.
          </Text>
          <SheetButton
            testID="drive-connect-button"
            label="Connect with Google"
            busy={drive.connecting}
            onPress={() => void drive.connect().then(alertConnect)}
          />
        </>
      )}
    </Sheet>
  );
}

function FolderStep({
  drive,
  onDone,
  onClose,
}: {
  drive: UseDriveResult;
  onDone: () => void;
  onClose: () => void;
}) {
  const { rootId, rootName } = drive.state;
  const [name, setName] = useState(MAIN_FOLDER_NAME);
  const [busy, setBusy] = useState<'create' | 'choose' | null>(null);
  const blocked = busy !== null || drive.connecting;
  const clean = name.trim().replace(/\s+/g, ' ');

  const run = (kind: 'create' | 'choose', action: Promise<FolderResult>) => {
    setBusy(kind);
    void action.then((result) => {
      setBusy(null);
      alertFolder(result);
      if (result === 'done') onDone();
    });
  };
  const create = () => {
    if (clean && !blocked) run('create', drive.createMainFolder(clean));
  };

  return (
    <>
      <View style={styles.accountRow}>
        <Text style={[styles.account, styles.accountName]} numberOfLines={1}>
          {drive.state.account}
        </Text>
        <TextButton
          testID="drive-other-account"
          label={drive.connecting ? 'Connecting…' : 'Use another account'}
          onPress={() => {
            if (!blocked) void drive.connect().then(alertConnect);
          }}
        />
      </View>
      <Text style={styles.body}>
        Every reel gets its own folder inside this one, named after the reel.
        {rootId ? ` New uploads go here; what is in “${rootName}” stays there.` : ''}
      </Text>

      <Text style={styles.label}>New folder</Text>
      <TextInput
        testID="drive-folder-input"
        style={styles.input}
        value={name}
        onChangeText={setName}
        placeholder={MAIN_FOLDER_NAME}
        placeholderTextColor={greenTheme.textMuted}
        selectTextOnFocus
        maxLength={MAIN_FOLDER_MAX_LENGTH}
        returnKeyType="done"
        onSubmitEditing={create}
        selectionColor={greenTheme.accentBright}
        accessibilityLabel="Main folder name"
      />
      <Path parts={[clean || MAIN_FOLDER_NAME, 'Day 4', 'Take 1.mp4']} />
      <SheetButton
        testID="drive-folder-create"
        label="Create folder"
        busy={busy === 'create'}
        disabled={!clean || blocked}
        onPress={create}
      />

      {drive.canChooseFolder ? (
        <>
          <Text style={styles.or}>or</Text>
          <SheetButton
            quiet
            testID="drive-folder-choose"
            label="Choose a folder I already have"
            busy={busy === 'choose'}
            disabled={blocked}
            onPress={() => run('choose', drive.chooseMainFolder())}
          />
        </>
      ) : null}
      <View style={styles.disconnect}>
        <TextButton
          testID="drive-disconnect-button"
          label="Disconnect Google Drive"
          onPress={() => {
            if (blocked) return;
            drive.disconnect();
            onClose();
          }}
        />
      </View>
    </>
  );
}

// -------------------------------------------------------------------- upload

export interface UploadSheetProps {
  drive: UseDriveResult;
  /** Null for takes that belong to no reel. */
  reel: Reel | null;
  /** All takes of the reel, or only the ones that were chosen. */
  takes: Take[];
  /** The takes were chosen already: only ask to confirm. */
  chosen: boolean;
  onChoose: () => void;
  /** The takes were added to the upload. */
  onStarted: () => void;
  onClose: () => void;
}

/**
 * Uploads a reel. Walks through connecting and the main folder first when
 * needed, so the button that opens it always works.
 */
export function UploadSheet({
  drive,
  reel,
  takes,
  chosen,
  onChoose,
  onStarted,
  onClose,
}: UploadSheetProps) {
  if (!isDriveReady(drive)) return <SetupSheet drive={drive} onDone={noop} onClose={onClose} />;

  const folder = folderName(reel ? [reel] : [], reel?.id ?? null);
  const best = takes.filter((take) => take.best);
  const start = (list: Take[]) => requestUpload(drive, list, onStarted);

  return (
    <Sheet
      visible
      title={chosen ? `Upload ${clips(takes.length)}` : 'Upload to Drive'}
      onClose={onClose}
      testID="upload-sheet"
      sheetStyle={styles.sheet}
    >
      <Path parts={[drive.state.rootName, folder]} />
      {chosen ? (
        <SheetButton testID="upload-chosen" label="Upload" onPress={() => start(takes)} />
      ) : (
        <View style={styles.group}>
          <UploadRow
            testID="upload-all"
            icon="albums-outline"
            title={reel ? 'Whole reel' : 'All takes'}
            none="No takes yet"
            takes={takes}
            drive={drive}
            onStart={start}
          />
          <UploadRow
            testID="upload-best"
            icon="star-outline"
            title="Best takes only"
            none="No best takes marked"
            takes={best}
            drive={drive}
            onStart={start}
          />
          <Row
            testID="upload-choose"
            icon="checkmark-circle-outline"
            title="Choose clips"
            detail="Tap the ones you want"
            onPress={onChoose}
          />
        </View>
      )}
      <Text style={styles.footnote}>
        {drive.state.wifiOnly ? 'Uploads on Wi-Fi' : 'Uploads on Wi-Fi or mobile data'}, while the
        app is open. Rests while you record.
      </Text>
    </Sheet>
  );
}

function noop() {}

/** So Drive receives clips in the order they were recorded. */
function oldestFirst(takes: Take[]): Take[] {
  return [...takes].sort((a, b) => a.createdAt - b.createdAt);
}

/** One choice, with how many clips it would really send. */
function UploadRow({
  takes,
  drive,
  none,
  onStart,
  ...row
}: {
  icon: IconName;
  title: string;
  testID: string;
  none: string;
  takes: Take[];
  drive: UseDriveResult;
  onStart: (takes: Take[]) => void;
}) {
  const ordered = oldestFirst(takes);
  const placeOf = (take: Take) => takeInDrive(drive.state, take.assetId);
  const fresh = ordered.filter((take) => placeOf(take) === 'no');
  const done = ordered.filter((take) => placeOf(take) === 'done');

  if (takes.length === 0) return <Row {...row} detail={none} />;
  if (fresh.length > 0) {
    const detail =
      done.length > 0
        ? `${clips(fresh.length)} · ${done.length} already in Drive`
        : clips(fresh.length);
    return <Row {...row} detail={detail} onPress={() => onStart(fresh)} />;
  }
  if (done.length < takes.length) return <Row {...row} detail={describeDrive(drive).text} />;
  return <Row {...row} detail="Already in Drive" onPress={() => onStart(done)} />;
}

/**
 * Every upload starts here. Clips that are in Drive already only go up a
 * second time after asking, and ones on their way are left alone.
 */
export function requestUpload(drive: UseDriveResult, takes: Take[], onStarted: () => void): void {
  const placeOf = (take: Take) => takeInDrive(drive.state, take.assetId);
  const wanted = oldestFirst(takes).filter((take) => placeOf(take) !== 'queued');
  const fresh = wanted.filter((take) => placeOf(take) === 'no');
  const again = wanted.length - fresh.length;
  const start = (list: Take[]) => {
    drive.upload(list.map((take) => take.assetId));
    hapticSelection();
    onStarted();
  };
  if (again === 0) {
    start(fresh);
    return;
  }
  Alert.alert(
    again === 1 ? '1 clip is already in Drive' : `${again} clips are already in Drive`,
    'Upload again only if you deleted it in Google Drive. Otherwise you get a second copy.',
    [
      { text: 'Cancel', style: 'cancel' },
      ...(fresh.length > 0 ? [{ text: 'Only new clips', onPress: () => start(fresh) }] : []),
      { text: 'Upload again', onPress: () => start(wanted) },
    ],
  );
}

// -------------------------------------------------------------------- parts

/** Where files go, like “All Reels › Day 4”. */
function Path({ parts }: { parts: string[] }) {
  return (
    <View style={styles.path}>
      <Ionicons name="folder-outline" size={16} color={greenTheme.icon} />
      <Text style={styles.pathText} numberOfLines={2} testID="drive-path">
        {parts.join('  ›  ')}
      </Text>
    </View>
  );
}

/** A choice in a list; without `onPress` it is only information. */
function Row({
  icon,
  title,
  detail,
  action,
  onPress,
  testID,
}: {
  icon: IconName;
  title: string;
  detail?: string;
  action?: string;
  onPress?: () => void;
  testID: string;
}) {
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole="button"
      accessibilityState={{ disabled: !onPress }}
      style={({ pressed }) => [
        styles.row,
        !onPress && styles.disabled,
        pressed && styles.pressed,
      ]}
    >
      <Ionicons name={icon} size={20} color={greenTheme.icon} />
      <View style={styles.rowTexts}>
        <Text style={styles.rowTitle} numberOfLines={1}>
          {title}
        </Text>
        {detail ? <Text style={styles.rowDetail}>{detail}</Text> : null}
      </View>
      {action ? <Text style={styles.action}>{action}</Text> : null}
      {onPress && !action ? (
        <Ionicons name="chevron-forward" size={18} color={greenTheme.icon} />
      ) : null}
    </Pressable>
  );
}

function TextButton({
  label,
  onPress,
  testID,
}: {
  label: string;
  onPress: () => void;
  testID: string;
}) {
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      hitSlop={12}
      accessibilityRole="button"
      style={({ pressed }) => pressed && styles.pressed}
    >
      <Text style={styles.action}>{label}</Text>
    </Pressable>
  );
}

function SheetButton({
  label,
  onPress,
  testID,
  quiet = false,
  busy = false,
  disabled = false,
}: {
  label: string;
  onPress: () => void;
  testID: string;
  quiet?: boolean;
  busy?: boolean;
  disabled?: boolean;
}) {
  const off = disabled || busy;
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      disabled={off}
      accessibilityRole="button"
      accessibilityState={{ disabled: off, busy }}
      style={({ pressed }) => [
        styles.button,
        quiet && styles.buttonQuiet,
        off && styles.disabled,
        pressed && styles.pressed,
      ]}
    >
      {busy ? (
        <ActivityIndicator size="small" color={colors.text} />
      ) : (
        <Text style={styles.buttonLabel}>{label}</Text>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  sheet: {
    backgroundColor: greenTheme.sheet,
    borderColor: greenTheme.sheetBorder,
  },
  accountRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  disconnect: {
    alignItems: 'center',
    marginTop: spacing.lg,
  },
  accountName: {
    flex: 1,
    marginRight: spacing.md,
  },
  account: {
    color: greenTheme.textSecondary,
    fontSize: 14,
  },
  body: {
    marginBottom: spacing.md,
    color: greenTheme.textSecondary,
    fontSize: 14,
    lineHeight: 20,
  },
  label: {
    marginBottom: spacing.sm,
    color: greenTheme.heading,
    fontSize: 13,
    fontWeight: '700',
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
  path: {
    flexDirection: 'row',
    alignItems: 'center',
    marginVertical: spacing.sm,
  },
  pathText: {
    flex: 1,
    marginLeft: spacing.sm,
    color: greenTheme.textSecondary,
    fontSize: 14,
  },
  or: {
    marginTop: spacing.md,
    marginBottom: spacing.xs,
    color: greenTheme.textMuted,
    fontSize: 13,
    textAlign: 'center',
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: spacing.md,
  },
  status: {
    flex: 1,
    marginRight: spacing.md,
    color: colors.text,
    fontSize: 15,
    fontWeight: '600',
  },
  problem: {
    color: colors.pause,
  },
  group: {
    marginTop: spacing.sm,
    marginBottom: spacing.sm,
    borderRadius: radii.md,
    backgroundColor: greenTheme.card,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 60,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  rowTexts: {
    flex: 1,
    marginHorizontal: spacing.md,
  },
  rowTitle: {
    color: colors.text,
    fontSize: 15.5,
    fontWeight: '700',
  },
  rowDetail: {
    marginTop: 2,
    color: greenTheme.textSecondary,
    fontSize: 13,
  },
  action: {
    color: colors.text,
    fontSize: 14,
    fontWeight: '700',
    textDecorationLine: 'underline',
  },
  button: {
    height: 50,
    marginTop: spacing.sm,
    borderRadius: radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: greenTheme.accent,
  },
  buttonQuiet: {
    backgroundColor: greenTheme.control,
  },
  buttonLabel: {
    color: colors.text,
    fontSize: 15.5,
    fontWeight: '700',
  },
  footnote: {
    marginTop: spacing.sm,
    color: greenTheme.textMuted,
    fontSize: 12.5,
    lineHeight: 18,
    textAlign: 'center',
  },
  disabled: {
    opacity: 0.45,
  },
  pressed: {
    opacity: 0.7,
  },
});
