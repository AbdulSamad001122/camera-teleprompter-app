import { requireOptionalNativeModule } from 'expo-modules-core';
import { useEffect } from 'react';
import { StyleSheet } from 'react-native';

type ExpoVideo = typeof import('expo-video');

/**
 * expo-video fails on import when the installed app was built without it, so
 * it is only loaded when its native part is there. An older build then offers
 * the gallery instead of crashing.
 */
const expoVideo: ExpoVideo | null =
  requireOptionalNativeModule('ExpoVideo') != null
    ? // eslint-disable-next-line @typescript-eslint/no-require-imports
      (require('expo-video') as ExpoVideo)
    : null;

/** True when this build can play videos inside the app. */
export const clipPlayerSupported = expoVideo !== null;

export interface ClipPlayerProps {
  uri: string;
  onError: () => void;
}

/** Plays one clip from the start with the usual controls. Released on unmount. */
export function ClipPlayer(props: ClipPlayerProps) {
  if (expoVideo === null) return null;
  return <LoadedClipPlayer {...props} video={expoVideo} />;
}

function LoadedClipPlayer({ uri, onError, video }: ClipPlayerProps & { video: ExpoVideo }) {
  const player = video.useVideoPlayer({ uri }, (created) => {
    created.play();
  });

  useEffect(() => {
    const subscription = player.addListener('statusChange', ({ status, error }) => {
      if (status !== 'error') return;
      console.warn('[player] Could not play the clip.', error?.message);
      onError();
    });
    return () => subscription.remove();
  }, [player, onError]);

  return (
    <video.VideoView
      testID="clip-player"
      style={StyleSheet.absoluteFill}
      player={player}
      contentFit="contain"
      nativeControls
      // It already fills the page.
      fullscreenOptions={{ enable: false }}
      // Drawn like any other view, so it behaves inside the page's own window.
      surfaceType="textureView"
    />
  );
}
