# Teleprompter Camera

A React Native (Expo) camera teleprompter for Android (iOS project files are configured but not yet verified). It shows a scrolling script over the live camera preview while recording clean video — the script and all controls are only on screen and are never written into the saved video.

## What is implemented (v1)

- Full-screen live camera preview on launch, **front camera by default**, with a flip button.
- Script overlay with a draggable handle to reposition it near the lens; white script text on a dark semi-transparent card.
- Script editor sheet to paste, write, clear and save the script. Script, speed, font size, overlay position and chosen quality persist locally.
- Reading speed in words per minute (WPM) on a slider. Pixel scroll speed is derived from the measured text height, so the reading time stays the same at any font size.
- **Hold anywhere on the preview or script to pause scrolling; release to resume.** Recording keeps running while paused.
- Record / stop control with a **3-second countdown** before recording and automatic scrolling begin. Tap the countdown to cancel. Scrolling returns to the checkpoint (or the top) whenever a take is not running.
- **Bluetooth shutter remote** (or the volume buttons): press to record / stop, hold to stop or resume the script, keep holding for 2 seconds to throw the take away and start again, and for 4 seconds to throw it away without starting again. A press while a take is still saving starts the next one right after. When the remote stopped the take, a large “Good take?” stays for 5 seconds: hold the remote to mark the take as best, or press once to close it.
- **Script checkpoint** for recording in parts: scroll to a line and tap the flag in the script card's bottom-left corner. Every take and restart then starts from that line. Tap it during a take to mark where the next part begins; tap it again on the marked line to remove it. It is saved, and stays on the same words when the font size or script changes.
- Saved recordings go to the system gallery in an album named **TeleprompterCam**, with audio when the microphone is available.
- **Folders and best takes.** Create a folder ("Day 4"), and every new take goes into it until you switch. No folder is chosen when the app starts (or after half an hour away), so you pick one each time; takes recorded without one are kept under "Not in a folder". After a take, tap the star (**Best**) to mark it. **My Folders** (the folder button under the record button) shows every folder with its takes, date and what is already in Google Drive; each opens on its best takes, with all takes on a second tab, and plays them in the app; swipe left or right in the player for the other takes. The videos stay in the gallery and are not copied: the app only stores which folder each one belongs to. A video deleted from the gallery disappears from its folder. **Deleting takes:** the bin in the player deletes one take; hold a take in a folder to start ticking several, or all of them, to delete. This deletes the videos from the phone for good, after Android's own question; copies in Google Drive stay. Deleting a folder never deletes videos.
- **Google Drive (optional).** Everything works without it. Each person connects their own Google account and picks a main folder in Google's own chooser: one they already have, or one they first make in Google Drive (the app opens it; Google's chooser cannot make folders). Nothing uploads by itself, also not best takes: open a folder, tap **Upload**, and send the whole folder, only its best takes, or the takes you tick (hold one to start); the player uploads a single take. The original video files are sent, without compressing them. Files go to `<main folder>/<folder name>/Take N.mp4`. Only on Wi-Fi unless you allow mobile data, never while recording, and only while the app is open; an interrupted upload carries on where it stopped. The app can only see files it made and folders you picked (`drive.file`), and never deletes anything in Drive. Needs the one-time [Google setup](#google-drive-setup).
- Quality presets:
  - 1080p · 30 fps · ~12 Mbps (default, always offered)
  - 1080p · 60 fps · ~20 Mbps (offered only when the active camera reports support)
  - 4K · 30 fps · ~40 Mbps (offered only when the active camera reports support)
- The front camera preview is always a mirror, like a phone's own selfie camera, and the saved video looks exactly like it. Switch on "Flip saved video" in Settings to save it the way other people see you instead, so text in it reads correctly; the preview does not change. The back camera is never mirrored.
- Screen stays awake while the app is open.
- Camera and microphone permission flows, gallery save errors, camera errors and end-of-script are surfaced with toasts/badges.

Out of scope for v1: voice-follow scrolling, timed mode, rig mirror/flip modes, script library, pause/resume mid-recording, picture-in-picture.

## Requirements

- Node.js 22+ and npm.
- A GitHub account (free) for the GitHub Actions APK build, or an Expo/EAS account or local Android SDK for the other build options.
- An Android device with a camera and microphone for testing.
- **A native build is required** — this project uses `react-native-vision-camera` v5 and other native modules and does **not** run in Expo Go.

## Setup

```bash
npm install
```

## Build an installable APK

### Option A — GitHub Actions (free, no local Android SDK, no Expo queue)

The workflow at `.github/workflows/android-apk.yml` builds a standalone release APK on GitHub's runners and uploads it as a downloadable artifact.

1. Create a new (private or public) repository on GitHub and push this project to its `main` branch:

   ```bash
   git remote add origin https://github.com/<your-username>/<repo-name>.git
   git push -u origin main
   ```

2. The **Build Android APK** workflow starts automatically on every push to `main`. You can also start it manually: **Actions → Build Android APK → Run workflow**.
3. Wait for the run to finish (typically 8–15 minutes; later runs are faster thanks to Gradle caching).
4. Open the completed run and download the artifact **`teleprompter-camera-apk`** from the **Artifacts** section. Unzip it to get `teleprompter-camera.apk`.
5. Copy the APK to your Android phone, allow “Install unknown apps” for your file manager/browser, and install it.

Notes:
- The APK is a **standalone release build** — it bundles the JavaScript and does not need Metro or a computer.
- It is signed with the standard Android **debug keystore**, which is fine for personal testing/sideloading but **not for Google Play**. If you later install an EAS/Play-signed build, uninstall this one first.
- It includes `arm64-v8a` and `armeabi-v7a` (real phones), skipping emulator-only ABIs to keep the download smaller.
- GitHub's free tier includes 2,000 Actions minutes per month for private repositories (unlimited for public repositories). Each run uses roughly 8–15 minutes.

### Option B — EAS cloud build

```bash
npx eas-cli login
npx eas-cli build --profile development --platform android   # development build (needs npm start)
npx eas-cli build --profile preview --platform android       # standalone APK
```

`eas.json` is already configured. The free plan works but builds can wait in a queue. For a development build, install it on the device and run `npm start`, then scan the QR code from the development build.

The development build installs as **Teleprompter Dev** (orange icon, `com.telepromptercam.app.dev`), so it can stay on the phone next to the final app. The two keep separate scripts and settings. The switch is `APP_VARIANT` in `eas.json`, read by `app.config.js`.

GitHub builds the same preview app for free: the **Build Teleprompter Dev** workflow runs when something native changes (artifact `teleprompter-dev-apk`). It is signed with the debug key, so uninstall an EAS-built Teleprompter Dev before installing it, and the other way round.

### Option C — Android Studio / local SDK

Requires JDK 17 and the Android SDK (`ANDROID_HOME`) with a device or emulator connected:

```bash
npx expo run:android               # generates android/ and builds a debug dev build
```

For a local release APK without EAS or GitHub: `npx expo prebuild --platform android`, then `cd android && ./gradlew assembleRelease` (on Windows: `.\gradlew.bat assembleRelease`). Output: `android/app/build/outputs/apk/release/app-release.apk`.

## Using the app

| Control | Action |
| --- | --- |
| Quality pill (top bar, e.g. `1080p`) | Opens quality presets supported by the active camera. Locked while recording. |
| Flip camera button | Switches front/back. Also works while recording, if the other camera supports the chosen quality. If the saved quality is not supported by the new camera, the default 1080p/30 is used until it is available again. |
| Script button | Opens the editor. Word count is shown; save keeps the script on the overlay, clear empties it. |
| `Aa` button | Opens the font size sheet (22–60 pt). |
| Folder button (under the record button) | Opens My Folders: create, choose, rename and delete folders, watch, upload and delete takes. Shows the folder that new takes go into, or “Choose folder”. The ✕ on it lets go of the folder, so new takes go into none. Hidden during a take. |
| Star button, `Best` (bottom left) | Appears after a take is saved, until the next one starts. Tap to mark or unmark that take. |
| Speed slider (WPM) | Sets reading pace from 60 to 240 WPM in 5 WPM steps. |
| Overlay handle | Drag up/down to move the script near the lens while idle. Disabled during a take. |
| Hold anywhere else | Freezes scrolling while held (the Paused badge appears); releasing resumes. The recording timer keeps running. |
| Record button | Starts the 3-second countdown, then records and scrolls. Stop ends the take, returns the script to the checkpoint (or the top) and saves the file. While recording, hold it and drag it down onto the bin to delete the take: nothing is saved and no new take starts. Letting go before the bin keeps recording. |

Microphone access is requested once after the camera is granted. If the microphone is denied, recording still works without sound and a notice appears with a link to system settings.

## Verification status

Verified locally in this workspace:

| Check | Result |
| --- | --- |
| `npm run typecheck` (`tsc --noEmit`, strict) | Passes |
| `npm run lint` (`expo lint`) | Passes, 0 problems |
| `npm test` (Jest, 11 suites) | Passes, 130 tests |
| `npx expo-doctor` | 20/20 checks pass |
| `npx expo export --platform android` | Android bundle builds (1254 modules) |
| `npx expo prebuild --platform android` | Native project generates cleanly (used by the GitHub Actions workflow) |

**Not yet verified:** the `.github/workflows/android-apk.yml` workflow has not been executed on GitHub yet (it runs when you push to GitHub or trigger it manually). No APK has been installed on a physical device from this workspace.

What the automated tests cover:

- Pure engine logic: WPM/speed/scroll maths, quality capability filtering, recording state machine, formatting.
- Settings sanitisation and persistence (corrupt data, storage failures, clamping).
- Gallery save flow: permission denial, existing/missing album, album creation failure, temporary file cleanup.
- Video recording hook: countdown, cancel, start/stop/save, error handling, unmount cleanup.
- Teleprompter scroll hook: elapsed-time-driven movement, hold/release freeze, stall guard, end detection and reset.
- Screen integration tests with a mocked camera and gallery: permissions, mirroring, camera fallback, quality options per camera, sheets, script editing, font size, speed slider, touch responder mapping, overlay dragging, countdown, recording, hold-to-pause, stopping/saving, error recovery.

**Not verified locally:** this environment has no JDK, Android SDK, `adb`, device or macOS, and there is no iOS/Android native build output. Camera preview, actual recording, audio, gallery media scanning, mirroring of the saved file and device-specific 4K/60 fps behaviour still need a real-device pass.

## Manual device test checklist

1. **Permissions:** first launch asks for camera; denying shows the permission screen (and `Open Settings` when it cannot ask again). Mic prompt appears after camera access.
2. **Preview:** front camera opens by default; its preview is mirrored (your right hand is on the right). The back camera's is not.
3. **Script:** paste a long script, save it, close and reopen the app — script, speed, font size, overlay position and quality are restored. Clear works and shows the empty state.
4. **Overlay:** drag the handle near the lens while idle; position persists after restart; handle does nothing while recording. Font size changes text size while WPM reading time stays the same.
5. **Hold to pause:** press and hold anywhere on the preview or script — scrolling freezes, the Paused badge appears, and the timer keeps counting. Release resumes from the same point. Touching buttons, the slider or the handle must not pause scrolling.
6. **Countdown and scrolling:** Record shows a visible 3, 2, 1 with controls locked; tapping cancels with no recording created. After the countdown, recording starts (`REC` timer plus pulsing stop ring) and the script scrolls upwards from the top. If the text still does not move, long-press the top-left camera icon during the take and send a screenshot of the diagnostics panel.
7. **Saved video:** stop recording — the script resets to the top, a success toast appears, and the video appears in the gallery album **TeleprompterCam**. Confirm the video has **no script, countdown, badges, toasts or UI**, has audio, and the front-camera recording **looks like the preview** (mirrored). With "Flip saved video" on, the preview is unchanged and text on a t-shirt or book reads correctly in the saved video. Back-camera videos are never mirrored, with the switch on or off.
8. **End of script:** with a short script, the scroll stops at the end, the “End of script” badge and toast appear, and recording continues until Stop.
9. **Quality:** 1080p30 is always present; 1080p60/4K appear only when the active camera reports them. Select available presets and confirm the saved resolution/frame rate and bitrate look as expected. Flip cameras after selecting 4K on a front camera that cannot do 4K.
10. **Failure paths:** deny microphone (records silent video + notice opens settings); deny gallery permission (error toast, no crash, app returns to idle); background/foreground the app mid-session and confirm the preview recovers.
11. **Long take:** screen stays awake for the whole recording.

## Architecture

```
App.tsx                              SafeAreaProvider + StatusBar + TeleprompterScreen
index.ts                             Expo root entry
src/
  theme.ts                           Colors, spacing, radii, shadows
  engine/                            Pure, framework-free logic (unit tested)
    checkpoint.ts                    Script checkpoint: line lookup, keeping it through edits
    scrollEngine.ts                  WPM/speed maths, clamping, overlay paddings, word count
    quality.ts                       Presets and camera capability filtering/fallback
    recordingMachine.ts              Recording state machine and transition guards
  services/
    gallery.ts                       Save recording to TeleprompterCam album, temp-file cleanup
    settingsStorage.ts               Load/sanitise/save settings via AsyncStorage
  hooks/
    useSettings.ts                   Hydrated settings state with debounced persistence
    useTeleprompterScroll.ts         Elapsed-time-driven scroll (wall-clock offset, React state)
    useVideoRecording.ts             Countdown + VisionCamera recorder lifecycle + save
    useCameraVideoOutput.ts          VisionCamera video output with target resolution/bitrate
    useElapsedSeconds.ts             Recording timer
    useAppIsActive.ts                AppState helper for pausing camera when backgrounded
  components/                        Presentation and controls
    CameraStage.tsx                  Full-screen preview and mirroring
    HoldLayer.tsx                    Full-screen press-and-hold layer for pausing scroll
    TeleprompterStage.tsx            Measures stage, hosts draggable ScriptOverlay
    ScriptOverlay.tsx                Script card, layout measurement, scrolling text, fades, badges
    ScriptDiagnosticsModal.tsx       Hidden on-device scroll readout (long-press the brand mark)
    TopBar.tsx                       Quality pill, camera flip, script and font buttons
    ControlBar.tsx                   WPM slider, record button, hints, mic notice
    RecordButton.tsx / CountdownOverlay.tsx / Toast.tsx / Slider.tsx / IconButton.tsx
    Sheet.tsx, ScriptEditorModal.tsx, FontSizeSheet.tsx, QualitySheet.tsx
    PermissionScreen.tsx             Camera permission explanation and settings link
  screens/
    TeleprompterScreen.tsx           Orchestrates permissions, camera, quality, scroll, recording, sheets
  utils/
    format.ts, haptics.ts
  __tests__/                         Jest unit and integration tests
```

### Design notes

- **Clean output:** the script overlay and UI are ordinary React Native views layered above the camera preview. The recorder writes camera frames directly to the output file, so none of the overlay can end up in the video.
- **Mirroring:** the recording uses `mirrorMode="auto"` (mirrors front cameras only, like the preview), or `"off"` with "Flip saved video" on; the preview always uses `previewMirrorMode="auto"`, the platform default that mirrors front cameras only. VisionCamera has one `mirrorMode` for both, so `previewMirrorMode` is added by `patches/`, which `npm install` applies (`postinstall`). Never flip the preview with a `scaleX: -1` style: it would be on top of the platform's own mirroring.
- **Scroll engine:** `useTeleprompterScroll` recomputes the offset every 32 ms from the wall-clock time scrolled in the current take (`offsetAfter(elapsedMs, pxPerSec, maxOffset)`) and applies it as a plain React Native `translateY` transform on the script content. No animation library, UI runtime or worklet bridge sits in the scroll path; only `ScriptOverlay` re-renders on each tick. Deriving the offset from elapsed time rather than accumulating per tick means a late or dropped tick can never stall or drift the scroll; holding the screen pauses the elapsed time so release resumes from the same point. WPM + word count set the total scroll duration; pixel speed is `scrollableHeight / duration`. If the native text layout event has not reported a height, an estimate from the script length and width keeps the scroll range available. Long-press the top-left brand mark to open a live diagnostics panel (status, holding, viewport/text heights, offset).
- **Recording start:** the take is marked live as soon as the VisionCamera recorder start request is issued (errors from the start promise still reset to idle), so the UI and scroll can never stay stuck in `starting` if that promise resolves late on a device.
- **Script layout:** the scrolling text is absolutely positioned inside the clipped viewport, so it is measured at its full height rather than being clamped by the parent (which previously reported a text height that fit the viewport, giving a zero scroll range and clipping the last line). If a clamped measurement is still detected, the estimated height takes over, and long unbroken tokens (URLs, hashes) count as roughly five characters per word for pacing so they scroll gently instead of jumping.
- **Hold anywhere:** UI wrappers use `pointerEvents="box-none"` and non-interactive pieces use `pointerEvents="none"`, so any touch not captured by a button, slider or drag handle falls through to the `HoldLayer` underneath.
- **Recording state machine:** `idle → countdown → starting → recording → stopping → saving → idle`, with failures returning to `idle`. Controls lock in every non-idle state.
- **Quality fallback:** presets are filtered at runtime against the active camera's reported video resolutions and FPS ranges; unsupported stored preferences fall back to 1080p/30.

## Known limitations and notes

- **Device verification is pending** (see checklist above); native builds have not been compiled in this environment.
- **Album location:** recordings are added to the gallery album `TeleprompterCam` through `expo-media-library`. The exact on-disk folder (`Movies/TeleprompterCam` and so on) is decided by Android MediaStore and the device's gallery app and is not guaranteed. If the album step fails but the video reaches the gallery, the toast says “Saved to Gallery” and the video can be found in the main gallery.
- **iOS** is configured in `app.json` but has not been built or tested; macOS or EAS is required.
- **Camera formats:** 1080p60 and 4K30 depend on both cameras' hardware. The app only shows them when the camera reports the resolution and frame rate, and `enableHigherResolutionCodecs` is enabled for 4K outputs; final format negotiation is done by VisionCamera.
- **Backgrounding:** recording is intended for foreground use. Backgrounding pauses the camera; background recording is not supported.
- **Silent video:** without microphone permission, recordings are saved without an audio track.
- Dependency audit reports moderate advisories in transitive dev dependencies; they have not been addressed.

## Google Drive setup

Done once by the owner of the app, for free. People who use the app only tap **Connect Google Drive**. No key or secret goes into the code.

1. In [Google Cloud Console](https://console.cloud.google.com), create a project and enable the **Google Drive API** and the **Google Picker API** (for choosing the main folder).
2. Open **Google Auth Platform**, fill in the app name and support email, and choose the audience **External**.
   Under **Branding**, also add the authorized domain `github.com` and these links, or **Publish app** stays greyed out:
   - Home page: `https://github.com/AbdulSamad001122/camera-teleprompter-app`
   - Privacy policy: `https://github.com/AbdulSamad001122/camera-teleprompter-app/blob/main/PRIVACY.md`
   - Terms of service: `https://github.com/AbdulSamad001122/camera-teleprompter-app/blob/main/TERMS.md`
3. Under **Data Access**, add the scope `https://www.googleapis.com/auth/drive.file`.
4. Under **Audience**, press **Publish app** so the status is **In production**. In "Testing", only listed people can connect and they are signed out after 7 days.
5. Under **Clients**, create two clients of type **Android**, both with the SHA-1 below:
   - `com.telepromptercam.app` (Teleprompter Camera)
   - `com.telepromptercam.app.dev` (Teleprompter Dev)

SHA-1 of the apps built on GitHub: `5E:8F:16:06:2E:A3:CD:2C:4A:0D:54:78:76:BA:A6:F3:8C:AB:F6:25`

An app built with EAS, or installed from Google Play, is signed with another key and needs its own Android client with that key's SHA-1.
