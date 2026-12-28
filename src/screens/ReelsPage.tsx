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

import { ClipPlayer, clipPlayerSupported } from '../components/ClipPlayer';
import { DriveCard, UploadStrip } from '../components/DriveCard';
import { isDriveReady, requestUpload, UploadSheet } from '../components/DriveSheets';
import { alertOldApp, clips } from '../components/driveText';
import { IconButton } from '../components/IconButton';
import { RecordingThumbnail } from '../components/RecordingThumbnail';
import { ReelNameSheet } from '../components/ReelNameSheet';
import { takeInDrive, type TakeInDrive } from '../engine/drive';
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

type ReelTab = 'best' | 'all';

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
  const [tab, setTab] = useState<ReelTab>('best');
  // Ids ticked for an upload; null while not choosing.
  const [selected, setSelected] = useState<string[] | null>(null);
  // What the open upload sheet is about: the whole reel, or chosen takes.
  const [uploading, setUploading] = useState<'reel' | string[] | null>(null);

  const assetIds = useMemo(() => state.takes.map((take) => take.assetId), [state.takes]);
  const files = useTakeFiles(assetIds, appIsActive);
  // Newest first, without videos that were deleted from the gallery.
  const takes = useMemo(
    () => state.takes.filter((take) => !files.get(take.assetId)?.missing).reverse(),
    [state.takes, files],
  );

  const openReel = state.reels.find((reel) => reel.id === openReelId) ?? null;
  const playing = takes.find((take) => take.assetId === playingId) ?? null;

  const reelTakes = takes.filter((take) => take.reelId === (openReelId ?? null));

  const handleBack = () => {
    if (playing) setPlayingId(null);
    else if (selected) setSelected(null);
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

  /** Uploads chosen takes; the sheet only opens when Drive is not set up yet. */
  const handleUploadChosen = (assetIds: string[]) => {
    if (!drive.supported) alertOldApp();
    else if (isDriveReady(drive)) {
      const chosen = reelTakes.filter((take) => assetIds.includes(take.assetId));
      requestUpload(drive, chosen, () => setSelected(null));
    } else setUploading(assetIds);
  };

  const handleUploadReel = () => {
    if (drive.supported) setUploading('reel');
    else alertOldApp();
  };

  const handleToggleSelected = (assetId: string) => {
    hapticSelection();
    setSelected((current) =>
      current?.includes(assetId)
        ? current.filter((id) => id !== assetId)
        : [...(current ?? []), assetId],
    );
  };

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
            onOpen={(reelId) => {
              setTab('best');
              setOpenReelId(reelId);
            }}
            onRecordIn={handleRecordIn}
            onNew={() => setNaming('new')}
          />
        ) : (
          <ReelDetail
            key={openReelId ?? 'none'}
            reel={openReel}
            isCurrent={openReel !== null && openReel.id === state.currentReelId}
            takes={reelTakes}
            files={files}
            tab={tab}
            onTab={setTab}
            drive={drive}
            selected={selected}
            onSelect={setSelected}
            onToggleSelected={handleToggleSelected}
            onUploadReel={handleUploadReel}
            onUploadChosen={handleUploadChosen}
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
          inDrive={drive.state.connected ? takeInDrive(drive.state, playing.assetId) : 'no'}
          drive={drive}
          onUpload={() => handleUploadChosen([playing.assetId])}
        />
      ) : null}

      {uploading ? (
        <UploadSheet
          drive={drive}
          reel={openReel}
          takes={
            uploading === 'reel'
              ? reelTakes
              : reelTakes.filter((take) => uploading.includes(take.assetId))
          }
          chosen={uploading !== 'reel'}
          onChoose={() => {
            setUploading(null);
            setTab('all');
            setSelected([]);
          }}
          onStarted={() => {
            setUploading(null);
            setSelected(null);
          }}
          onClose={() => setUploading(null)}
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
  tab: ReelTab;
  onTab: (tab: ReelTab) => void;
  drive: UseDriveResult;
  /** Ids ticked for an upload; null while not choosing. */
  selected: string[] | null;
  onSelect: (assetIds: string[] | null) => void;
  onToggleSelected: (assetId: string) => void;
  onUploadReel: () => void;
  onUploadChosen: (assetIds: string[]) => void;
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
  tab,
  onTab,
  drive,
  selected,
  onSelect,
  onToggleSelected,
  onUploadReel,
  onUploadChosen,
  onBack,
  onPlay,
  onToggleBest,
  onRecordIn,
  onRename,
  onDelete,
}: ReelDetailProps) {
  const { width } = useWindowDimensions();
  const best = takes.filter((take) => take.best);
  const shown = tab === 'best' ? best : takes;
  const placeOf = (take: Take): TakeInDrive =>
    drive.state.connected ? takeInDrive(drive.state, take.assetId) : 'no';
  // A take on its way cannot be ticked. "Select all" means all new ones, or
  // everything once nothing is new.
  const free = shown.filter((take) => placeOf(take) !== 'queued');
  const fresh = free.filter((take) => placeOf(take) === 'no');
  const choosable = fresh.length > 0 ? fresh : free;
  const chosen = takes.filter(
    (take) => selected?.includes(take.assetId) && placeOf(take) !== 'queued',
  );
  const allChosen =
    choosable.length > 0 && choosable.every((take) => selected?.includes(take.assetId));
  const tileWidth = Math.floor((width - spacing.lg * 2 - TILE_GAP * (COLUMNS - 1)) / COLUMNS);

  return (
    <>
      <Header
        title={
          selected
            ? chosen.length > 0
              ? `${chosen.length} selected`
              : 'Choose clips'
            : (reel?.name ?? NO_REEL_TITLE)
        }
        onBack={onBack}
      >
        {selected ? (
          <Pressable
            testID="select-all"
            onPress={() => {
              const ids = (allChosen ? free : choosable).map((take) => take.assetId);
              const rest = selected.filter((id) => !ids.includes(id));
              onSelect(allChosen ? rest : [...rest, ...ids]);
            }}
            disabled={choosable.length === 0}
            hitSlop={8}
            accessibilityRole="button"
            style={({ pressed }) => [
              styles.selectAll,
              choosable.length === 0 && styles.dimmed,
              pressed && styles.pressed,
            ]}
          >
            <Text style={styles.recordPillLabel}>{allChosen ? 'Clear' : 'Select all'}</Text>
          </Pressable>
        ) : reel ? (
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
          onPress={() => onTab('best')}
          testID="reel-tab-best"
        />
        <Tab
          label={`All takes (${takes.length})`}
          selected={tab === 'all'}
          onPress={() => onTab('all')}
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
            inDrive={placeOf(item)}
            ticked={selected ? selected.includes(item.assetId) : null}
            onPlay={() => onPlay(item.assetId)}
            onTick={() => onToggleSelected(item.assetId)}
            onToggleBest={() => onToggleBest(item)}
          />
        )}
      />

      {selected ? (
        <PrimaryButton
          icon="cloud-upload-outline"
          label={chosen.length > 0 ? `Upload ${clips(chosen.length)}` : 'Upload'}
          disabled={chosen.length === 0}
          onPress={() => onUploadChosen(chosen.map((take) => take.assetId))}
          testID="upload-selected"
        />
      ) : (
        <>
          <UploadStrip drive={drive} />
          <View style={styles.buttonRow}>
            {takes.length > 0 ? (
              <PrimaryButton
                icon="cloud-upload-outline"
                label="Upload"
                onPress={onUploadReel}
                testID="reel-upload-button"
                quiet={reel !== null}
                grow
              />
            ) : null}
            {reel ? (
              <PrimaryButton
                icon="videocam"
                label={isCurrent ? 'Continue' : 'Record here'}
                onPress={() => onRecordIn(reel)}
                testID="reel-record-button"
                grow
              />
            ) : null}
          </View>
        </>
      )}
    </>
  );
}

