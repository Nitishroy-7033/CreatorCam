# Settings: Photo, Video and Common tabs, plus new options

Status: waiting for approval. No app code has been changed.
Mock: `design/settings-mock.html`

## Confirmed requirements

| Topic | Decision |
|---|---|
| Layout | Three tabs: Photo, Video, Common. Settings opens on the tab of the current camera mode. |
| Video | Microphone, format, ratio, resolution, frame rate, quality, audio controls, recording limits. |
| Photo | Format (JPEG or HEIC), its own ratio. |
| Common | Volume button action, level line, storage left. |
| HDR, Location Tag, Watermark | Make them really work. |

## Where every row goes

**Photo:** Resolution, Aspect Ratio, Format (new), Quality, HDR, Timer, Tap Screen to Shoot, Continuous Autofocus, Default Filter, Shutter Sound, Screen Flash.

**Video:** Resolution, Frame Rate (new), Aspect Ratio (new), Format (new), Video Quality (new), Stabilization, Record Audio, Microphone (new), Mic Volume (new), Noise Reduction (new), Stereo Sound (new), Stop Recording After (new), Keep Screen Awake (new).

**Common:** Camera Layout, Top Buttons, Camera Modes, Grid, Level Line (new), Focus Mark Shape and Colour, Mirror Front Camera, Watermark, Location Tag, Volume Buttons (new), Vibration, Remember Last Mode, Default Mode, Save to Gallery, Storage Left (new), Permissions, App Theme, Theme Colour, Reset, About.

Audio rows are hidden while Record Audio is off.

## How the new options behave

| Option | Choices | Behaviour |
|---|---|---|
| Microphone | Automatic, plus every connected mic: phone, wired, USB, Bluetooth | The list updates when a mic is plugged in or removed. If the chosen mic is gone, the phone's mic is used and a message says so. If it is unplugged while recording, the clip continues on the phone's mic. |
| Format | H.264 (plays everywhere), H.265 (smaller files) | Only encoders the phone has are listed. |
| Resolution | 4K, 1080p, 720p | Separate from frame rate. A saved "4K 30fps" is converted, so nothing is lost. |
| Frame rate | From the camera; 20, 24 and 30 on the TECNO LJ7 | No 60 on this phone. |
| Video ratio | 16:9, 4:3, 1:1 | The file is really cropped to this shape. Today every video is saved as 16:9. |
| Video quality | High, Standard, Space Saver | 100%, 60% and 35% of the phone maker's bitrate. Shows MB per minute. |
| Mic volume | Low, Normal, High | Changes the sound level, with a limiter so loud sound does not crackle. |
| Noise reduction | On, Off | Hidden on phones without it. |
| Stop recording after | Off, 15s, 30s, 60s, 3 min, 10 min | Paused time does not count. |
| Photo format | JPEG, HEIC | Converted as the last step, after filters and crop. |
| Volume buttons | Shutter, Zoom, Normal Volume | Only on the camera screen. |
| Level line | On, Off | Turns green when the phone is straight. |

## Making the three dead switches work

- **HDR:** the phone maker does not share its own HDR with other apps on this phone. The app takes three photos (dark, normal, bright) and merges them with OpenCV, which is already in the app. Expect a longer capture, and blur on moving subjects. Photo mode moves HDR shots to `StudioView`.
- **Location Tag:** new dependency `expo-location` and a new Android permission. It is asked for only when the switch is turned on, and **the default changes to off**, because the place is stored inside every file and is visible to anyone the file is shared with.
- **Watermark:** drawn into photos as the last edit, and into videos on the GPU while recording.

## Limits to know

1. The new audio, format, frame rate and ratio options apply to **Video** mode. Slow Motion and Dual Video use the system recorder and keep the phone's default mic. Time Lapse has no sound.
2. The camera on this phone reports no standard video stabilization, so that page will say "Not supported by this phone".
3. Bluetooth mics record at call quality. The page will say so.

## Build order

Each stage is type-checked, built, installed and tried on the phone before the next one.

1. **Tabs and store:** three tabs, separate photo and video ratio, migration of saved settings.
2. **Video picture:** format, frame rate, ratio, quality.
3. **Sound and limits:** microphones, volume, noise reduction, stereo, stop after, keep awake.
4. **Photo and common:** HEIC, volume buttons, level line, storage left.
5. **Watermark and location** in files.
6. **HDR** merge. Last, because it has the highest risk.

## Files

| File | Change |
|---|---|
| `src/features/settings/SettingsScreen.tsx` | tab bar; each tab in its own file |
| `src/features/settings/tabs/PhotoTab.tsx`, `VideoTab.tsx`, `CommonTab.tsx` | new |
| `src/features/settings/CameraSettings.tsx`, `pages.tsx`, `components/Previews.tsx` | new settings, migration, pages, pictures |
| `src/features/camera/CameraScreen.tsx`, `index.ts` of the module | send the new values to the camera |
| `ClipWriter.kt`, `StudioView.kt`, `VideoEngine.kt`, `CameraLooksModule.kt` | sound source, format, frame rate, ratio, watermark |
| `Microphones.kt`, `HdrStack.kt`, `Heic.kt` | new |
| `package.json`, `app.json` | `expo-location` and its permission; a HEIC writer library in the module's `build.gradle` |

## Conflict with other work

The session "Camera app feature plan" is changing `ClipWriter.kt`, `VideoEngine.kt`, `StudioView.kt` and `CameraScreen.tsx` right now, in this same folder. Stage 1 barely touches those files. Stages 2 to 6 must wait until that session has finished its current stage, or the two will overwrite each other.
