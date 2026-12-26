# Studio (video editor) plan

Date: 2026-12-26. Status: approved without mocks and built. See "What was built differently".

## What was built differently

| Plan | Built | Why |
|---|---|---|
| gesture-handler and reanimated | `PanResponder` and `ScrollView` | The app already works this way; no new native libraries. |
| Preview with `CompositionPlayer` | ExoPlayer, clip by clip, with looks and transitions put on the view (`EditPlayer.kt`) | It is the fallback of this plan. `CompositionPlayer` is experimental, and here a slider move costs nothing. |
| Fade, dip to black, slide | Through black, through white, slide in, zoom in | One picture at a time. There is no true crossfade. |
| Volume 0 to 200% | 0 to 100% | |
| 30 or 60 fps | 24, 30 or up to 60 | 60 would not add pictures that are not there, so a clip with fewer keeps its own. |
| Drag a clip to reorder | Long-press a clip opens the "Change the order" grid | |
| Picker tab with recorded videos of this app | Vlog folders; recorded videos are in the phone gallery | |
| Colors from the app theme | Always black with one blue (`src/features/studio/theme.ts`) | The later reference picture. Colors of the video are also easier to judge on black. |
| Named tools with labels | Round icons in one bar with an arrow on each side; holding an icon shows its name | The later reference picture. |
| Speed set with `EditedMediaItem.setSpeed` | `SpeedChangeEffect` and `SpeedChangingAudioProcessor` on the clip (`EditExport.kt`) | In Media3 1.9.0 `setSpeed` stops the export when a sped-up clip has a clip before and after it. |
| System font families | Font files read directly (`EditFonts.kt`) | Some phones, TECNO for one, show every family in the theme font. |
| `EditFrames.kt`, `EditWave.kt`, `EditPick.kt` | One file, `EditMedia.kt` | |

A vlog clip that a studio project uses keeps its file when it is deleted from the vlog. The file goes when the project is deleted.

## Added on 2026-12-27

| Feature | How it works | Where |
|---|---|---|
| Video layers | Up to 3 videos or photos can play above the main video, each with its own place, size, turn, time, sound, speed and look. Rows above the main video; the highest row is on top. | `StudioLayer` in `model/project.ts`, `PreviewLayers.tsx`, `EditPlayer.kt` (one ExoPlayer for each layer), `EditLayers.kt` (export) |
| Extract sound | The sound of a clip becomes a sound row with the same place, length and speed. The clip is muted. | `takeSound` |
| Sync by sound | Compares the sound of the clip with the chosen row. For a clip of the main video the sound row moves; a clip on a layer moves itself. Both keep their volume. | `syncTo`, `EditSync.kt` |
| Export page | Plays the video first, file name, presets, size, frames a second, H.264 or HEVC, detail, or only the sound as M4A (saved in Music/Creator Camera). | `StudioExport.tsx`, `exportJob.ts`, `EditExport.kt` |
| Vlog folder in the studio | "Edit in Studio" on a folder makes a project with all its clips in the order they were filmed. A second time it asks to open that project or start a new one. | `VlogLibrary.tsx`, `StudioHome.tsx`, `byTime` |
| Smaller rows, scrolling, rename | Rows are slimmer and scroll up and down. The chosen item scrolls into view. The project name in the editor can be tapped to rename it. | `Timeline.tsx`, `RenameDialog.tsx` |

Decisions:

- The export draws layers in an overlay (`LayerPicture`) that decodes each file itself. Media3 can also mix several video sequences, but then the transitions of the main video would move the layers too.
- Sync first compares how the loudness changes in 8 pitch ranges, then the exact sound around the best place. A match must stand out by a score of 7. Test recordings with noise and echo got 11 to 16; different sounds got at most 5.
- What a layer or sound would play after the end of the main video is not exported.

## Confirmed requirements

| Point | Decision |
|---|---|
| Where | Inside this app, as its own feature. Camera code and studio code do not import each other. |
| Entry | One "Studio" button in the camera view. |
| Screens | Studio Home (projects and drafts), Editor (timeline), Export (progress and share). |
| Cut tools | Trim, split, reorder, delete, duplicate, undo/redo. |
| Extra tools in version 1 | Text and captions, music and voice-over, looks and adjust, speed and transitions. |
| Sources | Vlog folders and videos from this app, plus videos and photos from the phone gallery. |
| Style | Follows the app Theme setting (light/dark and accent color). Layout follows the given references. |

