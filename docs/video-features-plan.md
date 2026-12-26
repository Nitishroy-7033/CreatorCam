# Video features plan

Status (26 Dec 2026): all stages are built. The checks under "Still to check" are open, because the phone locked itself during the night.

## Measured (TECNO LJ7)

| Check | Result |
|---|---|
| Saved picture against the picture that went in, 1080p | H.265 44 dB, H.264 47 dB, no colour shift |
| Saved shape against the screen | 16:9, 4:3, 1:1 and Full match |
| 10 camera switches in one clip, with double taps | one playable file, 5 of 392 frames lost, longest gap 98 ms |
| `.cube` table against exact maths | 40 dB at full strength, 45 dB at half |
| Video Portrait, 5 min at 1080p | 29.9 fps, 3 of 9,213 frames lost, battery 39.7 to 40.7 C |
| 20 equal clips joined | 8 s, not encoded again, sound within about 10 ms of the picture from the first clip to the last |
| 3 clips of different shape joined | encoded once, 9.8 s for 13.5 s of video |

## Still to check

- Vlog on the screen: strip, play, reorder, delete with undo, export button, closing the app in between.
- Image Background: pinch, tap to focus and 4K.
- The screen fixes from the last code review: self-timer, quick taps while a clip starts, leaving while a clip is saved.
- 4K with the final code, pause together with a switch, Slow Motion with an imported LUT.
- A real person in Video Portrait, torch, white balance, focus lock, phone held sideways in the app.

## Decisions made while building

- Video is saved as H.265 at 1.3 times the phone maker's bitrate, about 200 MB a minute at 1080p. Both can be changed in the video settings.
- The file has the shape the screen shows.
- Vlogs are always copied to the gallery, also when "save to gallery" is off.
- A vlog stops at 4 GB, the limit of an MP4 made by Android.
- The code landed in `VideoEngine.kt`, `ClipWriter.kt`, `Lut.kt`, `Backdrops.kt`, `ClipPlayer.kt` and `Vlog.kt`. `VideoSteps.kt`, `PersonBlur.kt` and `VlogExport.kt` from the table below were not needed.

## Confirmed requirements

| Topic | Decision |
|---|---|
| Image background | The image fills the frame. The camera sits on top in a circle, rounded box or square that can be dragged and resized. |
| Vlog | Record many clips, then delete, reorder and export one video. A full editor comes later, so the clip list must be saved in a form the editor can reuse. |
| LUTs | The 12 current filters stay. The user can import `.cube` files. A strength slider applies to every look. |
| Placement | Vlog, Video Portrait and Image Background are separate modes. Front/back switching and LUTs work in Video and in all three. |

## What stands in the way today

1. Video mode uses `CameraView` from `expo-camera`. It owns the recorder, and offers no way to change frames or swap the camera mid-recording.
2. The live look is drawn on the preview view only (`LookView`). The recorded file is plain, and is encoded a second time after recording (`applyToVideo`). That costs time and some quality.
3. Portrait blur runs on the CPU on 640x480 pictures. That is good enough for a preview, but not for 1080p recording.

All five features need the same thing: one place where each camera frame can be changed before it reaches both the screen and the file. So that is built first.

    camera (back or front) -> GPU: crop, blur, LUT, layout -> screen
                                                           -> video file
    microphone ------------------------------------------> video file

## Stage 0: Shared video engine

- New `VideoEngine.kt`: takes camera frames, runs a list of GPU steps, and draws the result to the preview and the recorder.
- `StudioView` gains video modes that use it. Video mode moves from `CameraView` to `StudioView`.
- Video must keep everything it has now: pause, torch, zoom, tap focus, focus lock, white balance, mute, front mirroring, stabilization, 720p/1080p/4K, skin smoothing and face shape.
- Slow Motion and Photo stay on `CameraView`.
- First step is a small test on the phone that decides who writes the file:
  - A: CameraX persistent recording plus a `CameraEffect`. Less code, but the API is experimental and developers have reported sound drifting from the picture after a switch.
  - B: our own encoder (`MediaCodec` + `MediaMuxer`). More code, but the encoder never notices a camera change.
  - Use A if it passes the Stage 1 checks. Otherwise use B.
  - **Result (26 Dec 2026, TECNO LJ7): B.** Both gave one playable file after 10 switches, with a 0.4 to 0.55 s pause in the picture at each. But this phone reports microphone times about 0.26 s in the future, which makes the sound late. B corrects that and A gives us no way to.

Done when: a 1080p 30fps clip from the engine matches today's Video mode in size, sound and controls, and drops under 1% of frames over 5 minutes.

Measured (26 Dec 2026): 5 min 10 s at 1080p with the Glam look lost 0.23% of frames, and the sound was complete to the end. 4K lost none in 20 s, but up to half of its frames earlier the same night while the phone was slow. Not checked: torch, white balance, focus lock, a phone held sideways, and face shape on a real face.

## Stage 1: Switch front/back while recording

- The flip button stays visible while recording. A press swaps the camera; the file and the sound keep going.
- The last frame is held, softly blurred, until the new camera delivers its first one. Expect a short pause in the picture; its length is measured on the phone.
- Both cameras are fitted to one output size. If the front camera cannot do 4K, its picture is scaled up.
- Torch turns off on the front camera and comes back with the back one. Zoom resets to 1x.

Done when: 10 switches in one clip give one playable file, with sound within 50 ms of the picture at the end.

## Stage 2: Live LUTs

