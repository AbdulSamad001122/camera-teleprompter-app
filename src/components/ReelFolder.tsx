import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { Take } from '../engine/reels';
import { colors, greenTheme, spacing } from '../theme';
import { RecordingThumbnail } from './RecordingThumbnail';

const TAB_HEIGHT = 24;
/** How much of the clips shows above the front of the folder. */
const PEEK = 66;
const CORNER = 14;
/** Left, right, then the best clip on top in the middle. */
const PAPERS = [
  { left: '9%', top: 12, transform: [{ rotate: '-7deg' }] },
  { right: '9%', top: 12, transform: [{ rotate: '7deg' }] },
  { left: '33%', top: 5 },
] as const;

export interface ReelFolderProps {
  name: string;
  /** Short date on the folder's tab; may be empty. */
  day: string;
  /** Newest first. */
  takes: Take[];
  width: number;
  /** New takes go into this one. */
  current: boolean;
  /** Clips in Google Drive, or null while it is not connected. */
  inDrive: number | null;
  /** Takes asked for that are not in Google Drive yet. */
  queued: number;
  /** One of them is being sent right now. */
  uploading: boolean;
  onOpen: () => void;
  /** Both left out for the takes without a reel, which cannot be changed. */
  onRecord?: () => void;
  onMenu?: () => void;
  testID: string;
}

