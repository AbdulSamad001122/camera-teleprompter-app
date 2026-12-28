import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { Image, StyleSheet } from 'react-native';

import { isContentUri } from '../services/gallery';
import { greenTheme } from '../theme';

/** A frame of a saved take, filling its parent; an icon when there is none. */
export function RecordingThumbnail({
  assetId,
  fit = 'cover',
}: {
  assetId: string;
  fit?: 'cover' | 'contain';
}) {
  const [failedId, setFailedId] = useState<string | null>(null);
  if (!isContentUri(assetId) || failedId === assetId) {
    return <Ionicons name="videocam-outline" size={22} color={greenTheme.icon} />;
  }
  return (
    <Image
      source={{ uri: assetId }}
      style={StyleSheet.absoluteFill}
      resizeMode={fit}
      onError={() => setFailedId(assetId)}
    />
  );
}