interface TakeTileProps {
  take: Take;
  width: number;
  duration: number | null;
  inDrive: TakeInDrive;
  /** Ticked or not while choosing clips; null otherwise. */
  ticked: boolean | null;
  onPlay: () => void;
  /** Tick or untick; a long press starts choosing with this take. */
  onTick: () => void;
  onToggleBest: () => void;
}

function TakeTile({
  take,
  width,
  duration,
  inDrive,
  ticked,
  onPlay,
  onTick,
  onToggleBest,
}: TakeTileProps) {
  const choosing = ticked !== null;
  const canTick = inDrive !== 'queued';
  return (
    <View
      style={[
        styles.tile,
        { width, height: Math.round(width * 1.5) },
        choosing && !canTick && styles.dimmed,
      ]}
    >
      <Pressable
        testID={`take-${take.number}`}
        onPress={choosing ? onTick : onPlay}
        onLongPress={!choosing && canTick ? onTick : undefined}
        disabled={choosing && !canTick}
        accessibilityRole={choosing ? 'checkbox' : 'button'}
        accessibilityState={choosing ? { checked: ticked, disabled: !canTick } : undefined}
        accessibilityLabel={choosing ? `Take ${take.number}` : `Play take ${take.number}`}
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
      {inDrive !== 'no' ? (
        <View
          style={[styles.tileCloud, choosing && canTick && styles.tileCloudLower]}
          pointerEvents="none"
          accessibilityLabel={inDrive === 'done' ? 'In Google Drive' : 'Uploading to Google Drive'}
          testID={`take-${take.number}-${inDrive}`}
        >
          <Ionicons
            name={inDrive === 'done' ? 'cloud-done' : 'cloud-upload-outline'}
            size={15}
            color={inDrive === 'done' ? colors.success : colors.textSecondary}
          />
        </View>
      ) : null}
      {choosing && canTick ? (
        <View style={[styles.tick, ticked && styles.tickOn]} pointerEvents="none">
          {ticked ? <Ionicons name="checkmark" size={16} color={colors.text} /> : null}
        </View>
      ) : null}
      {/* While choosing, the whole tile is the button; best takes keep a mark. */}
      {!choosing ? (
        <StarButton
          take={take}
          onPress={onToggleBest}
          testID={`take-${take.number}-star`}
          style={styles.tileStar}
        />
      ) : take.best ? (
        <View style={[styles.star, styles.tileStar]} pointerEvents="none">
          <Ionicons name="star" size={16} color={colors.pause} />
        </View>
      ) : null}
    </View>
  );
}