/** One reel as a folder: its clips stick out, its front tells what is inside. */
export function ReelFolder({
  name,
  day,
  takes,
  width,
  current,
  inDrive,
  queued,
  uploading,
  onOpen,
  onRecord,
  onMenu,
  testID,
}: ReelFolderProps) {
  const best = takes.filter((take) => take.best);
  const covers = [...best, ...takes.filter((take) => !take.best)].slice(0, PAPERS.length);
  const count =
    takes.length === 0 ? 'Empty' : `${takes.length} ${takes.length === 1 ? 'take' : 'takes'}`;
  const allInDrive = takes.length > 0 && inDrive === takes.length;
  // Empty while there is nothing to tell. The number comes first, so a narrow
  // folder never cuts it off.
  const driveText =
    queued > 0
      ? `${queued} ${uploading ? 'uploading' : 'waiting'}`
      : allInDrive
        ? 'All in Drive'
        : inDrive
          ? `${inDrive}/${takes.length} in Drive`
          : '';

  const label = [
    name,
    current ? 'recording here' : '',
    count,
    best.length > 0 ? `${best.length} best` : '',
    driveText,
  ]
    .filter(Boolean)
    .join(', ');

  return (
    <View style={{ width }}>
      <Pressable
        testID={testID}
        onPress={onOpen}
        onLongPress={onMenu}
        accessibilityRole="button"
        accessibilityLabel={label}
        style={({ pressed }) => [styles.folder, pressed && styles.pressed]}
      >
        <View style={[styles.tab, current && styles.backCurrent]}>
          {current ? (
            <Ionicons name="videocam" size={12} color={colors.text} style={styles.tabIcon} />
          ) : null}
          <Text style={styles.tabLabel} numberOfLines={1} maxFontSizeMultiplier={1.1}>
            {current ? 'Recording' : day}
          </Text>
        </View>
        <View style={[styles.back, current && styles.backCurrent]}>
          <View style={styles.papers}>
            {covers
              .map((take, index) => (
                // The first cover is the best one: it lies on top, in the middle.
                <View key={take.assetId} style={[styles.paper, PAPERS[PAPERS.length - 1 - index]]}>
                  <RecordingThumbnail assetId={take.assetId} />
                </View>
              ))
              .reverse()}
          </View>
          <View style={[styles.front, current && styles.frontCurrent]}>
            <Text style={[styles.name, onMenu && styles.nameBesideMenu]} numberOfLines={2}>
              {name}
            </Text>
            <View style={[styles.facts, onRecord && styles.factsBesideRecord]}>
              <Text style={styles.fact}>{count}</Text>
              {best.length > 0 ? (
                <View style={styles.badge}>
                  <Ionicons name="star" size={12} color={colors.pause} />
                  <Text style={styles.fact}>{best.length}</Text>
                </View>
              ) : null}
              {driveText ? (
                <View style={[styles.badge, styles.drive]} testID={`${testID}-drive`}>
                  <Ionicons
                    name={queued > 0 ? 'cloud-upload-outline' : 'cloud-done'}
                    size={14}
                    color={allInDrive && queued === 0 ? colors.success : colors.textSecondary}
                  />
                  <Text
                    style={[styles.fact, styles.driveLabel]}
                    numberOfLines={1}
                    maxFontSizeMultiplier={1.15}
                  >
                    {driveText}
                  </Text>
                </View>
              ) : null}
            </View>
          </View>
        </View>
      </Pressable>
      {onRecord ? (
        <Pressable
          testID={`${testID}-record`}
          onPress={onRecord}
          accessibilityRole="button"
          accessibilityLabel={current ? `Continue recording in ${name}` : `Record in ${name}`}
          style={({ pressed }) => [styles.record, pressed && styles.pressed]}
        >
          <View style={[styles.recordDisc, current && styles.recordDiscCurrent]}>
            <Ionicons name="videocam" size={16} color={colors.text} />
          </View>
        </Pressable>
      ) : null}
      {onMenu ? (
        <Pressable
          testID={`${testID}-menu`}
          onPress={onMenu}
          accessibilityRole="button"
          accessibilityLabel={`More for ${name}`}
          style={({ pressed }) => [styles.menu, pressed && styles.pressed]}
        >
          <Ionicons name="ellipsis-horizontal" size={18} color={colors.text} />
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  folder: {
    flex: 1,
  },
  tab: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    minWidth: '46%',
    maxWidth: '75%',
    // Reaches under the back, so no gap can show between the two.
    height: TAB_HEIGHT + CORNER,
    marginBottom: -CORNER,
    paddingBottom: CORNER - 4,
    paddingHorizontal: spacing.md,
    borderTopLeftRadius: CORNER,
    borderTopRightRadius: CORNER,
    backgroundColor: greenTheme.folderBack,
  },
  tabIcon: {
    marginRight: 5,
  },
  tabLabel: {
    flexShrink: 1,
    color: colors.textSecondary,
    fontSize: 11.5,
    fontWeight: '700',
  },
  back: {
    flex: 1,
    borderRadius: CORNER,
    borderTopLeftRadius: 0,
    backgroundColor: greenTheme.folderBack,
  },
  backCurrent: {
    backgroundColor: greenTheme.folderBackCurrent,
  },
  papers: {
    height: PEEK,
  },
  paper: {
    position: 'absolute',
    width: '34%',
    height: PEEK + 22,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    borderRadius: 7,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.22)',
    backgroundColor: greenTheme.folderPaper,
  },
  front: {
    flexGrow: 1,
    justifyContent: 'space-between',
    // Room for the menu above the record button.
    minHeight: 88,
    padding: spacing.md,
    borderRadius: CORNER,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.10)',
    backgroundColor: greenTheme.folderFront,
  },
  frontCurrent: {
    backgroundColor: greenTheme.accentDeep,
  },
  name: {
    color: colors.text,
    fontSize: 16,
    lineHeight: 20,
    fontWeight: '800',
  },
  nameBesideMenu: {
    marginRight: 28,
  },
  facts: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 10,
    rowGap: 2,
    marginTop: spacing.sm,
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  fact: {
    color: colors.textSecondary,
    fontSize: 12.5,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  factsBesideRecord: {
    marginRight: 34,
  },
  /** On a line of its own under the counts. */
  drive: {
    width: '100%',
  },
  driveLabel: {
    flexShrink: 1,
  },
  record: {
    position: 'absolute',
    right: 0,
    bottom: 0,
    width: 48,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  recordDisc: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: greenTheme.control,
  },
  recordDiscCurrent: {
    backgroundColor: 'rgba(255, 255, 255, 0.18)',
  },
  menu: {
    position: 'absolute',
    top: TAB_HEIGHT + PEEK,
    right: 0,
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: {
    opacity: 0.75,
  },
});