Defaults chosen by me (say if you want a change):

- Canvas sizes: 9:16, 16:9, 1:1, 4:5. A new project takes the size of its first clip.
- Export: 720p, 1080p, 4K (only when the clips are that large); 30 or 60 fps; H.264 MP4.
- Android only, like the rest of the native module.
- Templates, stickers, AI tools and keyframes are not in version 1.

## What the app already has

| Existing part | Use in the studio |
|---|---|
| Media3 Transformer 1.9.0 (`Vlog.kt`, `CameraLooksModule.kt`) | Export engine. Already joins clips with effects. |
| `Lut.kt`, looks list, color matrix | Looks per clip, same result as in the camera. |
| `SlowMotion.kt`, `Loudness.kt`, `AudioSwap.kt` | Starting point for speed and audio mixing. |
| `useVlog` clips (`uri`, `start`, `end`, `look`) | A vlog folder opens as a studio project. `start`/`end` were kept for this. |
| `Sheet`, `Toast`, `AnimatedIcon`, Paper theme | Studio screens reuse them. All icons animated Lucide. |

What is missing:

- A preview player that shows cuts, text and looks live. `ClipPlayer` is a plain `MediaPlayer` for one file.
- Gesture and animation libraries. A timeline needs pinch, drag and smooth scrolling.
- Any navigation beyond `index` in `App.tsx`.

Name clash: the native `StudioView` is the **camera** preview. Editor native code uses the prefix `Edit` (`EditPlayer.kt`, `EditExport.kt`). The word "Studio" is used only in the UI and in `src/features/studio/`.

## Architecture

```
CameraScreen ──[Studio button]──> App.tsx (screen = 'studio', lazy loaded)
                                     │
                    src/features/studio/
                    ├─ StudioHome      projects, drafts, new project
                    ├─ StudioEditor    preview + timeline + tools
                    ├─ StudioExport    progress, share
                    ├─ model/          project types, edit actions, undo stack
                    ├─ timeline/       ruler, tracks, playhead, trim handles
                    ├─ tools/          text, audio, looks, speed, transition sheets
                    └─ storage.ts      projects saved in AsyncStorage ('studio-v1')
                                     │
                    modules/camera-looks (native, shared)
                    ├─ EditPlayer.kt   live preview of the whole project
                    ├─ EditExport.kt   project -> MP4 with Transformer
                    ├─ EditFrames.kt   filmstrip pictures, cached on disk
                    ├─ EditWave.kt     audio waveform peaks, cached on disk
                    └─ EditPick.kt     system photo picker, audio picker, voice recorder
```

Rules:

- The studio opens only when the camera is closed, so the camera and the video decoder never fight for the phone.
- One project description (JSON) feeds both the preview and the export. What you see is what you export.
- While a live stream is on air, the Studio button is hidden (the app already forces the camera screen).

### Project model

```ts
type StudioProject = {
  id: string; name: string; created: number; changed: number;
  canvas: { width: number; height: number; fps: 30 | 60 };
  clips: StudioClip[];        // main video track, in order
  texts: StudioText[];        // text track
  audio: StudioAudio[];       // music and voice-over tracks
  cover?: string;             // picture for the home screen
};
type StudioClip = {
  id: string; uri: string; kind: 'video' | 'photo';
  start: number; end: number;            // used part of the file, seconds
  speed: number;                         // 0.25 .. 4
  volume: number;                        // 0 .. 2, 0 = muted
  look?: string;                         // LUT id from the camera
  adjust?: { brightness: number; contrast: number; saturation: number; warmth: number };
  transitionIn?: { kind: 'fade' | 'dip-black' | 'slide'; seconds: number };
};
type StudioText = {
  id: string; text: string; at: number; length: number;   // seconds on the timeline
  x: number; y: number; scale: number; turn: number;      // place on the video, 0..1
  font: string; color: string; back?: string; align: 'left' | 'center' | 'right';
};
type StudioAudio = {
  id: string; uri: string; kind: 'music' | 'voice'; title: string;
  at: number; start: number; end: number; volume: number; fadeIn: number; fadeOut: number;
};
```

Every edit is one action (`split`, `trim`, `move`, `setLook`, ...). Undo/redo keeps the last 50 project states. The project is saved after every action, so closing the app loses nothing.

### Native choices