// -------------------------------------------------------------------- player

interface TakePlayerProps {
  take: Take;
  reelName: string;
  inDrive: TakeInDrive;
  drive: UseDriveResult;
  onBack: () => void;
  onToggleBest: (take: Take) => void;
  onUpload: () => void;
}

function TakePlayer({
  take,
  reelName,
  inDrive,
  drive,
  onBack,
  onToggleBest,
  onUpload,
}: TakePlayerProps) {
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
      <UploadStrip drive={drive} show={inDrive === 'queued'} />
      <View style={styles.buttonRow}>
        <PrimaryButton
          icon="images-outline"
          label="Gallery"
          accessibilityLabel="Open in gallery"
          onPress={handleOpenGallery}
          testID="player-open-gallery"
          quiet
          grow
        />
        <PrimaryButton
          icon={inDrive === 'done' ? 'cloud-done' : 'cloud-upload-outline'}
          label={
            inDrive === 'done' ? 'In Drive' : inDrive === 'queued' ? 'Added' : 'Upload'
          }
          accessibilityLabel={
            inDrive === 'no' ? 'Upload this clip to Google Drive' : undefined
          }
          onPress={onUpload}
          disabled={inDrive === 'queued'}
          testID="player-upload"
          quiet={inDrive === 'done'}
          grow
        />
      </View>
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
  accessibilityLabel,
  quiet = false,
  grow = false,
  disabled = false,
}: {
  icon: IoniconName;
  label: string;
  onPress: () => void;
  testID: string;
  accessibilityLabel?: string;
  quiet?: boolean;
  /** Shares a `buttonRow` with another button. */
  grow?: boolean;
  disabled?: boolean;
}) {
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled }}
      style={({ pressed }) => [
        styles.primaryButton,
        grow && styles.growButton,
        quiet && styles.quietButton,
        disabled && styles.dimmed,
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
  /** Makes room for the tick. */
  tileCloudLower: {
    top: 40,
  },
  tick: {
    position: 'absolute',
    top: 8,
    left: 8,
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 2,
    borderColor: colors.text,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.4)',
  },
  tickOn: {
    borderColor: greenTheme.accentBright,
    backgroundColor: greenTheme.accentBright,
  },
  selectAll: {
    height: 40,
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
  },
  dimmed: {
    opacity: 0.45,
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
  buttonRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginHorizontal: spacing.lg,
  },
  growButton: {
    flex: 1,
    marginHorizontal: 0,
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
