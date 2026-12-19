import { Ionicons } from '@expo/vector-icons';
import { useKeepAwake } from 'expo-keep-awake';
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
import { CameraStage } from '../components/CameraStage';
import { ControlBar } from '../components/ControlBar';
import { CountdownOverlay } from '../components/CountdownOverlay';
import { FontSizeSheet } from '../components/FontSizeSheet';
import { CenterGuide } from '../components/CenterGuide';
import { HoldLayer } from '../components/HoldLayer';
import { PermissionScreen } from '../components/PermissionScreen';
import { QualitySheet } from '../components/QualitySheet';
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
import { useSettings } from '../hooks/useSettings';
import { useVideoRecording, VIDEO_PAUSE_SUPPORTED } from '../hooks/useVideoRecording';
import {
  GALLERY_ALBUM_NAME,
  openRecordingInGallery,
  type GallerySaveResult,
} from '../services/gallery';
import { getScrollDiagnostics, updateScrollDiagnostics } from '../services/scrollDiagnostics';
import type { HoldMode } from '../services/settingsStorage';
import { colors, radii, spacing } from '../theme';
import { hapticSelection } from '../utils/haptics';

const TOAST_VISIBLE_MS = 3200;
const DEVICE_WAIT_MS = 6000;

type CameraFacing = 'front' | 'back';

/**
 * Root screen: owns camera permissions, the active camera and quality preset,
 * the teleprompter scroll, and the recording lifecycle, then composes the
 * overlay UI on top of the full-screen camera preview.
 */