| Need | Choice | Why |
|---|---|---|
| Preview | Media3 `CompositionPlayer` | Plays the same `Composition` that Transformer exports. It is still marked experimental in Media3, so stage 2 starts with a test on the TECNO LJ7. Fallback: ExoPlayer clip by clip with the effects applied to it. |
| Export | Media3 Transformer (already in the app) | No new library, no app size growth. |
| Looks, adjust | `SingleColorLut`, `RgbAdjustment`, `Contrast`, `HslAdjustment` | Same looks as the camera. |
| Speed | `SpeedChangeEffect` + `SonicAudioProcessor` | Keeps the voice pitch. |
| Text | `OverlayEffect` with a bitmap drawn from the text | The same drawing is used in preview and export. |
| Music mix | A second audio sequence in the `Composition` | Transformer mixes the tracks. |
| Timeline gestures | Add `react-native-gesture-handler` and `react-native-reanimated` | Pinch to zoom and drag at 60 fps. Needs one new native build. |
| Gallery | Android system photo picker | Needs no extra permission. |

No FFmpeg. The app size stays about the same.

## UI design plan

The colors below are from the first plan. The studio is now always black with one blue, see "What was built differently". Layout, shapes and track design come from the references.

### Design tokens

| Part | Value |
|---|---|
| Page | `theme.colors.background` |
| Panels (timeline, sheets) | `surface`, raised parts `surfaceVariant` |
| Accent (playhead, selected clip border, Export button) | `primary` |
| Video track | filmstrip pictures, selected border `primary` 2 px |
| Text track | `tertiaryContainer` pill, text `onTertiaryContainer` |
| Music track | `secondaryContainer` pill with waveform |
| Voice track | `primaryContainer` pill with waveform |
| Preview surround | `surfaceVariant` in light, pure black in dark |
| Corners | preview 24, clips 12, pills full round, sheets 28 top |
| Spacing | 4-point grid, 16 page margin |
| Touch size | 48 minimum |
| Type | app font; time codes in tabular numbers |
| Motion | 200 ms ease-out for sheets and tool swaps; spring on clip drag; respects "reduce motion" |

### Screen 1: Studio Home (references 6 and 8)

```
┌──────────────────────────────┐
│ ←   Studio              ⚙    │
│                              │
│ ┌──────────────────────────┐ │
│ │  +  New project          │ │  large primary card
│ └──────────────────────────┘ │
│ From your vlogs         See all
│ [Vlog 1][Vlog 2][Trip]  →    │  folders from useVlog, one tap = new project
│                              │
│ Projects                     │
│ ┌────┐ Sunset training    ⋮  │
│ │img │ 0:42 · edited today   │
│ └────┘                       │
│ ┌────┐ Market walk        ⋮  │
│ └────┘ 1:15 · 24 Dec         │
└──────────────────────────────┘
```

- `⋮` menu: Rename, Duplicate, Delete (with Undo toast).
- Empty state: a picture, "No projects yet", and the New project button.
- New project opens the picker: tabs **This app** (vlog folders, recorded videos) and **Phone** (system picker). Multi-select with numbered order.

### Screen 2: Editor (references 1, 2, 3, 7)

```
┌──────────────────────────────┐
│ ←  Sunset training  1080p▾ [Export] │
│ ┌──────────────────────────┐ │
│ │                          │ │
│ │        PREVIEW           │ │  rounded 24, keeps canvas ratio
│ │      (text can be        │ │  text boxes drag / pinch / turn here
│ │       moved here)        │ │
│ └──────────────────────────┘ │
│  ↶ ↷      ▶  00:03 / 05:10  9:16▾ ⛶ │
│ 0s · · 1s · · 2s · │ · 3s    │  ruler, pinch to zoom
│ [T Opening title ]  │         │  text track
│ +[▓▓▓▓][▓▓▓▓▓▓]⟂[▓▓▓│▓▓]     │  video track, ⟂ = transition
│ [♫ ▂▃▅▂▃▅▂▃▂▅▃▂▃▅▂ ]│        │  music track
│ [🎙 ▂▃▂▅▃ ]          │        │  voice track
│                              │
│ ( ✂ )( T )( ♫ )( ◍ )( ≡ )( ⏱ ) │  pill tool bar
└──────────────────────────────┘
```

