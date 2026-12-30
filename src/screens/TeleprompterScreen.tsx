import { Ionicons } from '@expo/vector-icons';
import { useKeepAwake } from 'expo-keep-awake';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  useCameraDevice,
  useCameraPermission,
  useMicrophonePermission,
} from 'react-native-vision-camera';

import { clampBrightness } from '../engine/cameraExposure';
import { clampZoom } from '../engine/cameraZoom';
import { remapCheckpoint } from '../engine/checkpoint';
import { clampOverlaySize } from '../engine/overlayLayout';
import { CameraStage } from '../components/CameraStage';
import { ControlBar } from '../components/ControlBar';
import { CountdownOverlay } from '../components/CountdownOverlay';
import { FontSizeSheet } from '../components/FontSizeSheet';
import { CenterGuide } from '../components/CenterGuide';
import { HoldLayer } from '../components/HoldLayer';
import { PermissionScreen } from '../components/PermissionScreen';
import { BestTakePopup } from '../components/BestTakePopup';
import { BestTakeButton, FolderButton } from '../components/FolderButton';
import { ScriptDiagnosticsModal } from '../components/ScriptDiagnosticsModal';
import { ScriptEditorModal } from '../components/ScriptEditorModal';
import { SettingsSheet } from '../components/SettingsSheet';
import { TeleprompterStage } from '../components/TeleprompterStage';
import { Toast, type ToastData, type ToastTone } from '../components/Toast';
import { TopBar } from '../components/TopBar';
import {
  getAvailableQualityPresets,
  resolveQualityPreset,
  type QualityId,
  type QualityPreset,
} from '../engine/quality';
import { clampOverlayOpacity, overlayPalette } from '../engine/overlayAppearance';
import { isRecordingLocked } from '../engine/recordingMachine';
import { clamp, clampFontSize, clampWpm, countWords } from '../engine/scrollEngine';
import { useAppIsActive } from '../hooks/useAppIsActive';
import { useCameraVideoOutput } from '../hooks/useCameraVideoOutput';
import { remoteKeysSupported } from '../../modules/remote-keys';
import { useDrive } from '../hooks/useDrive';
import { useReels } from '../hooks/useReels';
import { useRemoteControl } from '../hooks/useRemoteControl';
import { useSettings } from '../hooks/useSettings';
import { useVideoRecording, VIDEO_PAUSE_SUPPORTED } from '../hooks/useVideoRecording';
import {
  GALLERY_ALBUM_NAME,
  openRecordingInGallery,
  type GallerySaveResult,
} from '../services/gallery';
import { readScrollDiagnosticsNow, updateScrollDiagnostics } from '../services/scrollDiagnostics';
import type { HoldMode } from '../services/settingsStorage';
import { colors, radii, spacing } from '../theme';
import { hapticSelection, hapticSuccess } from '../utils/haptics';
import { ReelsPage } from './ReelsPage';

const TOAST_VISIBLE_MS = 3200;
const DEVICE_WAIT_MS = 6000;
/**
 * Gap (px) between the top edge of the screen and the script card. The status
 * bar is hidden on this screen, so the card sits just below the edge, as close
 * to the front camera as it can get.
 */
const STAGE_TOP_GAP = 2;
/**
 * With nothing happening for this long (no touch, remote press, take or
 * practice), the camera sleeps and the screen may lock: an idle camera on a
 * tripod is the biggest drain on battery and the main source of heat.
 */
export const CAMERA_IDLE_SLEEP_MS = 3 * 60 * 1000;
/** Away from the app for this long, and the chosen folder is let go. */
export const FOLDER_FORGET_MS = 30 * 60 * 1000;
/** An extra remote click this soon after stopping is not "start the next take". */
const REMOTE_STOP_GRACE_MS = 1000;
/** After a take stopped with the remote, a hold marks it as best for this long. */
export const BEST_ASK_MS = 5000;
const BEST_DONE_MS = 2000;

type CameraFacing = 'front' | 'back';

/**
 * Root screen: owns camera permissions, the active camera and quality preset,
 * the teleprompter scroll, and the recording lifecycle, then composes the
 * overlay UI on top of the full-screen camera preview.
 */
/** Keeps the screen on while mounted (the camera screen, unless asleep). */
function KeepScreenOn() {
  // The cleanup runs as the app closes, when Android may already have no activity;
  // without this the release call rejects with "current activity is no longer available".
  useKeepAwake(undefined, { suppressDeactivateWarnings: true });
  return null;
}

