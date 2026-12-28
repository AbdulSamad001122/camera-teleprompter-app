import { Ionicons } from '@expo/vector-icons';
import { useCallback, useMemo, useState, type ComponentProps, type ReactNode } from 'react';
import {
  Alert,
  FlatList,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { DriveCard } from '../components/DriveCard';
import { ClipPlayer, clipPlayerSupported } from '../components/ClipPlayer';
import { IconButton } from '../components/IconButton';
import { RecordingThumbnail } from '../components/RecordingThumbnail';
import { ReelNameSheet } from '../components/ReelNameSheet';
import type { DriveUpload } from '../engine/drive';
import { isReelNameTaken, suggestReelName, type Reel, type Take } from '../engine/reels';
import type { UseDriveResult } from '../hooks/useDrive';
import type { UseReelsResult } from '../hooks/useReels';
import { useTakeFiles, type TakeFiles } from '../hooks/useTakeFiles';
import { openRecordingInGallery } from '../services/gallery';
import { colors, greenTheme, radii, spacing } from '../theme';
import { formatDuration } from '../utils/format';
import { hapticSelection } from '../utils/haptics';

const COLUMNS = 3;
const TILE_GAP = 8;
const NO_REEL_TITLE = 'Not in a reel';

export interface ReelsPageProps {
  visible: boolean;
  reels: UseReelsResult;
  drive: UseDriveResult;
  /** False while the app is in the background. */
  appIsActive: boolean;
  onClose: () => void;
  /** A reel was chosen (or created) to record in. */
  onRecordIn: (reelName: string) => void;
}

/**
 * My Reels: the list of reels, one reel's takes (best takes first), and the
 * player. Unmounted while hidden, so it always opens on the list.
 */
export function ReelsPage(props: ReelsPageProps) {
  if (!props.visible) return null;
  return <OpenReelsPage {...props} />;
}

function OpenReelsPage({ reels, drive, appIsActive, onClose, onRecordIn }: ReelsPageProps) {
  const insets = useSafeAreaInsets();
  const { state } = reels;
  // The open reel: undefined = the list, null = takes without a reel.
  const [openReelId, setOpenReelId] = useState<string | null | undefined>(undefined);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [naming, setNaming] = useState<'new' | 'rename' | null>(null);

  const assetIds = useMemo(() => state.takes.map((take) => take.assetId), [state.takes]);
  const files = useTakeFiles(assetIds, appIsActive);
  // Newest first, without videos that were deleted from the gallery.
  const takes = useMemo(
    () => state.takes.filter((take) => !files.get(take.assetId)?.missing).reverse(),
    [state.takes, files],
  );

  const openReel = state.reels.find((reel) => reel.id === openReelId) ?? null;
  const playing = takes.find((take) => take.assetId === playingId) ?? null;

  const handleBack = () => {
    if (playing) setPlayingId(null);
    else if (openReelId !== undefined) setOpenReelId(undefined);
    else onClose();
  };

  const handleRecordIn = (reel: Reel) => {
    reels.selectReel(reel.id);
    hapticSelection();
    onRecordIn(reel.name);
  };

  const handleToggleBest = useCallback(
    (take: Take) => {
      reels.setTakeBest(take.assetId, !take.best);
      hapticSelection();
    },
    [reels],
  );

  const handleDelete = (reel: Reel) => {
    Alert.alert(
      `Delete “${reel.name}”?`,
      'The reel and its best-take marks are removed from the app. The videos stay in your gallery.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete reel',
          style: 'destructive',
          onPress: () => {
            setOpenReelId(undefined);
            reels.deleteReel(reel.id);
          },
        },
      ],
    );
  };

  const handleSaveName = (name: string) => {
    setNaming(null);
    if (naming === 'rename' && openReel) {
      reels.renameReel(openReel.id, name);
    } else {
      // A new reel becomes the current one: straight back to recording.
      reels.createReel(name);
      onRecordIn(name);
    }
  };

  const padding = {
    paddingTop: Math.max(insets.top, spacing.md),
    paddingBottom: Math.max(insets.bottom, spacing.md),
  };

  return (
    <Modal
      visible
      animationType="slide"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={handleBack}
    >
      <View style={[styles.page, padding]} testID="reels-page">
        {openReelId === undefined ? (
          <ReelList
            reels={state.reels}
            currentReelId={state.currentReelId}
            takes={takes}
            drive={drive}
            onBack={onClose}
            onOpen={setOpenReelId}
            onRecordIn={handleRecordIn}
            onNew={() => setNaming('new')}
          />
        ) : (
          <ReelDetail
            key={openReelId ?? 'none'}
            reel={openReel}
            isCurrent={openReel !== null && openReel.id === state.currentReelId}
            takes={takes.filter((take) => take.reelId === openReelId)}
            files={files}
            uploads={drive.state.connected ? drive.state.uploads : null}
            onBack={handleBack}
            onPlay={setPlayingId}
            onToggleBest={handleToggleBest}
            onRecordIn={handleRecordIn}
            onRename={() => setNaming('rename')}
            onDelete={handleDelete}
          />
        )}
      </View>

      {playing ? (
        <TakePlayer
          key={playing.assetId}
          take={playing}
          reelName={state.reels.find((reel) => reel.id === playing.reelId)?.name ?? NO_REEL_TITLE}
          onBack={() => setPlayingId(null)}
          onToggleBest={handleToggleBest}
        />
      ) : null}

      {naming ? (
        <ReelNameSheet
          title={naming === 'new' ? 'New reel' : 'Rename reel'}
          saveLabel={naming === 'new' ? 'Create and record' : 'Save name'}
          initialName={naming === 'rename' && openReel ? openReel.name : suggestReelName(state)}
          isTaken={(name) =>
            isReelNameTaken(state, name, naming === 'rename' ? openReel?.id : undefined)
          }
          onSave={handleSaveName}
          onClose={() => setNaming(null)}
        />
      ) : null}
    </Modal>
  );
}