- The playhead stays in the middle; the timeline scrolls under it (references 2 and 7).
- Tap a clip to select it. Handles appear at both ends for trimming. Long-press to drag and reorder.
- Tool bar with nothing selected: Add clip, Text, Music, Voice, Canvas.
- Tool bar with a clip selected: Split, Speed, Volume, Look, Adjust, Duplicate, Delete.
- Tool bar with text selected: Edit, Style, Duplicate, Delete.
- The tool bar swaps in place with a short slide; a back chevron on the left returns to the main tools (reference 1).
- Each tool opens a bottom `Sheet` that covers only the timeline, so the preview stays visible.

Tool sheets:

| Tool | Sheet content |
|---|---|
| Text | Keyboard opens at once (reference 6). Then font, color, background, alignment chips. |
| Music | Pick from phone. Then trim, volume, fade in/out sliders. |
| Voice | Large record button; the preview plays while you speak; waveform grows live. |
| Look | Horizontal row of small previews with the camera looks, plus a strength slider. |
| Adjust | Brightness, contrast, saturation, warmth sliders with a reset. |
| Speed | 0.25×, 0.5×, 1×, 2×, 4× chips and a fine slider; shows the new clip length. |
| Transition | Tap the `⟂` mark between two clips: None, Fade, Dip to black, Slide; length 0.2–1.5 s. |

States: loading (filmstrip placeholders shimmer), a missing file (clip shown red with "File missing – replace or remove"), low storage warning before export.

### Screen 3: Export (references 3 and 8)

```
┌──────────────────────────────┐
│ ←  Export                    │
│ ┌──────────────────────────┐ │
│ │        cover frame       │ │
│ └──────────────────────────┘ │
│ Quality   [720p][1080p][4K]  │
│ Frames    [30][60]           │
│ Size about 148 MB · 2.1 GB free │
│ ┌──────────────────────────┐ │
│ │      Export video        │ │
│ └──────────────────────────┘ │
│ ── while exporting ──        │
│        ◔ 62 %  0:23 left     │
│        [Cancel]              │
│ ── when done ──              │
│  Saved to gallery ✓          │
│  [Share] [Open] [Back to project] │
└──────────────────────────────┘
```

Export keeps running if the user goes back to the camera, the same way the vlog export does today.

### Camera view change

One icon button (animated Lucide `Clapperboard`) next to the gallery button. It is hidden while recording or streaming.

## Stages

Each stage ends with something you can test on the phone.

| Stage | Content | Done when |
|---|---|---|
| 0 | Gesture and animation libraries, `studio` screen in `App.tsx` (lazy), camera button, project model, storage | Button opens an empty Studio Home and back works |
| 1 | Home, pickers (app clips, phone gallery), project list actions | A project can be created, renamed, deleted and survives an app restart |
| 2 | Editor shell: `EditPlayer` preview, filmstrip, ruler, playhead, zoom, trim, split, reorder, delete, duplicate, undo/redo | A 5-clip project plays through its cuts without a stall |
| 3 | Export screen and `EditExport` | Exported MP4 matches the preview and is in the gallery |
| 4 | Text and captions | Text placed in the preview is at the same place in the export |
| 5 | Music, voice-over, clip volume, waveforms | Music and voice are mixed and in sync in the export |
| 6 | Looks and adjust | A look in the studio matches the same look in the camera |
| 7 | Speed and transitions | Speed keeps pitch; fade and dip-to-black work |

Stage 7 note: Fade and Dip to black are simple. Slide needs two video layers playing at once, which Media3 supports only in a limited way. It is built last and may be dropped from version 1 if the test phone cannot keep up.

## Risks

| Risk | Plan |
|---|---|
| `CompositionPlayer` is experimental and may stutter on the TECNO LJ7 | Test first in stage 2. Fallback: ExoPlayer clip by clip. |
| Phone gallery videos in odd formats (HEVC 10-bit, HDR, variable frame rate) | Convert to SDR on import when needed; show a clear message when a file cannot be used. |
| Memory with many 4K clips | Filmstrip pictures are small and cached; preview decodes at screen size. |
| New native libraries need a new build | One build at stage 0. |
| `CameraScreen.tsx` and `VlogLibrary.tsx` have uncommitted changes | The camera button is a small, separate edit; the changes are kept. |

## Tests

- Unit tests for the model: split, trim, move, undo/redo, timeline time ↔ file time with speed.
- Phone test after each stage on the TECNO LJ7, flash and torch off.
- `npm run typecheck` after each stage.