export function TeleprompterScreen() {
  const insets = useSafeAreaInsets();
  // Bottom of the quality / settings row under the script card (stage px).
  const [footerBottom, setFooterBottom] = useState<number | null>(null);
  const appIsActive = useAppIsActive();

  const { settings, hydrated, updateSettings, saveSettingsNow } = useSettings();

  // Flush any pending settings write when the app leaves the foreground, so a
  // speed or size change made just before closing the app is never lost.
  useEffect(() => {
    if (!appIsActive) void saveSettingsNow();
  }, [appIsActive, saveSettingsNow]);

  // ------------------------------------------------------------------ permissions
  const cameraPermission = useCameraPermission();
  const microphonePermission = useMicrophonePermission();
  const cameraGranted = cameraPermission.hasPermission;
  const cameraCanRequest = cameraPermission.canRequestPermission;
  const requestCameraPermission = cameraPermission.requestPermission;
  const micGranted = microphonePermission.hasPermission;
  const micCanRequest = microphonePermission.canRequestPermission;
  const requestMicPermission = microphonePermission.requestPermission;

  const openSettings = useCallback(() => {
    void Promise.resolve(Linking.openSettings()).catch(() => {});
  }, []);

  // Ask for the camera automatically on first launch, once per prompt.
  const cameraRequestInFlight = useRef(false);
  const askForCamera = useCallback(() => {
    if (!cameraCanRequest || cameraRequestInFlight.current) return;
    cameraRequestInFlight.current = true;
    void requestCameraPermission()
      .catch(() => false)
      .finally(() => {
        cameraRequestInFlight.current = false;
      });
  }, [cameraCanRequest, requestCameraPermission]);

  useEffect(() => {
    if (!cameraGranted && cameraCanRequest) askForCamera();
  }, [cameraGranted, cameraCanRequest, askForCamera]);

  // Ask for the microphone as soon as the camera is available, so recordings
  // capture audio. Denying it only affects audio, never recording itself.
  const micRequestInFlight = useRef(false);
  useEffect(() => {
    if (!cameraGranted || micGranted || !micCanRequest || micRequestInFlight.current) return;
    micRequestInFlight.current = true;
    void requestMicPermission()
      .catch(() => false)
      .finally(() => {
        micRequestInFlight.current = false;
      });
  }, [cameraGranted, micGranted, micCanRequest, requestMicPermission]);

  const micMissing = cameraGranted && !micGranted && !micCanRequest;

  // ------------------------------------------------------------------ camera + quality
  const frontDevice = useCameraDevice('front');
  const backDevice = useCameraDevice('back');
  const [facing, setFacing] = useState<CameraFacing>('front');

  const preferredDevice = facing === 'front' ? frontDevice : backDevice;
  const fallbackDevice = facing === 'front' ? backDevice : frontDevice;
  const device = preferredDevice ?? fallbackDevice;
  const canFlip = frontDevice != null && backDevice != null;

  const availablePresets = useMemo(() => getAvailableQualityPresets(device), [device]);
  const resolvedPreset = useMemo(
    () => resolveQualityPreset(settings.qualityId, availablePresets),
    [settings.qualityId, availablePresets],
  );
  // The preset is frozen for the length of a take: flipping cameras
  // mid-take must not recreate the video output (that would end the file).
  const [takePreset, setTakePreset] = useState<QualityPreset | null>(null);
  const preset = takePreset ?? resolvedPreset;
  const videoOutput = useCameraVideoOutput(preset, micGranted);

  // The other camera, and whether it can keep recording at the take's
  // quality; only then is the flip button offered during a take.
  const otherDevice = facing === 'front' ? backDevice : frontDevice;
  const otherSupportsPreset = useMemo(
    () => getAvailableQualityPresets(otherDevice).some((candidate) => candidate.id === preset.id),
    [otherDevice, preset.id],
  );

  // Surface a clear message if the device list never produces a camera.
  const [deviceWaitExpired, setDeviceWaitExpired] = useState(false);
  useEffect(() => {
    if (device || !cameraGranted) {
      // Reset the timeout flag once a camera is available (or access is gone)
      // so a later wait starts fresh.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setDeviceWaitExpired(false);
      return;
    }
    const timer = setTimeout(() => setDeviceWaitExpired(true), DEVICE_WAIT_MS);
    return () => clearTimeout(timer);
  }, [device, cameraGranted]);

  // ------------------------------------------------------------------ toasts
  const [toast, setToast] = useState<ToastData | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toastIdRef = useRef(0);

  const showToast = useCallback((message: string, tone: ToastTone) => {
    toastIdRef.current += 1;
    setToast({ id: toastIdRef.current, message, tone });
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, TOAST_VISIBLE_MS);
  }, []);

  useEffect(
    () => () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    },
    [],
  );

  // ------------------------------------------------------------------ recording
  // The remote was pressed while the last take was still being saved: the next
  // one starts as soon as that is done.
  const [nextTakeQueued, setNextTakeQueued] = useState(false);
  const reels = useReels();
  const { addTake, setTakeBest, selectReel } = reels;
  // The take that was just saved, offered as a best take until the next one.
  const [lastTakeId, setLastTakeId] = useState<string | null>(null);
  // "Good take? Hold the remote", and the confirmation that follows.
  const [bestPopup, setBestPopup] = useState<{ assetId: string; phase: 'ask' | 'done' } | null>(
    null,
  );
  const stoppedByRemoteRef = useRef(false);
  // The remote was held before the take was even saved.
  const bestWhenSavedRef = useRef(false);
  const handleSaved = useCallback(
    (result: GallerySaveResult) => {
      if (result.assetId) {
        updateSettings({ lastRecordingId: result.assetId });
        void saveSettingsNow();
        addTake(result.assetId);
        setLastTakeId(result.assetId);
        const best = bestWhenSavedRef.current;
        if (best) {
          setTakeBest(result.assetId, true);
          hapticSuccess();
        }
        // No question when the next take is about to start.
        if (!nextTakeQueued && (best || stoppedByRemoteRef.current)) {
          setBestPopup({ assetId: result.assetId, phase: best ? 'done' : 'ask' });
          // The popup says that the take was saved.
          setToast(null);
          return;
        }
        if (best) {
          showToast('Saved to best takes', 'success');
          return;
        }
      }
      showToast(
        result.addedToAlbum ? `Saved to ${GALLERY_ALBUM_NAME}` : 'Saved to Gallery',
        'success',
      );
    },
    [showToast, updateSettings, saveSettingsNow, addTake, setTakeBest, nextTakeQueued],
  );
  const handleTakesDeleted = useCallback(
    (assetIds: string[]) => {
      // The last-recording button must not point at a video that is gone.
      if (!settings.lastRecordingId || !assetIds.includes(settings.lastRecordingId)) return;
      updateSettings({ lastRecordingId: null });
      void saveSettingsNow();
    },
    [settings.lastRecordingId, updateSettings, saveSettingsNow],
  );
  const handleOpenLastRecording = useCallback(() => {
    void openRecordingInGallery(settings.lastRecordingId).then((opened) => {
      if (!opened) showToast('Could not open the gallery', 'error');
    });
  }, [settings.lastRecordingId, showToast]);
  const handleRecordingError = useCallback(
    (message: string) => {
      // Let the problem be seen instead of counting down to another take.
      setNextTakeQueued(false);
      showToast(message, 'error');
    },
    [showToast],
  );
  const handleCameraError = useCallback(
    (error: Error) => {
      console.warn('[camera]', error);
      showToast('Camera error. Try switching cameras or restarting the app.', 'error');
    },
    [showToast],
  );

  const { status, countdown, startedAt, start, stop, restart, discard, cancel, setVideoPaused, videoPaused } =
    useVideoRecording(videoOutput, {
      onSaved: handleSaved,
      onError: handleRecordingError,
    });
  const isRecording = status === 'recording';
  // Uploads rest from the countdown until the take is saved.
  const drive = useDrive(reels.state, status !== 'idle', appIsActive);
  const locked = isRecordingLocked(status);
  const canFlipNow = canFlip && (!locked || (isRecording && otherSupportsPreset));

  // The persistent recorder (needed to flip mid-take) keeps recording when
  // the camera is released, so leaving the app ends the take explicitly and
  // saves what was recorded; a countdown in progress is cancelled.
  useEffect(() => {
    if (appIsActive) return;
    if (status === 'recording') stop();
    else if (status === 'countdown') cancel();
  }, [appIsActive, status, stop, cancel]);

  // Once a new take is running, the one before it is no longer on offer.
  useEffect(() => {
    if (status !== 'recording') return;
    stoppedByRemoteRef.current = false;
    bestWhenSavedRef.current = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLastTakeId(null);
  }, [status]);
  // Starting another take is an answer too; cancelling it must not ask again.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (status === 'countdown') setBestPopup(null);
  }, [status]);
  useEffect(() => {
    if (!bestPopup) return;
    const timer = setTimeout(
      () => setBestPopup(null),
      bestPopup.phase === 'ask' ? BEST_ASK_MS : BEST_DONE_MS,
    );
    return () => clearTimeout(timer);
  }, [bestPopup]);
  // Coming back after a long break counts as opening the app again: the folder
  // has to be chosen anew. A short trip (gallery, Google Drive) keeps it.
  const leftAtRef = useRef<number | null>(null);
  const forgetFolderRef = useRef(false);
  useEffect(() => {
    if (!appIsActive) {
      leftAtRef.current ??= Date.now();
      return;
    }
    const leftAt = leftAtRef.current;
    leftAtRef.current = null;
    if (leftAt !== null && Date.now() - leftAt >= FOLDER_FORGET_MS) forgetFolderRef.current = true;
    // A take still being saved goes into its folder first.
    if (!forgetFolderRef.current || status !== 'idle') return;
    forgetFolderRef.current = false;
    selectReel(null);
  }, [appIsActive, status, selectReel]);
  const currentReel =
    reels.state.reels.find((reel) => reel.id === reels.state.currentReelId) ?? null;
  const lastTake = reels.state.takes.find((take) => take.assetId === lastTakeId) ?? null;
  const handleToggleBest = useCallback(() => {
    if (!lastTake) return;
    setTakeBest(lastTake.assetId, !lastTake.best);
    hapticSelection();
    showToast(
      lastTake.best ? 'Removed from best takes' : 'Added to best takes',
      lastTake.best ? 'info' : 'success',
    );
  }, [lastTake, setTakeBest, showToast]);

  // Release the frozen take preset once the take is fully over.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (status === 'idle') setTakePreset(null);
  }, [status]);
  const hasScript = countWords(settings.script) > 0;

  // ------------------------------------------------------------------ teleprompter scroll
  // The ScriptOverlay owns the scroll offset and measurements so only it
  // re-renders on each tick; the screen just mirrors the end-of-script flag.
  const [reachedEnd, setReachedEnd] = useState(false);

  const [isHolding, setIsHolding] = useState(false);
  const handleHoldChange = useCallback((holding: boolean) => {
    setIsHolding(holding);
  }, []);

  // Tap-to-pause from the overlay button: stays paused until tapped again.
  // Works alongside the hold gesture; either one freezes the scroll.
  const [scriptPaused, setScriptPaused] = useState(false);
  // Practice: outside a take the same button scrolls the script without
  // recording, so a read-through can be rehearsed.
  const [practicing, setPracticing] = useState(false);
  const handleTogglePause = useCallback(() => {
    if (status === 'recording') setScriptPaused((current) => !current);
    else if (status === 'idle') setPracticing((current) => !current);
    else return;
    hapticSelection();
  }, [status]);

  // Practice ends when a take begins; the take starts from the checkpoint.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (status !== 'idle') setPracticing(false);
  }, [status]);

  // A pause toggled in one take must never carry over into the next one.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (status === 'idle') setScriptPaused(false);
  }, [status]);

  const handleScrollFinished = useCallback(() => {
    if (status === 'recording') showToast('End of script — still recording', 'info');
    // A practice run that reaches the last line stops; play starts it over.
    else setPracticing(false);
  }, [showToast, status]);

  // The hold gesture can be reversed in Settings: by default holding stops
  // the script; in "hold to scroll" mode the script only moves while held.
  // After the last line has scrolled past there is nothing left to hold for,
  // so "hold to scroll" no longer counts letting go as a pause (the closing
  // words keep recording and the end-of-script badge shows).
  // In "hold to scroll" mode a remote hold stands in for a finger on the
  // screen (the phone is usually out of reach): the script scrolls until the
  // remote is held again.
  const [remoteScrolling, setRemoteScrolling] = useState(false);
  const holdToScroll = settings.holdMode === 'holdToScroll';
  const holdStopsScript = holdToScroll
    ? !(isHolding || remoteScrolling) && !reachedEnd
    : isHolding;
  // Holding pauses a practice run the same way it pauses a take.
  const paused = isRecording
    ? holdStopsScript || scriptPaused
    : practicing && status === 'idle' && holdStopsScript;

  // Optionally pause the video file together with the script, so the take
  // leaves out the stopped parts. Resumes when the script resumes.
  const pauseVideo = isRecording && paused && settings.pauseVideoWithScript;
  useEffect(() => {
    setVideoPaused(pauseVideo);
  }, [pauseVideo, setVideoPaused]);

  useEffect(() => {
    updateScrollDiagnostics({ status, holding: isHolding, paused });
  }, [status, isHolding, paused]);

  // ------------------------------------------------------------------ sheets
  const [scriptOpen, setScriptOpen] = useState(false);
  const [fontSizeOpen, setFontSizeOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const openSettingsSheet = useCallback(() => setSettingsOpen(true), []);
  const closeSettingsSheet = useCallback(() => setSettingsOpen(false), []);
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false);
  const openScript = useCallback(() => setScriptOpen(true), []);
  const closeScript = useCallback(() => setScriptOpen(false), []);
  const openFontSize = useCallback(() => setFontSizeOpen(true), []);
  const closeFontSize = useCallback(() => setFontSizeOpen(false), []);
  const openDiagnostics = useCallback(() => {
    // One line per explicit diagnostic open, so an automated device run or a
    // logcat capture can read the numbers without relying on screenshots.
    console.warn(`[scroll-diag] ${JSON.stringify(readScrollDiagnosticsNow())}`);
    setDiagnosticsOpen(true);
  }, []);
  const closeDiagnostics = useCallback(() => setDiagnosticsOpen(false), []);
  const [reelsOpen, setReelsOpen] = useState(false);
  const openReels = useCallback(() => {
    setPracticing(false);
    setReelsOpen(true);
  }, []);
  const closeReels = useCallback(() => setReelsOpen(false), []);
  const handleRecordIn = useCallback(
    (reelName: string) => {
      setReelsOpen(false);
      showToast(`New takes go into ${reelName}`, 'info');
    },
    [showToast],
  );

  const handleClearFolder = useCallback(() => {
    selectReel(null);
    hapticSelection();
    showToast('No folder: new takes go into “Not in a folder”', 'info');
  }, [selectReel, showToast]);

  // ------------------------------------------------------------------ handlers
  // −/+ steps read the newest value (a held button repeats faster than a
  // render can be relied on); the debounce saves them, and the release of
  // the button commits straight to storage.
  const handleWpmStep = useCallback(
    (delta: number) => updateSettings((current) => ({ wpm: clampWpm(current.wpm + delta) })),
    [updateSettings],
  );
  const handleFontStep = useCallback(
    (delta: number) =>
      updateSettings((current) => ({ fontSize: clampFontSize(current.fontSize + delta) })),
    [updateSettings],
  );
  const handleSettingsCommit = useCallback(() => {
    void saveSettingsNow();
  }, [saveSettingsNow]);
  const handleOverlayPositionChange = useCallback(
    (overlayPosition: number) => updateSettings({ overlayPosition: clamp(overlayPosition, 0, 1) }),
    [updateSettings],
  );
  const handleOverlaySizeChange = useCallback(
    (overlaySize: number, overlayPosition: number) =>
      updateSettings({
        overlaySize: clampOverlaySize(overlaySize),
        overlayPosition: clamp(overlayPosition, 0, 1),
      }),
    [updateSettings],
  );
  const handleSaveScript = useCallback(
    (script: string) => {
      // The checkpoint stays on the same words; it goes if they were removed.
      const checkpoint = remapCheckpoint(settings.script, script, settings.checkpoint);
      // 0: its line now opens the script, which is simply the top.
      updateSettings({ script, checkpoint: checkpoint === 0 ? null : checkpoint });
      setScriptOpen(false);
      if (settings.checkpoint !== null && checkpoint === null && script.trim().length > 0) {
        showToast('Checkpoint removed — its line is gone', 'info');
      }
    },
    [updateSettings, settings.script, settings.checkpoint, showToast],
  );
  const handleCheckpointPress = useCallback(
    (checkpoint: number | null) => {
      if (checkpoint === 0) {
        showToast('Scroll to the line to start from, then tap the flag', 'info');
        return;
      }
      updateSettings({ checkpoint });
      void saveSettingsNow();
      hapticSelection();
      if (checkpoint === null) showToast('Checkpoint removed — starting from the top', 'info');
      else if (isRecording) showToast('Checkpoint set — the next take starts here', 'info');
      else showToast('Checkpoint set — recording starts here', 'info');
    },
    [updateSettings, saveSettingsNow, isRecording, showToast],
  );
  const handleSelectQuality = useCallback(
    (qualityId: QualityId) => {
      updateSettings({ qualityId });
      hapticSelection();
    },
    [updateSettings],
  );
  const handleHoldModeChange = useCallback(
    (holdMode: HoldMode) => {
      updateSettings({ holdMode });
      void saveSettingsNow();
      hapticSelection();
    },
    [updateSettings, saveSettingsNow],
  );
  const handlePauseVideoChange = useCallback(
    (pauseVideoWithScript: boolean) => {
      updateSettings({ pauseVideoWithScript });
      void saveSettingsNow();
      hapticSelection();
    },
    [updateSettings, saveSettingsNow],
  );
  const handleCenterGuideChange = useCallback(
    (showCenterGuide: boolean) => {
      updateSettings({ showCenterGuide });
      void saveSettingsNow();
      hapticSelection();
    },
    [updateSettings, saveSettingsNow],
  );
  const handleFlipSavedVideoChange = useCallback(
    (flipSavedVideo: boolean) => {
      updateSettings({ flipSavedVideo });
      void saveSettingsNow();
      hapticSelection();
    },
    [updateSettings, saveSettingsNow],
  );
  const handleLevelLineChange = useCallback(
    (showLevelLine: boolean) => {
      updateSettings({ showLevelLine });
      void saveSettingsNow();
      hapticSelection();
    },
    [updateSettings, saveSettingsNow],
  );
  const handleOverlayColorChange = useCallback(
    (overlayColor: string) => {
      updateSettings({ overlayColor });
      void saveSettingsNow();
      hapticSelection();
    },
    [updateSettings, saveSettingsNow],
  );
  const handleTextColorChange = useCallback(
    (textColor: string) => {
      updateSettings({ textColor });
      void saveSettingsNow();
      hapticSelection();
    },
    [updateSettings, saveSettingsNow],
  );
  const handleBrightnessStep = useCallback(
    (delta: number) =>
      updateSettings((current) => ({
        brightness: clampBrightness(current.brightness + delta),
      })),
    [updateSettings],
  );
  const handleZoomStep = useCallback(
    (delta: number) =>
      updateSettings((current) => ({
        zoom: clampZoom(current.zoom + delta),
      })),
    [updateSettings],
  );
  const handleOverlayOpacityStep = useCallback(
    (delta: number) =>
      updateSettings((current) => ({
        overlayOpacity: clampOverlayOpacity(current.overlayOpacity + delta),
      })),
    [updateSettings],
  );
  const overlayColors = useMemo(
    () => overlayPalette(settings.overlayColor, settings.overlayOpacity, settings.textColor),
    [settings.overlayColor, settings.overlayOpacity, settings.textColor],
  );
  const handleFlipCamera = useCallback(() => {
    if (!canFlipNow) return;
    setFacing((current) => (current === 'front' ? 'back' : 'front'));
    hapticSelection();
  }, [canFlipNow]);
  const handleRecordPress = useCallback(() => {
    if (status === 'recording') {
      stop();
    } else if (status === 'idle') {
      // A stale hold flag from an earlier idle touch must never pause a new take.
      setIsHolding(false);
      setScriptPaused(false);
      setPracticing(false);
      setTakePreset(resolvedPreset);
      start();
    }
  }, [status, start, stop, resolvedPreset]);

  // Throws the take away (never saved) and counts down to a new one from the
  // checkpoint (or the first line), keeping the same quality.
  const handleRestartPress = useCallback(() => {
    if (status !== 'recording') return;
    setIsHolding(false);
    setScriptPaused(false);
    restart();
    showToast('Take discarded — starting again', 'info');
  }, [status, restart, showToast]);

  // Throws the take away (never saved) and leaves it at that.
  const handleDiscard = useCallback(() => {
    if (status !== 'recording') return;
    setIsHolding(false);
    setScriptPaused(false);
    discard();
    showToast('Recording deleted — not saved', 'info');
  }, [status, discard, showToast]);

  // ------------------------------------------------------------------ Bluetooth remote
  // A shutter remote (or the volume buttons): press = record / stop (cancels
  // a countdown); hold = stop / resume the script, or practice when idle; keep
  // holding = throw the take away and start again; and longer still = throw it
  // away and stop there. Right after a take it stopped, a hold marks that take
  // as best and a press only closes the question. A short message confirms each action, since the phone
  // may be out of reach.
  const remoteStopAtRef = useRef(Number.NEGATIVE_INFINITY);
  const anySheetOpen = scriptOpen || fontSizeOpen || settingsOpen || diagnosticsOpen || reelsOpen;
  const shownPopup =
    bestPopup &&
    status === 'idle' &&
    !nextTakeQueued &&
    !practicing &&
    !anySheetOpen &&
    lastTake?.assetId === bestPopup.assetId &&
    lastTake.best === (bestPopup.phase === 'done')
      ? bestPopup
      : null;
  const askedNow = shownPopup?.phase === 'ask' ? shownPopup.assetId : null;
  // The question on screen when the button went down is the one it answers,
  // also when its time runs out before the hold counts.
  const askedAtDownRef = useRef<string | null>(null);
  const onRemoteDown = useCallback(() => {
    askedAtDownRef.current = askedNow;
  }, [askedNow]);
  const handleRemotePress = useCallback(() => {
    if (status === 'recording') {
      remoteStopAtRef.current = Date.now();
      stoppedByRemoteRef.current = true;
      handleRecordPress();
    } else if (status === 'idle') {
      // Saving can finish at once; a second click just after the stop is not
      // meant as a new take.
      if (Date.now() - remoteStopAtRef.current < REMOTE_STOP_GRACE_MS) return;
      // The click answers "Good take?" with no; the next one records.
      if (askedAtDownRef.current ?? askedNow) setBestPopup(null);
      else handleRecordPress();
    } else if (status === 'countdown' || status === 'starting') cancel();
    else if (status === 'stopping' || status === 'saving') {
      if (Date.now() - remoteStopAtRef.current < REMOTE_STOP_GRACE_MS) return;
      setNextTakeQueued(true);
      showToast('Saving — the next take starts right after', 'info');
    }
  }, [status, askedNow, handleRecordPress, cancel, showToast]);
  useEffect(() => {
    if (!nextTakeQueued) return;
    if (!appIsActive) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setNextTakeQueued(false);
    } else if (status === 'idle') {
      setNextTakeQueued(false);
      handleRecordPress();
    }
  }, [nextTakeQueued, appIsActive, status, handleRecordPress]);
  const handleRemoteHold = useCallback(() => {
    const askedTakeId = status === 'idle' ? (askedAtDownRef.current ?? askedNow) : null;
    if (status === 'recording') {
      if (holdToScroll) {
        // Stands in for holding the screen: scroll until held again.
        const next = !remoteScrolling;
        setRemoteScrolling(next);
        // The tap-to-pause button would keep it stopped; clear it on resume.
        if (next) setScriptPaused(false);
        showToast(
          next
            ? 'Script scrolling — keep holding to restart'
            : 'Script stopped — keep holding to restart',
          'info',
        );
      } else {
        showToast(
          scriptPaused
            ? 'Script resumed — keep holding to restart'
            : 'Script stopped — keep holding to restart',
          'info',
        );
        handleTogglePause();
      }
      hapticSelection();
    } else if (askedTakeId) {
      setTakeBest(askedTakeId, true);
      hapticSuccess();
      setBestPopup({ assetId: askedTakeId, phase: 'done' });
    } else if ((status === 'stopping' || status === 'saving') && stoppedByRemoteRef.current) {
      bestWhenSavedRef.current = true;
      hapticSelection();
      showToast('Saving as a best take', 'info');
    } else if (status === 'idle' && hasScript) {
      const next = !practicing;
      if (holdToScroll) setRemoteScrolling(next);
      showToast(next ? 'Practice started — not recording' : 'Practice stopped', 'info');
      handleTogglePause();
    } else {
      // Nothing to hold for here: a slow press is still a press.
      handleRemotePress();
    }
  }, [
    status,
    askedNow,
    setTakeBest,
    holdToScroll,
    remoteScrolling,
    scriptPaused,
    practicing,
    hasScript,
    handleTogglePause,
    handleRemotePress,
    showToast,
  ]);
  // A remote-started scroll never carries into another take or practice run.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setRemoteScrolling(false);
  }, [status, holdToScroll]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (!practicing && status === 'idle') setRemoteScrolling(false);
  }, [practicing, status]);

  // ------------------------------------------------------------------ camera sleep
  const [cameraSleeping, setCameraSleeping] = useState(false);
  // Only counts on the live camera screen itself: never while the app is in
  // the background (gallery, system settings) or on the permission screens,
  // so you never come back to a camera that is already asleep.
  const canSleep =
    appIsActive &&
    hydrated &&
    cameraGranted &&
    device != null &&
    status === 'idle' &&
    !practicing &&
    !anySheetOpen;
  const canSleepRef = useRef(canSleep);
  const sleepTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Restart the idle countdown. Refs only: called on every touch, so it must
  // not re-render the screen.
  const noteActivity = useCallback(() => {
    if (sleepTimerRef.current !== null) clearTimeout(sleepTimerRef.current);
    sleepTimerRef.current = null;
    if (!canSleepRef.current) return;
    sleepTimerRef.current = setTimeout(() => {
      sleepTimerRef.current = null;
      if (canSleepRef.current) setCameraSleeping(true);
    }, CAMERA_IDLE_SLEEP_MS);
  }, []);
  const wakeCamera = useCallback(() => {
    setCameraSleeping(false);
    noteActivity();
  }, [noteActivity]);
  useEffect(() => {
    canSleepRef.current = canSleep;
    noteActivity();
  }, [canSleep, noteActivity]);
  useEffect(
    () => () => {
      if (sleepTimerRef.current !== null) clearTimeout(sleepTimerRef.current);
    },
    [],
  );
  // A press while the camera sleeps wakes it and starts the take: the
  // countdown gives the camera time to come back. A hold only wakes it.
  const onRemotePress = useCallback(() => {
    if (cameraSleeping) wakeCamera();
    else noteActivity();
    handleRemotePress();
  }, [cameraSleeping, wakeCamera, noteActivity, handleRemotePress]);
  // Only a hold that began in this take may throw it away, never one that
  // was already down when the recording started.
  const holdInTakeRef = useRef(false);
  // The remote's long hold restarted the take: the countdown says how to stop
  // there instead of recording again.
  const [remoteRestarted, setRemoteRestarted] = useState(false);
  if (remoteRestarted && (status === 'idle' || status === 'recording')) setRemoteRestarted(false);
  const restartedByHoldRef = useRef(false);
  const onRemoteLongHold = useCallback(() => {
    if (!holdInTakeRef.current || status !== 'recording') return;
    holdInTakeRef.current = false;
    restartedByHoldRef.current = true;
    handleRestartPress();
    setRemoteRestarted(true);
  }, [status, handleRestartPress]);
  // Still held: the take is already thrown away, so only the new one has to be
  // called off, normally while it is still counting down.
  const onRemoteDeleteHold = useCallback(() => {
    if (!restartedByHoldRef.current) return;
    restartedByHoldRef.current = false;
    if (status === 'countdown' || status === 'starting') {
      cancel();
      showToast('Recording deleted — not saved', 'info');
    } else {
      handleDiscard();
    }
  }, [status, cancel, showToast, handleDiscard]);
  const onRemoteHold = useCallback(() => {
    holdInTakeRef.current = status === 'recording';
    restartedByHoldRef.current = false;
    if (cameraSleeping) return wakeCamera();
    noteActivity();
    handleRemoteHold();
  }, [status, cameraSleeping, wakeCamera, noteActivity, handleRemoteHold]);
  useRemoteControl({
    // Only on the camera screen itself: never on the permission or
    // "no camera" screens, where a press must not start a take.
    enabled:
      hydrated &&
      cameraGranted &&
      device != null &&
      settings.remoteControl &&
      appIsActive &&
      !anySheetOpen,
    onDown: onRemoteDown,
    onPress: onRemotePress,
    onHold: onRemoteHold,
    onLongHold: onRemoteLongHold,
    onDeleteHold: onRemoteDeleteHold,
  });
  const handleRemoteControlChange = useCallback(
    (remoteControl: boolean) => {
      updateSettings({ remoteControl });
      void saveSettingsNow();
      hapticSelection();
    },
    [updateSettings, saveSettingsNow],
  );

  // ------------------------------------------------------------------ render states
  if (!hydrated) {
    return (
      <View style={styles.centered} testID="app-loading">
        <ActivityIndicator color={colors.text} />
      </View>
    );
  }

  if (!cameraGranted) {
    return (
      <PermissionScreen
        canRequest={cameraCanRequest}
        onRequest={askForCamera}
        onOpenSettings={openSettings}
      />
    );
  }

  if (!device) {
    if (!deviceWaitExpired) {
      return (
        <View
          testID="camera-loading"
          style={[styles.centered, { paddingTop: insets.top, paddingBottom: insets.bottom }]}
        >
          <ActivityIndicator color={colors.text} />
          <Text style={styles.loadingText}>Preparing camera…</Text>
        </View>
      );
    }
    return (
      <View
        testID="camera-unavailable"
        style={[
          styles.centered,
          styles.unavailable,
          { paddingTop: insets.top + spacing.xl, paddingBottom: insets.bottom + spacing.xl },
        ]}
      >
        <Ionicons name="videocam-off-outline" size={40} color={colors.textSecondary} />
        <Text style={styles.unavailableTitle}>No camera available</Text>
        <Text style={styles.unavailableBody}>
          Close any other app that may be using the camera, then try again. If this keeps happening,
          check camera access in Settings.
        </Text>
        <Pressable
          onPress={openSettings}
          accessibilityRole="button"
          style={({ pressed }) => [styles.unavailableButton, pressed && styles.pressed]}
        >
          <Text style={styles.unavailableButtonLabel}>Open Settings</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <View style={styles.root} onTouchStart={noteActivity} testID="camera-sleep-touch-root">
      {cameraSleeping || reelsOpen ? null : <KeepScreenOn />}
      <CameraStage
        device={device}
        videoOutput={videoOutput}
        fps={preset.fps}
        // Off while asleep, and behind My Reels and the script editor (they hide the preview).
        isActive={
          appIsActive && !cameraSleeping && !((scriptOpen || reelsOpen) && status === 'idle')
        }
        brightness={settings.brightness}
        zoom={settings.zoom}
        lowNoise={preset.id !== '4k30'}
        flipSavedVideo={settings.flipSavedVideo}
        onError={handleCameraError}
      />

      {/* Hidden so the script card can reach the top edge, by the lens. */}
      <StatusBar hidden />

      {settings.showCenterGuide || settings.showLevelLine ? (
        <CenterGuide
          showFace={settings.showCenterGuide}
          showLevel={settings.showLevelLine}
          levelActive={appIsActive && !cameraSleeping && !reelsOpen}
        />
      ) : null}

      {appIsActive ? <HoldLayer onHoldChange={handleHoldChange} /> : null}

      <View
        pointerEvents="box-none"
        style={[
          styles.ui,
          { paddingTop: STAGE_TOP_GAP, paddingBottom: Math.max(insets.bottom, 10) },
        ]}
      >
        <TeleprompterStage
          script={settings.script}
          fontSize={settings.fontSize}
          wpm={settings.wpm}
          position={settings.overlayPosition}
          onPositionChange={handleOverlayPositionChange}
          size={settings.overlaySize}
          onSizeChange={handleOverlaySizeChange}
          dragEnabled={!locked}
          paused={paused}
          scriptPaused={scriptPaused}
          onTogglePause={handleTogglePause}
          recording={isRecording}
          practicing={practicing}
          showPlayButton={status === 'idle' || isRecording}
          preparing={status === 'countdown' || status === 'starting'}
          onReachedEndChange={setReachedEnd}
          onScrollFinished={handleScrollFinished}
          checkpoint={settings.checkpoint}
          onCheckpointPress={handleCheckpointPress}
          palette={overlayColors}
          onHoldChange={handleHoldChange}
          onFooterBottomChange={setFooterBottom}
          footer={
            // The status chip sits under the script card so the script
            // itself can be right under the camera lens.
            <TopBar
              status={status}
              startedAt={startedAt}
              paused={paused}
              videoPaused={videoPaused}
              reachedEnd={reachedEnd}
              onOpenDiagnostics={openDiagnostics}
            />
          }
        />

        <ControlBar
          wpm={settings.wpm}
          onWpmStep={handleWpmStep}
          onSettingsCommit={handleSettingsCommit}
          fontSize={settings.fontSize}
          onOpenFontSize={openFontSize}
          onFontStep={handleFontStep}
          onOpenScript={openScript}
          status={status}
          paused={paused}
          scriptPaused={scriptPaused}
          holdMode={settings.holdMode}
          videoPaused={videoPaused}
          reachedEnd={reachedEnd}
          belowRecord={
            <FolderButton
              name={currentReel?.name ?? null}
              onPress={openReels}
              onClear={handleClearFolder}
            />
          }
          corner={
            lastTake ? <BestTakeButton best={lastTake.best} onPress={handleToggleBest} /> : null
          }
          recordDisabled={!appIsActive}
          onRecordPress={handleRecordPress}
          onRestartPress={handleRestartPress}
          onDiscard={handleDiscard}
          onOpenSettings={openSettingsSheet}
          micPermissionMissing={micMissing}
          onEnableMic={openSettings}
          lastRecordingId={settings.lastRecordingId}
          onOpenLastRecording={handleOpenLastRecording}
          canFlip={canFlipNow}
          onFlipCamera={handleFlipCamera}
        />
      </View>

      {shownPopup ? <BestTakePopup phase={shownPopup.phase} askMs={BEST_ASK_MS} /> : null}

      <Toast
        toast={toast}
        // Just under the quality / settings row, so a toast never covers
        // the script card at the top.
        topOffset={
          footerBottom === null ? insets.top + 56 : STAGE_TOP_GAP + footerBottom + 8
        }
      />

      <CountdownOverlay
        status={status}
        countdown={countdown}
        onCancel={cancel}
        hint={
          remoteRestarted
            ? 'Keep holding to only delete, or press once to cancel'
            : undefined
        }
      />

      <ScriptEditorModal
        visible={scriptOpen}
        script={settings.script}
        wpm={settings.wpm}
        onClose={closeScript}
        onSave={handleSaveScript}
      />
      <FontSizeSheet
        visible={fontSizeOpen}
        fontSize={settings.fontSize}
        onStep={handleFontStep}
        onCommit={handleSettingsCommit}
        onClose={closeFontSize}
      />
      <SettingsSheet
        visible={settingsOpen}
        holdMode={settings.holdMode}
        pauseVideoWithScript={settings.pauseVideoWithScript}
        videoPauseSupported={VIDEO_PAUSE_SUPPORTED}
        onHoldModeChange={handleHoldModeChange}
        onPauseVideoChange={handlePauseVideoChange}
        overlayColor={settings.overlayColor}
        overlayOpacity={settings.overlayOpacity}
        textColor={settings.textColor}
        onOverlayColorChange={handleOverlayColorChange}
        onOverlayOpacityStep={handleOverlayOpacityStep}
        onTextColorChange={handleTextColorChange}
        onAppearanceCommit={handleSettingsCommit}
        showCenterGuide={settings.showCenterGuide}
        onCenterGuideChange={handleCenterGuideChange}
        showLevelLine={settings.showLevelLine}
        onLevelLineChange={handleLevelLineChange}
        flipSavedVideo={settings.flipSavedVideo}
        onFlipSavedVideoChange={handleFlipSavedVideoChange}
        remoteControl={settings.remoteControl}
        onRemoteControlChange={remoteKeysSupported ? handleRemoteControlChange : undefined}
        brightness={settings.brightness}
        onBrightnessStep={handleBrightnessStep}
        zoom={settings.zoom}
        onZoomStep={handleZoomStep}
        qualityPresets={availablePresets}
        qualityId={preset.id}
        cameraName={device.localizedName}
        onQualityChange={handleSelectQuality}
        onClose={closeSettingsSheet}
      />
      <ReelsPage
        visible={reelsOpen}
        reels={reels}
        drive={drive}
        appIsActive={appIsActive}
        onClose={closeReels}
        onRecordIn={handleRecordIn}
        onTakesDeleted={handleTakesDeleted}
      />
      <ScriptDiagnosticsModal visible={diagnosticsOpen} onClose={closeDiagnostics} />

      {cameraSleeping ? (
        <Pressable
          testID="camera-sleep-overlay"
          style={styles.sleepOverlay}
          onPress={wakeCamera}
          accessibilityRole="button"
          accessibilityLabel="Camera paused to save battery. Tap to turn it back on."
        >
          <Ionicons name="moon-outline" size={40} color={colors.text} />
          <Text style={styles.sleepTitle}>Camera paused to save battery</Text>
          <Text style={styles.sleepHint}>
            {settings.remoteControl && remoteKeysSupported
              ? 'Tap to continue, or press the remote to record'
              : 'Tap anywhere to continue'}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.background,
  },
  sleepOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(5, 6, 9, 0.94)',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingHorizontal: 32,
  },
  sleepTitle: {
    color: colors.text,
    fontSize: 18,
    fontWeight: '600',
    textAlign: 'center',
  },
  sleepHint: {
    color: 'rgba(255, 255, 255, 0.65)',
    fontSize: 14,
    textAlign: 'center',
  },
  ui: {
    ...StyleSheet.absoluteFill,
  },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.background,
  },
  loadingText: {
    marginTop: spacing.md,
    color: colors.textSecondary,
    fontSize: 14,
    fontWeight: '600',
  },
  unavailable: {
    paddingHorizontal: spacing.xxl,
  },
  unavailableTitle: {
    marginTop: spacing.lg,
    color: colors.text,
    fontSize: 21,
    fontWeight: '800',
  },
  unavailableBody: {
    marginTop: spacing.sm,
    color: colors.textSecondary,
    fontSize: 14.5,
    lineHeight: 21,
    textAlign: 'center',
  },
  unavailableButton: {
    marginTop: spacing.xl,
    height: 48,
    paddingHorizontal: spacing.xxl,
    borderRadius: radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.text,
  },
  unavailableButtonLabel: {
    color: colors.background,
    fontSize: 15,
    fontWeight: '800',
  },
  pressed: {
    opacity: 0.8,
  },
});