export function TeleprompterScreen() {
  // The cleanup runs as the app closes, when Android may already have no activity;
  // without this the release call rejects with "current activity is no longer available".
  useKeepAwake(undefined, { suppressDeactivateWarnings: true });
  const insets = useSafeAreaInsets();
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
  const isMirrored = device?.position === 'front';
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
  const handleSaved = useCallback(
    (result: GallerySaveResult) => {
      if (result.assetId) {
        updateSettings({ lastRecordingId: result.assetId });
        void saveSettingsNow();
      }
      showToast(
        result.addedToAlbum ? `Saved to ${GALLERY_ALBUM_NAME}` : 'Saved to Gallery',
        'success',
      );
    },
    [showToast, updateSettings, saveSettingsNow],
  );
  const handleOpenLastRecording = useCallback(() => {
    void openRecordingInGallery(settings.lastRecordingId).then((opened) => {
      if (!opened) showToast('Could not open the gallery', 'error');
    });
  }, [settings.lastRecordingId, showToast]);
  const handleRecordingError = useCallback(
    (message: string) => {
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

  const { status, countdown, startedAt, start, stop, cancel, setVideoPaused, videoPaused } =
    useVideoRecording(videoOutput, {
      onSaved: handleSaved,
      onError: handleRecordingError,
    });
  const isRecording = status === 'recording';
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
  const handleTogglePause = useCallback(() => {
    setScriptPaused((current) => !current);
    hapticSelection();
  }, []);

  // A pause toggled in one take must never carry over into the next one.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (status === 'idle') setScriptPaused(false);
  }, [status]);

  const handleScrollFinished = useCallback(() => {
    showToast('End of script — still recording', 'info');
  }, [showToast]);

  // The hold gesture can be reversed in Settings: by default holding stops
  // the script; in "hold to scroll" mode the script only moves while held.
  // After the last line has scrolled past there is nothing left to hold for,
  // so "hold to scroll" no longer counts letting go as a pause (the closing
  // words keep recording and the end-of-script badge shows).
  const holdStopsScript =
    settings.holdMode === 'holdToScroll' ? !isHolding && !reachedEnd : isHolding;
  const paused = isRecording && (holdStopsScript || scriptPaused);

  // Optionally pause the video file together with the script, so the take
  // leaves out the stopped parts. Resumes when the script resumes.
  const pauseVideo = paused && settings.pauseVideoWithScript;
  useEffect(() => {
    setVideoPaused(pauseVideo);
  }, [pauseVideo, setVideoPaused]);

  useEffect(() => {
    updateScrollDiagnostics({ status, holding: isHolding, paused });
  }, [status, isHolding, paused]);

  // ------------------------------------------------------------------ sheets
  const [scriptOpen, setScriptOpen] = useState(false);
  const [fontSizeOpen, setFontSizeOpen] = useState(false);
  const [qualityOpen, setQualityOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const openSettingsSheet = useCallback(() => setSettingsOpen(true), []);
  const closeSettingsSheet = useCallback(() => setSettingsOpen(false), []);
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false);
  const openScript = useCallback(() => setScriptOpen(true), []);
  const closeScript = useCallback(() => setScriptOpen(false), []);
  const openFontSize = useCallback(() => setFontSizeOpen(true), []);
  const closeFontSize = useCallback(() => setFontSizeOpen(false), []);
  const openQuality = useCallback(() => setQualityOpen(true), []);
  const closeQuality = useCallback(() => setQualityOpen(false), []);
  const openDiagnostics = useCallback(() => {
    // One line per explicit diagnostic open, so an automated device run or a
    // logcat capture can read the numbers without relying on screenshots.
    console.warn(`[scroll-diag] ${JSON.stringify(getScrollDiagnostics())}`);
    setDiagnosticsOpen(true);
  }, []);
  const closeDiagnostics = useCallback(() => setDiagnosticsOpen(false), []);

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
  const handleSaveScript = useCallback(
    (script: string) => {
      updateSettings({ script });
      setScriptOpen(false);
    },
    [updateSettings],
  );
  const handleSelectQuality = useCallback(
    (qualityId: QualityId) => {
      updateSettings({ qualityId });
      setQualityOpen(false);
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
      setTakePreset(resolvedPreset);
      start();
    }
  }, [status, start, stop, resolvedPreset]);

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
    <View style={styles.root}>
      <CameraStage
        device={device}
        videoOutput={videoOutput}
        fps={preset.fps}
        mirrored={isMirrored}
        isActive={appIsActive}
        brightness={settings.brightness}
        zoom={settings.zoom}
        lowNoise={preset.id !== '4k30'}
        onError={handleCameraError}
      />

      {settings.showCenterGuide ? <CenterGuide /> : null}

      {appIsActive ? <HoldLayer onHoldChange={handleHoldChange} /> : null}

      <View
        pointerEvents="box-none"
        style={[
          styles.ui,
          { paddingTop: insets.top + 6, paddingBottom: Math.max(insets.bottom, 10) },
        ]}
      >
        <TopBar
          status={status}
          startedAt={startedAt}
          paused={paused}
          videoPaused={videoPaused}
          reachedEnd={reachedEnd}
          qualityLabel={preset.label}
          locked={locked}
          onOpenQuality={openQuality}
          onOpenSettings={openSettingsSheet}
          onOpenDiagnostics={openDiagnostics}
        />

        <TeleprompterStage
          script={settings.script}
          fontSize={settings.fontSize}
          wpm={settings.wpm}
          position={settings.overlayPosition}
          onPositionChange={handleOverlayPositionChange}
          dragEnabled={!locked}
          paused={paused}
          scriptPaused={scriptPaused}
          onTogglePause={handleTogglePause}
          recording={isRecording}
          preparing={status === 'countdown' || status === 'starting'}
          onReachedEndChange={setReachedEnd}
          onScrollFinished={handleScrollFinished}
          palette={overlayColors}
          onHoldChange={handleHoldChange}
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
          hasScript={hasScript}
          recordDisabled={!appIsActive}
          onRecordPress={handleRecordPress}
          micPermissionMissing={micMissing}
          onEnableMic={openSettings}
          lastRecordingId={settings.lastRecordingId}
          onOpenLastRecording={handleOpenLastRecording}
          canFlip={canFlipNow}
          onFlipCamera={handleFlipCamera}
        />
      </View>

      <Toast toast={toast} topOffset={insets.top + 56} />

      <CountdownOverlay status={status} countdown={countdown} onCancel={cancel} />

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
      <QualitySheet
        visible={qualityOpen}
        presets={availablePresets}
        selectedId={preset.id}
        cameraName={device.localizedName}
        onSelect={handleSelectQuality}
        onClose={closeQuality}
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
        brightness={settings.brightness}
        onBrightnessStep={handleBrightnessStep}
        zoom={settings.zoom}
        onZoomStep={handleZoomStep}
        onClose={closeSettingsSheet}
      />
      <ScriptDiagnosticsModal visible={diagnosticsOpen} onClose={closeDiagnostics} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.background,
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