// -------------------------------------------------------------------- reel list

interface ReelListProps {
  reels: Reel[];
  currentReelId: string | null;
  takes: Take[];
  drive: UseDriveResult;
  onBack: () => void;
  onOpen: (reelId: string | null) => void;
  onRecordIn: (reel: Reel) => void;
  onNew: () => void;
}

function ReelList({
  reels,
  currentReelId,
  takes,
  drive,
  onBack,
  onOpen,
  onRecordIn,
  onNew,
}: ReelListProps) {
  const newestFirst = useMemo(() => [...reels].reverse(), [reels]);
  const loose = takes.filter((take) => take.reelId === null);

  return (
    <>
      <Header title="My Reels" onBack={onBack} />
      <ScrollView contentContainerStyle={styles.listContent}>
        <DriveCard drive={drive} />
        {reels.length === 0 ? (
          <Empty
            icon="albums-outline"
            title="No reels yet"
            body="Create one for each video, like “Reel 1” or “Day 4”. Your takes are kept in it, and you can mark the best ones."
          />
        ) : null}
        {newestFirst.map((reel) => (
          <ReelRow
            key={reel.id}
            name={reel.name}
            testID={`reel-row-${reel.name}`}
            takes={takes.filter((take) => take.reelId === reel.id)}
            onOpen={() => onOpen(reel.id)}
            current={reel.id === currentReelId}
            onRecordIn={() => onRecordIn(reel)}
          />
        ))}
        {loose.length > 0 ? (
          <ReelRow
            name={NO_REEL_TITLE}
            testID="reel-row-none"
            takes={loose}
            onOpen={() => onOpen(null)}
          />
        ) : null}
      </ScrollView>
      <PrimaryButton icon="add" label="New reel" onPress={onNew} testID="new-reel-button" />
    </>
  );
}

interface ReelRowProps {
  name: string;
  testID: string;
  takes: Take[];
  onOpen: () => void;
  current?: boolean;
  onRecordIn?: () => void;
}

