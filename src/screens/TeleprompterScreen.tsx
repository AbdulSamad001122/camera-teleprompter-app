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

import { CameraStage } from '../components/CameraStage';
import { ControlBar } from '../components/ControlBar';
import { CountdownOverlay } from '../components/CountdownOverlay';
import { FontSizeSheet } from '../components/FontSizeSheet';
import { HoldLayer } from '../components/HoldLayer';
import { PermissionScreen } from '../components/PermissionScreen';
import { QualitySheet } from '../components/QualitySheet';
import { ScriptDiagnosticsModal } from '../components/ScriptDiagnosticsModal';
import { ScriptEditorModal } from '../components/ScriptEditorModal';
import { TeleprompterStage } from '../components/TeleprompterStage';
import { Toast, type ToastData, type ToastTone } from '../components/Toast';
import { TopBar } from '../components/TopBar';
import {
  getAvailableQualityPresets,
  resolveQualityPreset,
  type QualityId,
} from '../engine/quality';
import { isRecordingLocked } from '../engine/recordingMachine';
import { clamp, clampFontSize, clampWpm, countWords } from '../engine/scrollEngine';
import { useAppIsActive } from '../hooks/useAppIsActive';
import { useCameraVideoOutput } from '../hooks/useCameraVideoOutput';
import { useSettings } from '../hooks/useSettings';
import { useVideoRecording } from '../hooks/useVideoRecording';
import { GALLERY_ALBUM_NAME, type GallerySaveResult } from '../services/gallery';
import { getScrollDiagnostics, updateScrollDiagnostics } from '../services/scrollDiagnostics';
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
  useKeepAwake();
  const insets = useSafeAreaInsets();
  const appIsActive = useAppIsActive();

  const { settings, hydrated, updateSettings } = useSettings();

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
  const preset = useMemo(
    () => resolveQualityPreset(settings.qualityId, availablePresets),
    [settings.qualityId, availablePresets],
  );
  const videoOutput = useCameraVideoOutput(preset, micGranted);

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
      showToast(
        result.addedToAlbum ? `Saved to ${GALLERY_ALBUM_NAME}` : 'Saved to Gallery',
        'success',
      );
    },
    [showToast],
  );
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

  const { status, countdown, startedAt, start, stop, cancel } = useVideoRecording(videoOutput, {
    onSaved: handleSaved,
    onError: handleRecordingError,
  });
  const isRecording = status === 'recording';
  const locked = isRecordingLocked(status);
  const hasScript = countWords(settings.script) > 0;

  // ------------------------------------------------------------------ teleprompter scroll
  // The ScriptOverlay owns the scroll offset and measurements so only it
  // re-renders on each tick; the screen just mirrors the end-of-script flag.
  const [reachedEnd, setReachedEnd] = useState(false);

  const [isHolding, setIsHolding] = useState(false);
  const handleHoldChange = useCallback((holding: boolean) => {
    setIsHolding(holding);
  }, []);

  const handleScrollFinished = useCallback(() => {
    showToast('End of script — still recording', 'info');
  }, [showToast]);

  const paused = isRecording && isHolding;

  useEffect(() => {
    updateScrollDiagnostics({ status, holding: isHolding, paused });
  }, [status, isHolding, paused]);

  // ------------------------------------------------------------------ sheets
  const [scriptOpen, setScriptOpen] = useState(false);
  const [fontSizeOpen, setFontSizeOpen] = useState(false);
  const [qualityOpen, setQualityOpen] = useState(false);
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
  const handleWpmChange = useCallback(
    (wpm: number) => updateSettings({ wpm: clampWpm(wpm) }),
    [updateSettings],
  );
  const handleFontSizeChange = useCallback(
    (fontSize: number) => updateSettings({ fontSize: clampFontSize(fontSize) }),
    [updateSettings],
  );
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
  const handleFlipCamera = useCallback(() => {
    setFacing((current) => (current === 'front' ? 'back' : 'front'));
    hapticSelection();
  }, []);
  const handleRecordPress = useCallback(() => {
    if (status === 'recording') {
      stop();
    } else if (status === 'idle') {
      // A stale hold flag from an earlier idle touch must never pause a new take.
      setIsHolding(false);
      start();
    }
  }, [status, start, stop]);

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
        onError={handleCameraError}
      />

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
          reachedEnd={reachedEnd}
          qualityLabel={preset.label}
          locked={locked}
          canFlip={canFlip}
          onOpenQuality={openQuality}
          onFlipCamera={handleFlipCamera}
          onOpenDiagnostics={openDiagnostics}
        />

        <TeleprompterStage
          script={settings.script}
          fontSize={settings.fontSize}
          wpm={settings.wpm}
          position={settings.overlayPosition}
          onPositionChange={handleOverlayPositionChange}
          dragEnabled={!locked}
          isHolding={paused}
          paused={paused}
          recording={isRecording}
          onReachedEndChange={setReachedEnd}
          onScrollFinished={handleScrollFinished}
        />

        <ControlBar
          wpm={settings.wpm}
          onWpmChange={handleWpmChange}
          fontSize={settings.fontSize}
          onOpenFontSize={openFontSize}
          onOpenScript={openScript}
          status={status}
          paused={paused}
          reachedEnd={reachedEnd}
          hasScript={hasScript}
          recordDisabled={!appIsActive}
          onRecordPress={handleRecordPress}
          micPermissionMissing={micMissing}
          onEnableMic={openSettings}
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
        onChange={handleFontSizeChange}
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