- New `Lut.kt`: reads `.cube` files (3D, sizes 2 to 64) and turns them into a GPU colour table. The 12 filters become tables too, so there is one path.
- Import uses the Android file picker. Files are copied into the app; broken files give a clear message.
- UI: an Import tile and a strength slider in the filter panel, plus rename and delete for imported LUTs.
- The same table is used for photos, so a photo and a video with one LUT match.
- LUTs are for normal (Rec.709) footage. A LUT made for log footage will look too strong; the import screen says so.

Done when: the preview and the saved file match by eye and by sampled colours, and no second encode runs after recording.

## Stage 3: Image Background mode

- Pick an image from the gallery. It fills the frame (crop to fill).
- The camera shows in a circle, rounded box or square. Drag to move, pinch to resize, with a snap to the corners and centre.
- Zoom moves to the zoom control in this mode, because pinch resizes the shape.
- Moving and resizing also work while recording and are part of the video.
- The shape, place and last image are remembered.

Done when: the saved video matches the preview layout at 720p, 1080p and 4K, with both cameras.

## Stage 4: Video Portrait mode

- A small copy of each frame goes to the person model already in the app (ML Kit selfie). The mask returns to the GPU, is pulled onto real edges and smoothed over time to stop flicker. The blur runs on the GPU at half size.
- The mask may run at 15 to 20 times a second while the video stays at 30. Fast movement can then show a thin edge around the person.
- A blur slider, as in photo Portrait. With nobody in view, nothing is blurred.
- Limited to 1080p. If the phone gets hot or slow, the mask rate drops first, then the blur quality. The recording never stops for this.
- If ML Kit is too slow or too rough, MediaPipe's segmenter is tried next. Google's own figures give about 33 ms per frame on a Pixel 6, so it is not a sure win.

Done when: 1080p holds 28 fps or more for 5 minutes on the TECNO LJ7.

## Stage 5: Vlog mode

- Each press adds a clip. A strip shows the clips with their length and the total time.
- Tap to play, long-press and drag to reorder, delete with undo.
- The project is saved after every clip, so closing the app loses nothing.
- Saved form: a project with an ordered list of clips, each with file, length, start, end, LUT and size. Start and end are unused now; the later editor needs them.
- Export joins the clips with media3 Transformer, which is already in the app. Clips with the same format are joined without a new encode where possible; otherwise they are encoded once at the source bitrate.
- Every clip in a project uses the size and frame rate chosen at its start.
- Vlog includes camera switching and LUTs. It does not include background blur or image background, because those are separate modes.

Done when: 20 clips from both cameras export to one video with sound in step, and a project survives closing the app.

Not in this plan: trimming, music, text, transitions and speed changes. They belong to the full editor.

## Order

0 -> 1 -> 2 -> 3 -> 4 -> 5. Each stage is built, installed on the phone and approved before the next one starts.

- Stage 0 comes first because everything needs it.
- Switching is second because it decides between recorder A and B.
- LUTs and Image Background are simple GPU steps, so they prove the engine before the hard one.
- Video Portrait has the highest risk.
- Vlog is last, so its clips can use a finished recorder.

## Files

| File | Change |
|---|---|
| `modules/camera-looks/.../VideoEngine.kt`, `VideoSteps.kt`, `Lut.kt`, `PersonBlur.kt`, `VlogExport.kt` | new |
| `modules/camera-looks/.../StudioView.kt`, `CameraLooksModule.kt`, `modules/camera-looks/index.ts` | new modes, props and calls |
| `src/features/camera/data/modes.ts` | three new modes, in the More menu by default |
| `src/features/camera/data/filters.ts` | imported LUTs and strength |
| `src/features/camera/CameraScreen.tsx` | flip while recording, Video on `StudioView` |
| `src/features/vlog/`, `src/features/imageBackground/` | new screens and storage |

`CameraScreen.tsx` is already about 1,500 lines, so new UI goes in its own files.

## Risks

| Risk | What we do |
|---|---|
| Video mode loses something it has now | Check the Stage 0 list by hand before removing the old path |
| Sound drifts after a switch | Measured in Stage 0; recorder B is the fallback |
| Heat and dropped frames in Video Portrait | Lower mask rate and blur quality; 1080p limit |
| 4K with LUT is too slow on this phone | Measure it; if it fails, offer LUTs up to 1080p and say so |

## Test phone

TECNO LJ7, Android 16, MT6878, Mali-G615 MC2, about 8 GB memory. Both cameras report FULL level and a top automatic rate of 30 fps. The phone reports support for running both cameras at once. Speeds in this plan are targets; none has been measured yet.

## Next requests (2026-12-26, confirmed with the user)

1. **Bug:** dragging the Background blur ruler changes the mode. The mode swipe must not take drags that start on a ruler or slider.
2. **Vlog:** a Cancel button next to "Joining clips… n%". It stops the join, deletes the half-made file and keeps all clips in the strip.
3. **Pro mode:** ISO, S, EV and WB each open a ruler slider (same look as Background blur) with an Auto button. The ruler replaces the row of number chips.
4. **Dual Video:** 6 layouts: top/bottom, left/right, small front in a corner over a big back, small back over a big front, a circle in a corner, and a swap button. There is a quick layout bar on the camera screen (layout, swap, shape). Settings hold the defaults: the shape for each camera (box, rounded, circle) and a corner-roundness slider. The saved file must match the screen.

Waiting for the "Photo, video, and common settings" session to finish its CameraScreen.tsx edits and phone test before starting.