function ReelRow({ name, testID, takes, onOpen, current = false, onRecordIn }: ReelRowProps) {
  const best = takes.filter((take) => take.best);
  const cover = best[0] ?? takes[0];
  const counts =
    takes.length === 0
      ? 'No takes yet'
      : `${best.length} best · ${takes.length} ${takes.length === 1 ? 'take' : 'takes'}`;

  return (
    <View style={[styles.row, current && styles.rowCurrent]}>
      <Pressable
        testID={testID}
        onPress={onOpen}
        accessibilityRole="button"
        accessibilityLabel={`Open ${name}. ${counts}.`}
        style={({ pressed }) => [styles.rowMain, pressed && styles.pressed]}
      >
        <View style={styles.rowCover}>
          {cover ? (
            <RecordingThumbnail assetId={cover.assetId} />
          ) : (
            <Ionicons name="folder-outline" size={22} color={greenTheme.icon} />
          )}
        </View>
        <View style={styles.rowText}>
          <Text style={styles.rowName} numberOfLines={1}>
            {name}
          </Text>
          <Text style={styles.rowCounts}>{counts}</Text>
        </View>
      </Pressable>
      {onRecordIn ? (
        <Pressable
          testID={`${testID}-record`}
          onPress={onRecordIn}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityState={{ selected: current }}
          accessibilityLabel={current ? `Recording in ${name}` : `Record in ${name}`}
          style={({ pressed }) => [
            styles.recordPill,
            current && styles.recordPillCurrent,
            pressed && styles.pressed,
          ]}
        >
          <Ionicons
            name={current ? 'checkmark' : 'videocam'}
            size={14}
            color={colors.text}
          />
          <Text style={styles.recordPillLabel}>{current ? 'In use' : 'Record'}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

// -------------------------------------------------------------------- one reel

interface ReelDetailProps {
  /** Null for the takes that belong to no reel. */
  reel: Reel | null;
  isCurrent: boolean;
  takes: Take[];
  files: TakeFiles;
  /** What is in Drive, or null while it is not connected. */
  uploads: Record<string, DriveUpload> | null;
  onBack: () => void;
  onPlay: (assetId: string) => void;
  onToggleBest: (take: Take) => void;
  onRecordIn: (reel: Reel) => void;
  onRename: () => void;
  onDelete: (reel: Reel) => void;
}

function ReelDetail({
  reel,
  isCurrent,
  takes,
  files,
  uploads,
  onBack,
  onPlay,
  onToggleBest,
  onRecordIn,
  onRename,
  onDelete,
}: ReelDetailProps) {
  const { width } = useWindowDimensions();
  const [tab, setTab] = useState<'best' | 'all'>('best');
  const best = takes.filter((take) => take.best);
  const shown = tab === 'best' ? best : takes;
  const tileWidth = Math.floor((width - spacing.lg * 2 - TILE_GAP * (COLUMNS - 1)) / COLUMNS);

  return (
    <>
      <Header title={reel?.name ?? NO_REEL_TITLE} onBack={onBack}>
        {reel ? (
          <>
            <IconButton
              name="pencil"
              onPress={onRename}
              accessibilityLabel="Rename reel"
              testID="reel-rename-button"
              style={styles.headerButton}
            />
            <IconButton
              name="trash-outline"
              onPress={() => onDelete(reel)}
              accessibilityLabel="Delete reel"
              testID="reel-delete-button"
              style={styles.headerButton}
            />
          </>
        ) : null}
      </Header>

      <View style={styles.tabs}>
        <Tab
          label={`Best takes (${best.length})`}
          selected={tab === 'best'}
          onPress={() => setTab('best')}
          testID="reel-tab-best"
        />
        <Tab
          label={`All takes (${takes.length})`}
          selected={tab === 'all'}
          onPress={() => setTab('all')}
          testID="reel-tab-all"
        />
      </View>

      <FlatList
        data={shown}
        numColumns={COLUMNS}
        keyExtractor={(take) => take.assetId}
        style={styles.grid}
        contentContainerStyle={styles.gridContent}
        columnWrapperStyle={styles.gridRow}
        ListEmptyComponent={
          takes.length === 0 ? (
            <Empty
              icon="videocam-outline"
              title="No takes yet"
              body="Record in this reel and every take appears here."
            />
          ) : (
            <Empty
              icon="star-outline"
              title="No best takes yet"
              body="Open All takes and tap the star on the ones you like."
            />
          )
        }
        renderItem={({ item }) => (
          <TakeTile
            take={item}
            width={tileWidth}
            duration={files.get(item.assetId)?.duration ?? null}
            inDrive={
              uploads && item.best ? uploads[item.assetId]?.fileId !== undefined : null
            }
            onPlay={() => onPlay(item.assetId)}
            onToggleBest={() => onToggleBest(item)}
          />
        )}
      />

      {reel ? (
        <PrimaryButton
          icon="videocam"
          label={isCurrent ? 'Continue recording' : 'Record in this reel'}
          onPress={() => onRecordIn(reel)}
          testID="reel-record-button"
        />
      ) : null}
    </>
  );
}

interface TakeTileProps {
  take: Take;
  width: number;
  duration: number | null;
  /** Uploaded, still to upload, or null when it does not go to Drive. */
  inDrive: boolean | null;
  onPlay: () => void;
  onToggleBest: () => void;
}

function TakeTile({ take, width, duration, inDrive, onPlay, onToggleBest }: TakeTileProps) {
  return (
    <View style={[styles.tile, { width, height: Math.round(width * 1.5) }]}>
      <Pressable
        testID={`take-${take.number}`}
        onPress={onPlay}
        accessibilityRole="button"
        accessibilityLabel={`Play take ${take.number}`}
        style={({ pressed }) => [styles.tileMain, pressed && styles.pressed]}
      >
        <RecordingThumbnail assetId={take.assetId} />
        <View style={styles.tileCaption} pointerEvents="none">
          <Text style={styles.tileLabel} numberOfLines={1}>
            Take {take.number}
          </Text>
          {duration !== null && duration >= 1 ? (
            <Text style={styles.tileDuration}>{formatDuration(duration)}</Text>
          ) : null}
        </View>
      </Pressable>
      {inDrive !== null ? (
        <View
          style={styles.tileCloud}
          pointerEvents="none"
          accessibilityLabel={inDrive ? 'In Google Drive' : 'Not in Google Drive yet'}
          testID={`take-${take.number}-${inDrive ? 'in-drive' : 'not-in-drive'}`}
        >
          <Ionicons
            name={inDrive ? 'cloud-done' : 'cloud-upload-outline'}
            size={15}
            color={inDrive ? colors.success : colors.textSecondary}
          />
        </View>
      ) : null}
      <StarButton
        take={take}
        onPress={onToggleBest}
        testID={`take-${take.number}-star`}
        style={styles.tileStar}
      />
    </View>
  );
}

// -------------------------------------------------------------------- player

interface TakePlayerProps {
  take: Take;
  reelName: string;
  onBack: () => void;
  onToggleBest: (take: Take) => void;
}

function TakePlayer({ take, reelName, onBack, onToggleBest }: TakePlayerProps) {
  const insets = useSafeAreaInsets();
  const [failed, setFailed] = useState(false);
  const handleError = useCallback(() => setFailed(true), []);
  const canPlay = clipPlayerSupported && !failed;

  const handleOpenGallery = () => {
    void openRecordingInGallery(take.assetId).then((opened) => {
      if (!opened) Alert.alert('Could not open the gallery');
    });
  };

  return (
    <View
      testID="take-player"
      style={[
        styles.player,
        {
          paddingTop: Math.max(insets.top, spacing.md),
          paddingBottom: Math.max(insets.bottom, spacing.md),
        },
      ]}
    >
      <Header title={`${reelName} · Take ${take.number}`} onBack={onBack}>
        <StarButton take={take} onPress={() => onToggleBest(take)} testID="player-star" />
      </Header>
      <View style={styles.playerStage}>
        {canPlay ? (
          <ClipPlayer uri={take.assetId} onError={handleError} />
        ) : (
          <Empty
            icon="play-circle-outline"
            title={failed ? 'This clip could not be played here' : 'Playing here needs the new app'}
            body={
              failed
                ? 'Try opening it in your gallery.'
                : 'Install the latest build to watch clips in the app. Until then, open it in your gallery.'
            }
          />
        )}
      </View>
      <PrimaryButton
        icon="images-outline"
        label="Open in gallery"
        onPress={handleOpenGallery}
        testID="player-open-gallery"
        quiet
      />
    </View>
  );
}

// -------------------------------------------------------------------- shared parts

type IoniconName = ComponentProps<typeof Ionicons>['name'];

function Header({
  title,
  onBack,
  children,
}: {
  title: string;
  onBack: () => void;
  children?: ReactNode;
}) {
  return (
    <View style={styles.header}>
      <IconButton
        name="arrow-back"
        onPress={onBack}
        accessibilityLabel="Back"
        testID="reels-back-button"
      />
      <Text style={styles.headerTitle} numberOfLines={1} accessibilityRole="header">
        {title}
      </Text>
      {children}
    </View>
  );
}

function Tab({
  label,
  selected,
  onPress,
  testID,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
  testID: string;
}) {
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      accessibilityRole="tab"
      accessibilityState={{ selected }}
      style={[styles.tab, selected && styles.tabSelected]}
    >
      <Text style={[styles.tabLabel, selected && styles.tabLabelSelected]}>{label}</Text>
    </Pressable>
  );
}

function StarButton({
  take,
  onPress,
  testID,
  style,
}: {
  take: Take;
  onPress: () => void;
  testID: string;
  style?: object;
}) {
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: take.best }}
      accessibilityLabel={
        take.best ? `Take ${take.number} is a best take. Remove the mark.` : `Mark take ${take.number} as best`
      }
      style={({ pressed }) => [styles.star, style, pressed && styles.pressed]}
    >
      <View style={styles.starDisc}>
        <Ionicons
          name={take.best ? 'star' : 'star-outline'}
          size={17}
          color={take.best ? colors.pause : colors.text}
        />
      </View>
    </Pressable>
  );
}

