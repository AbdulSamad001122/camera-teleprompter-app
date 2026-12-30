import { Ionicons } from '@expo/vector-icons';
import { useCallback, useMemo, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import {
  Alert,
  FlatList,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { DriveCard, UploadStrip } from '../components/DriveCard';
import { isDriveReady, requestUpload, UploadSheet } from '../components/DriveSheets';
import { alertOldApp, takeCount } from '../components/driveText';
import { IconButton } from '../components/IconButton';
import { RecordingThumbnail } from '../components/RecordingThumbnail';
import { ReelFolder } from '../components/ReelFolder';
import { ReelMenuSheet } from '../components/ReelMenuSheet';
import { ReelNameSheet } from '../components/ReelNameSheet';
import { TakePages } from '../components/TakePages';
import { takeInDrive, type TakeInDrive } from '../engine/drive';
import { isReelNameTaken, suggestReelName, type Reel, type Take } from '../engine/reels';
import type { UseDriveResult } from '../hooks/useDrive';
import type { UseReelsResult } from '../hooks/useReels';
import { useTakeFiles, type TakeFiles } from '../hooks/useTakeFiles';
import {
  deleteRecordings,
  openRecordingInGallery,
  systemAsksBeforeDeleting,
} from '../services/gallery';
import { colors, greenTheme, radii, spacing } from '../theme';
import { formatDay, formatDuration } from '../utils/format';
import { hapticSelection } from '../utils/haptics';

const COLUMNS = 3;
const TILE_GAP = 8;
const FOLDER_GAP = 14;
/** Folders grow to about this width before another one fits beside them. */
const FOLDER_WIDTH = 170;
const NO_REEL_TITLE = 'Not in a folder';

type ReelTab = 'best' | 'all';

/** A folder opens on its best takes, when it has any. */
function firstTab(takes: Take[], reelId: string | null): ReelTab {
  return takes.some((take) => take.reelId === reelId && take.best) ? 'best' : 'all';
}

export interface ReelsPageProps {
  visible: boolean;
  reels: UseReelsResult;
  drive: UseDriveResult;
  /** False while the app is in the background. */
  appIsActive: boolean;
  onClose: () => void;
  /** A reel was chosen (or created) to record in. */
  onRecordIn: (reelName: string) => void;
  /** Takes were deleted, together with their videos. */
  onTakesDeleted?: (assetIds: string[]) => void;
}

/**
 * My Reels: a folder for every reel, one reel's takes (best takes first), and
 * the player. Unmounted while hidden, so it always opens on the folder chosen
 * for new takes, or on the list when there is none.
 */
export function ReelsPage(props: ReelsPageProps) {
  if (!props.visible) return null;
  return <OpenReelsPage {...props} />;
}

function OpenReelsPage({
  reels,
  drive,
  appIsActive,
  onClose,
  onRecordIn,
  onTakesDeleted,
}: ReelsPageProps) {
  const insets = useSafeAreaInsets();
  const { state } = reels;
  // The open reel: undefined = the list, null = takes without a reel.
  const [openReelId, setOpenReelId] = useState<string | null | undefined>(
    state.currentReelId ?? undefined,
  );
  const [playingId, setPlayingId] = useState<string | null>(null);
  // The takes to swipe through, as they were listed when the player opened:
  // removing a star there must not pull the take away.
  const [playlist, setPlaylist] = useState<string[]>([]);
  // Naming a new reel, or renaming the one with this id.
  const [naming, setNaming] = useState<'new' | { id: string } | null>(null);
  const [menuId, setMenuId] = useState<string | null>(null);
  const [tab, setTab] = useState<ReelTab>(() => firstTab(state.takes, state.currentReelId));
  // Ids ticked to upload or delete; null while not choosing.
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

  // Opened straight on a folder, its best takes may turn out to be deleted.
  const [tabChecked, setTabChecked] = useState(false);
  if (!tabChecked && files.size > 0) {
    setTabChecked(true);
    if (tab === 'best' && openReelId !== undefined) setTab(firstTab(takes, openReelId));
  }

  const openReel = state.reels.find((reel) => reel.id === openReelId) ?? null;
  const menuReel = state.reels.find((reel) => reel.id === menuId) ?? null;
  const renaming =
    naming && naming !== 'new' ? (state.reels.find((reel) => reel.id === naming.id) ?? null) : null;
  const playing = takes.find((take) => take.assetId === playingId) ?? null;
  const swipeable = playlist.flatMap((id) => takes.find((take) => take.assetId === id) ?? []);

  const reelTakes = takes.filter((take) => take.reelId === (openReelId ?? null));

  const handlePlay = (assetId: string) => {
    const listed = tab === 'best' ? reelTakes.filter((take) => take.best) : reelTakes;
    setPlaylist(listed.map((take) => take.assetId));
    setPlayingId(assetId);
  };

  const handleBack = () => {
    if (playing) setPlayingId(null);
    else if (selected) setSelected(null);
    else if (openReelId !== undefined) setOpenReelId(undefined);
    else onClose();
  };

  const handleOpen = (reelId: string | null) => {
    setTab(firstTab(takes, reelId));
    setOpenReelId(reelId);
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

  // The phone's own question can only be open once.
  const deletingRef = useRef(false);
  const deleteNow = async (assetIds: string[]) => {
    if (deletingRef.current) return;
    deletingRef.current = true;
    const { deleted, failed } = await deleteRecordings(assetIds);
    deletingRef.current = false;
    if (failed) Alert.alert('Could not delete', 'Please try again, or delete it in your gallery.');
    if (deleted.length === 0) return;
    // The player goes on with the next take, or closes after the last one.
    setPlayingId((current) => {
      if (current === null || !deleted.includes(current)) return current;
      const at = playlist.indexOf(current);
      const isLeft = (id: string) =>
        !deleted.includes(id) && takes.some((take) => take.assetId === id);
      return playlist.slice(at).find(isLeft) ?? playlist.slice(0, at).reverse().find(isLeft) ?? null;
    });
    setSelected(null);
    reels.deleteTakes(deleted);
    onTakesDeleted?.(deleted);
    hapticSelection();
  };

  const handleDeleteTakes = (assetIds: string[]) => {
    if (systemAsksBeforeDeleting) {
      void deleteNow(assetIds);
      return;
    }
    Alert.alert(
      `Delete ${takeCount(assetIds.length)}?`,
      'The videos are deleted from your phone for good. Copies in Google Drive stay.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete', style: 'destructive', onPress: () => void deleteNow(assetIds) },
      ],
    );
  };

  const handleDelete = (reel: Reel) => {
    Alert.alert(
      `Delete “${reel.name}”?`,
      'The folder and its takes are removed from this app. The videos stay in your gallery.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete folder',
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
    if (renaming) {
      reels.renameReel(renaming.id, name);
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
            onOpen={handleOpen}
            onMenu={setMenuId}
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
            onDeleteChosen={handleDeleteTakes}
            onBack={handleBack}
            onPlay={handlePlay}
            onToggleBest={handleToggleBest}
            onRecordIn={handleRecordIn}
            onMenu={setMenuId}
          />
        )}
      </View>

      {playing ? (
        <TakePlayer
          take={playing}
          takes={swipeable}
          onShow={setPlayingId}
          reelName={state.reels.find((reel) => reel.id === playing.reelId)?.name ?? NO_REEL_TITLE}
          onBack={() => setPlayingId(null)}
          onToggleBest={handleToggleBest}
          inDrive={drive.state.connected ? takeInDrive(drive.state, playing.assetId) : 'no'}
          drive={drive}
          onUpload={() => handleUploadChosen([playing.assetId])}
          onDelete={() => handleDeleteTakes([playing.assetId])}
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

      {menuReel ? (
        <ReelMenuSheet
          name={menuReel.name}
          current={menuReel.id === state.currentReelId}
          onRecord={() => handleRecordIn(menuReel)}
          onRename={() => {
            setMenuId(null);
            setNaming({ id: menuReel.id });
          }}
          onDelete={() => {
            setMenuId(null);
            handleDelete(menuReel);
          }}
          onClose={() => setMenuId(null)}
        />
      ) : null}

      {naming ? (
        <ReelNameSheet
          title={renaming ? 'Rename folder' : 'New folder'}
          saveLabel={renaming ? 'Save name' : 'Create and record'}
          initialName={renaming ? renaming.name : suggestReelName(state)}
          isTaken={(name) => isReelNameTaken(state, name, renaming?.id)}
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
  onMenu: (reelId: string) => void;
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
  onMenu,
  onRecordIn,
  onNew,
}: ReelListProps) {
  const { width } = useWindowDimensions();
  const [now] = useState(() => Date.now());
  const takesByReel = useMemo(() => {
    const groups = new Map<string | null, Take[]>();
    for (const take of takes) {
      const group = groups.get(take.reelId);
      if (group) group.push(take);
      else groups.set(take.reelId, [take]);
    }
    return groups;
  }, [takes]);
  // Newest first; null is the folder of takes without a reel.
  const folders = useMemo<(Reel | null)[]>(
    () => [...[...reels].reverse(), ...(takesByReel.has(null) ? [null] : [])],
    [reels, takesByReel],
  );
  const sendingId = drive.status.phase === 'uploading' ? drive.status.assetId : null;
  const current = reels.find((reel) => reel.id === currentReelId) ?? null;
  const room = width - spacing.lg * 2 + FOLDER_GAP;
  const columns = Math.max(2, Math.floor(room / (FOLDER_WIDTH + FOLDER_GAP)));
  const folderWidth = Math.floor(room / columns) - FOLDER_GAP;

  return (
    <>
      <Header title="My Folders" onBack={onBack} />
      <FlatList
        // A FlatList cannot change its number of columns.
        key={columns}
        data={folders}
        numColumns={columns}
        keyExtractor={(reel) => reel?.id ?? 'none'}
        style={styles.grid}
        contentContainerStyle={styles.listContent}
        columnWrapperStyle={styles.folderRow}
        ListHeaderComponent={<DriveCard drive={drive} />}
        ListEmptyComponent={
          <Empty
            icon="folder-open-outline"
            title="No folders yet"
            body="Make one for each day or video, like “Day 4”. Your takes are kept in it, and you can mark the best ones."
          />
        }
        renderItem={({ item: reel }) => {
          const inside = takesByReel.get(reel?.id ?? null) ?? [];
          const places = drive.state.connected
            ? inside.map((take) => takeInDrive(drive.state, take.assetId))
            : null;
          return (
            <ReelFolder
              testID={`reel-row-${reel?.name ?? 'none'}`}
              name={reel?.name ?? NO_REEL_TITLE}
              day={reel ? formatDay(reel.createdAt, now) : ''}
              takes={inside}
              width={folderWidth}
              current={reel !== null && reel.id === currentReelId}
              inDrive={places && places.filter((place) => place === 'done').length}
              queued={places?.filter((place) => place === 'queued').length ?? 0}
              uploading={inside.some((take) => take.assetId === sendingId)}
              onOpen={() => onOpen(reel?.id ?? null)}
              onRecord={reel ? () => onRecordIn(reel) : undefined}
              onMenu={reel ? () => onMenu(reel.id) : undefined}
            />
          );
        }}
      />
      <View style={styles.buttonRow}>
        <PrimaryButton
          icon="add"
          label={current ? 'New' : 'New folder'}
          accessibilityLabel="New folder"
          onPress={onNew}
          testID="new-reel-button"
          quiet={current !== null}
          grow={current === null}
          beside
        />
        {current ? (
          <PrimaryButton
            icon="videocam"
            label={`Record in ${current.name}`}
            onPress={() => onRecordIn(current)}
            testID="record-current-button"
            grow
          />
        ) : null}
      </View>
    </>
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
  /** Ids ticked to upload or delete; null while not choosing. */
  selected: string[] | null;
  onSelect: (assetIds: string[] | null) => void;
  onToggleSelected: (assetId: string) => void;
  onUploadReel: () => void;
  onUploadChosen: (assetIds: string[]) => void;
  onDeleteChosen: (assetIds: string[]) => void;
  onBack: () => void;
  onPlay: (assetId: string) => void;
  onToggleBest: (take: Take) => void;
  onRecordIn: (reel: Reel) => void;
  onMenu: (reelId: string) => void;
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
  onDeleteChosen,
  onBack,
  onPlay,
  onToggleBest,
  onRecordIn,
  onMenu,
}: ReelDetailProps) {
  const { width } = useWindowDimensions();
  const best = takes.filter((take) => take.best);
  const shown = tab === 'best' ? best : takes;
  const placeOf = (take: Take): TakeInDrive =>
    drive.state.connected ? takeInDrive(drive.state, take.assetId) : 'no';
  const chosen = takes.filter((take) => selected?.includes(take.assetId));
  // A take that is on its way already cannot be uploaded again.
  const uploadable = chosen.filter((take) => placeOf(take) !== 'queued');
  const allChosen = shown.length > 0 && shown.every((take) => selected?.includes(take.assetId));
  const tileWidth = Math.floor((width - spacing.lg * 2 - TILE_GAP * (COLUMNS - 1)) / COLUMNS);

  return (
    <>
      <Header
        title={
          selected
            ? chosen.length > 0
              ? `${chosen.length} selected`
              : 'Choose takes'
            : (reel?.name ?? NO_REEL_TITLE)
        }
        onBack={onBack}
      >
        {selected ? (
          <Pressable
            testID="select-all"
            onPress={() => {
              const ids = shown.map((take) => take.assetId);
              const rest = selected.filter((id) => !ids.includes(id));
              onSelect(allChosen ? rest : [...rest, ...ids]);
            }}
            disabled={shown.length === 0}
            hitSlop={8}
            accessibilityRole="button"
            style={({ pressed }) => [
              styles.selectAll,
              shown.length === 0 && styles.dimmed,
              pressed && styles.pressed,
            ]}
          >
            <Text style={styles.selectAllLabel}>{allChosen ? 'Clear' : 'Select all'}</Text>
          </Pressable>
        ) : (
          <>
            {takes.length > 0 ? (
              <Pressable
                testID="select-takes"
                onPress={() => onSelect([])}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Select takes to upload or delete"
                style={({ pressed }) => [styles.selectAll, pressed && styles.pressed]}
              >
                <Text style={styles.selectAllLabel}>Select</Text>
              </Pressable>
            ) : null}
            {reel ? (
              <IconButton
                name="ellipsis-horizontal"
                onPress={() => onMenu(reel.id)}
                accessibilityLabel={`More for ${reel.name}`}
                testID="reel-menu-button"
                style={styles.headerButton}
              />
            ) : null}
          </>
        )}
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
              body="Record in this folder and every take appears here."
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
        <View style={styles.buttonRow}>
          <PrimaryButton
            icon="trash-outline"
            label={chosen.length > 0 ? `Delete ${chosen.length}` : 'Delete'}
            accessibilityLabel={`Delete ${takeCount(chosen.length)}`}
            disabled={chosen.length === 0}
            onPress={() => onDeleteChosen(chosen.map((take) => take.assetId))}
            testID="delete-selected"
            danger
            grow
          />
          <PrimaryButton
            icon="cloud-upload-outline"
            label={uploadable.length > 0 ? `Upload ${uploadable.length}` : 'Upload'}
            accessibilityLabel={`Upload ${takeCount(uploadable.length)}`}
            disabled={uploadable.length === 0}
            onPress={() => onUploadChosen(uploadable.map((take) => take.assetId))}
            testID="upload-selected"
            grow
          />
        </View>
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
  return (
    <View style={[styles.tile, { width, height: Math.round(width * 1.5) }]}>
      <Pressable
        testID={`take-${take.number}`}
        onPress={choosing ? onTick : onPlay}
        onLongPress={choosing ? undefined : onTick}
        accessibilityRole={choosing ? 'checkbox' : 'button'}
        accessibilityState={choosing ? { checked: ticked } : undefined}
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
          style={[styles.tileCloud, choosing && styles.tileCloudLower]}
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
      {choosing ? (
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
  /** All takes that can be swiped to, `take` among them. */
  takes: Take[];
  onShow: (assetId: string) => void;
  reelName: string;
  inDrive: TakeInDrive;
  drive: UseDriveResult;
  onBack: () => void;
  onToggleBest: (take: Take) => void;
  onUpload: () => void;
  onDelete: () => void;
}

function TakePlayer({
  take,
  takes,
  onShow,
  reelName,
  inDrive,
  drive,
  onBack,
  onToggleBest,
  onUpload,
  onDelete,
}: TakePlayerProps) {
  const insets = useSafeAreaInsets();
  const place = takes.findIndex((other) => other.assetId === take.assetId) + 1;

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
      <Header title={`Take ${take.number} · ${reelName}`} onBack={onBack}>
        {takes.length > 1 ? (
          <Text
            style={styles.place}
            testID="player-place"
            accessibilityLabel={`Take ${place} of ${takes.length} here. Swipe left or right for the others.`}
          >
            {place} / {takes.length}
          </Text>
        ) : null}
        <IconButton
          name="trash-outline"
          onPress={onDelete}
          accessibilityLabel={`Delete take ${take.number}`}
          testID="player-delete"
        />
        <StarButton take={take} onPress={() => onToggleBest(take)} testID="player-star" />
      </Header>
      <View style={styles.playerStage}>
        <TakePages
          takes={takes}
          currentId={take.assetId}
          onShow={onShow}
          renderProblem={(failed) => (
            <Empty
              icon="play-circle-outline"
              title={
                failed ? 'This take could not be played here' : 'Playing here needs the new app'
              }
              body={
                failed
                  ? 'Try opening it in your gallery.'
                  : 'Install the latest build to watch takes in the app. Until then, open it in your gallery.'
              }
            />
          )}
        />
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
            inDrive === 'no' ? 'Upload this take to Google Drive' : undefined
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
  beside = false,
  danger = false,
  disabled = false,
}: {
  icon: IoniconName;
  label: string;
  onPress: () => void;
  testID: string;
  accessibilityLabel?: string;
  quiet?: boolean;
  /** In a `buttonRow`: takes an equal share, or the room that is left. */
  grow?: boolean;
  /** In a `buttonRow`: only as wide as its label. */
  beside?: boolean;
  danger?: boolean;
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
        beside && styles.besideButton,
        grow && styles.growButton,
        quiet && styles.quietButton,
        danger && styles.dangerButton,
        disabled && styles.dimmed,
        pressed && styles.pressed,
      ]}
    >
      <Ionicons name={icon} size={18} color={colors.text} />
      <Text style={styles.primaryLabel} numberOfLines={1} maxFontSizeMultiplier={1.15}>
        {label}
      </Text>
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
  folderRow: {
    gap: FOLDER_GAP,
    marginBottom: spacing.lg,
  },
  selectAllLabel: {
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
  place: {
    marginHorizontal: spacing.sm,
    color: colors.textSecondary,
    fontSize: 14,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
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
    paddingHorizontal: spacing.lg,
    borderRadius: radii.pill,
    backgroundColor: greenTheme.accent,
  },
  besideButton: {
    marginHorizontal: 0,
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
  dangerButton: {
    backgroundColor: colors.accent,
  },
  primaryLabel: {
    flexShrink: 1,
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
