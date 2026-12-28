import { useCallback, useState, type ReactElement } from 'react';
import {
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';

import type { Take } from '../engine/reels';
import { ClipPlayer, clipPlayerSupported } from './ClipPlayer';
import { RecordingThumbnail } from './RecordingThumbnail';

/** Pages this far from the one on screen are drawn, ready to be swiped to. */
const NEARBY = 2;

export interface TakePagesProps {
  takes: Take[];
  /** The take on screen; its page is shown first. */
  currentId: string;
  /** Another take was swiped into view. */
  onShow: (assetId: string) => void;
  /** Stands in for a take that cannot be played here. */
  renderProblem: (failed: boolean) => ReactElement;
}

/**
 * Takes side by side, one per screen, swiped like photos in a gallery. Only
 * the one on screen has a player; its neighbours show a still picture.
 */
export function TakePages(props: TakePagesProps) {
  const { width } = useWindowDimensions();
  // Starts over on the same take when the pages' places change.
  return <Pages key={`${width}-${props.takes.length}`} width={width} {...props} />;
}

function Pages({
  takes,
  currentId,
  onShow,
  renderProblem,
  width,
}: TakePagesProps & { width: number }) {
  const index = takes.findIndex((take) => take.assetId === currentId);
  const [start] = useState(() => ({ x: Math.max(index, 0) * width, y: 0 }));

  const handleSettled = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const take = takes[Math.round(event.nativeEvent.contentOffset.x / width)];
    if (take && take.assetId !== currentId) onShow(take.assetId);
  };

  return (
    <ScrollView
      testID="take-pages"
      horizontal
      pagingEnabled
      showsHorizontalScrollIndicator={false}
      contentOffset={start}
      onMomentumScrollEnd={handleSettled}
      style={styles.pages}
    >
      {takes.map((take, at) => (
        <View key={take.assetId} style={{ width }}>
          {Math.abs(at - index) <= NEARBY ? (
            <TakePage
              assetId={take.assetId}
              active={at === index}
              renderProblem={renderProblem}
            />
          ) : null}
        </View>
      ))}
    </ScrollView>
  );
}

function TakePage({
  assetId,
  active,
  renderProblem,
}: {
  assetId: string;
  active: boolean;
  renderProblem: TakePagesProps['renderProblem'];
}) {
  const [failed, setFailed] = useState(false);
  const handleError = useCallback(() => setFailed(true), []);
  if (!clipPlayerSupported || failed) return renderProblem(failed);
  return (
    <View style={styles.page}>
      <RecordingThumbnail assetId={assetId} fit="contain" />
      {active ? <ClipPlayer uri={assetId} onError={handleError} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  pages: {
    flex: 1,
  },
  page: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