function PrimaryButton({
  icon,
  label,
  onPress,
  testID,
  quiet = false,
}: {
  icon: IoniconName;
  label: string;
  onPress: () => void;
  testID: string;
  quiet?: boolean;
}) {
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => [
        styles.primaryButton,
        quiet && styles.quietButton,
        pressed && styles.pressed,
      ]}
    >
      <Ionicons name={icon} size={18} color={colors.text} />
      <Text style={styles.primaryLabel}>{label}</Text>
    </Pressable>
  );
}

function Empty({ icon, title, body }: { icon: IoniconName; title: string; body: string }) {
  return (
    <View style={styles.empty}>
      <Ionicons name={icon} size={38} color={greenTheme.icon} />
      <Text style={styles.emptyTitle}>{title}</Text>
      <Text style={styles.emptyBody}>{body}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  page: {
    flex: 1,
    backgroundColor: greenTheme.sheet,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 52,
    paddingHorizontal: spacing.md,
  },
  headerTitle: {
    flex: 1,
    marginLeft: spacing.md,
    color: colors.text,
    fontSize: 20,
    fontWeight: '800',
  },
  headerButton: {
    marginLeft: spacing.sm,
  },
  listContent: {
    flexGrow: 1,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    paddingBottom: spacing.lg,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: spacing.sm,
    paddingRight: spacing.md,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: greenTheme.cardBorder,
    backgroundColor: greenTheme.card,
  },
  rowCurrent: {
    borderColor: greenTheme.accentBorder,
  },
  rowMain: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    padding: spacing.sm,
  },
  rowCover: {
    width: 48,
    height: 60,
    borderRadius: radii.sm,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: greenTheme.iconWell,
  },
  rowText: {
    flex: 1,
    marginHorizontal: spacing.md,
  },
  rowName: {
    color: colors.text,
    fontSize: 16,
    fontWeight: '700',
  },
  rowCounts: {
    marginTop: 3,
    color: greenTheme.textSecondary,
    fontSize: 13,
  },
  recordPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    height: 36,
    paddingHorizontal: 12,
    borderRadius: radii.pill,
    backgroundColor: greenTheme.control,
  },
  recordPillCurrent: {
    backgroundColor: greenTheme.accentDeep,
  },
  recordPillLabel: {
    color: colors.text,
    fontSize: 13,
    fontWeight: '700',
  },
  tabs: {
    flexDirection: 'row',
    marginHorizontal: spacing.lg,
    marginVertical: spacing.sm,
    padding: 3,
    borderRadius: radii.md,
    backgroundColor: greenTheme.well,
  },
  tab: {
    flex: 1,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.sm + 1,
  },
  tabSelected: {
    backgroundColor: greenTheme.accentDeep,
  },
  tabLabel: {
    color: greenTheme.textSecondary,
    fontSize: 14,
    fontWeight: '700',
  },
  tabLabelSelected: {
    color: colors.text,
  },
  grid: {
    flex: 1,
  },
  gridContent: {
    flexGrow: 1,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.xs,
    paddingBottom: spacing.lg,
  },
  gridRow: {
    gap: TILE_GAP,
    marginBottom: TILE_GAP,
  },
  tile: {
    borderRadius: radii.sm,
    overflow: 'hidden',
    backgroundColor: greenTheme.card,
  },
  tileMain: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tileCaption: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 7,
    paddingVertical: 5,
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
  },
  tileLabel: {
    flexShrink: 1,
    color: colors.text,
    fontSize: 12,
    fontWeight: '700',
  },
  tileDuration: {
    color: colors.textSecondary,
    fontSize: 12,
    fontVariant: ['tabular-nums'],
  },
  tileCloud: {
    position: 'absolute',
    top: 6,
    left: 6,
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
  },
  tileStar: {
    position: 'absolute',
    top: 0,
    right: 0,
  },
  star: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  starDisc: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
  },
  player: {
    ...StyleSheet.absoluteFill,
    backgroundColor: '#000000',
  },
  playerStage: {
    flex: 1,
    marginVertical: spacing.sm,
  },
  primaryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    height: 50,
    marginHorizontal: spacing.lg,
    marginTop: spacing.sm,
    borderRadius: radii.pill,
    backgroundColor: greenTheme.accent,
  },
  quietButton: {
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
  },
  primaryLabel: {
    color: colors.text,
    fontSize: 15.5,
    fontWeight: '800',
  },
  empty: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.xxl,
    paddingVertical: spacing.xxl,
  },
  emptyTitle: {
    marginTop: spacing.md,
    color: colors.text,
    fontSize: 17,
    fontWeight: '700',
    textAlign: 'center',
  },
  emptyBody: {
    marginTop: spacing.sm,
    color: greenTheme.textSecondary,
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
  },
  pressed: {
    opacity: 0.7,
  },
});
