# Video stabilization plan

Date: 2026-12-27. Status: our own stabilization is built (stages 1 to 3 and 5). Both shake tests passed. Stage 4 checks are still open.

## The problem

The Stabilization setting has no effect on the TECNO LJ7. The phone lists only "off" as a video stabilization mode and has no optical stabilization. The app asks CameraX for stabilization only when the phone offers it, so nothing happens and nobody is told.

## What the phone reports (read on 2026-12-27, back camera)

| Fact | Value | What it means |
|---|---|---|
| Video stabilization modes | off only | Android gives us nothing to switch on. |
| Optical stabilization | none | All correction must be done on the picture. |
| Gyroscope | real sensor (`lsm6dso`) | We can measure how the hand moves. |
| Camera clock | `REALTIME` | Same clock as the sensors, so a frame can be matched with its movement. |
| Time to read one picture, top to bottom | 29.4 ms (one frame) | Fast shakes bend the picture ("jelly"). This must be corrected too. |
| Lens and sensor | 4.09 mm, 5.22 mm wide | About 65 degrees wide view. |
| Frame rate | 30 at most | One frame has 33 ms for all work. |
| Maker's own keys | `eismode`, `previeweis`, `zoomEisMode`; `availableZoomEis` = 0, 1; `antivideoMode` | The stock app may have its own stabilization that we could switch on. Results are below. |

## Stage 0 results (2026-12-27, back camera)

Measured with `SteadyTestActivity` (debug builds only) and `scripts/steady-report.py`. The picture's movement was compared with the gyroscope. A value of 1.0 means no correction; lower means the picture is steadier.

| Maker's key | Roll value | Finding |
|---|---|---|
| none (normal video) | 0.91 to 1.02 | As expected: no correction |
| `com.transsion.antivideoMode` | 0.79 to 0.86 | **Changes the picture.** Smeared borders show that it shifts the picture and leaves the cutting to the app. How well it steadies normal hand shake is not known yet. |
| `com.mediatek.eisfeature.previeweis` | 0.86 to 0.97 | No clear effect |
| `com.mediatek.eisfeature.eismode` | not clear | Up and down value 0.78 and 1.03: no clear effect |
| both of these with `recordState` | 0.74, poor match | Not clear, one run only |
| `com.transsion.zoomEisMode` | none | Do not use: the picture is plain green |
| Android's own setting | not clear | The phone reports it as on, but up and down stays at 1.02 |

These runs were in dim light and mostly with strong shaking (up to 100 degrees a second), so the values are rough.

| Load, 15 seconds each | Time per frame on the engine thread | Frames from camera / in file |
|---|---|---|
| 1080p camera, 1080p file | 2.5 to 3.6 ms | 448 / 448 |
| 4K camera, 1080p file | 2.2 to 3.3 ms | 447 / 448 |
| 4K camera, 4K file | 2.2 to 8.4 ms | 449 / 444 |

This is the engine thread's own time, not the full GPU time. There is room for a 4K camera picture with a 1080p file. 4K files already lose about 1% without stabilization, so 4K needs its own check.

Gyroscope: 208 values a second, no gap longer than 7 ms, normally 2 ms late. It fits the picture best when read about 60 ms after the frame's time. Part of that may be the test's own delay, so the engine needs its own measurement.

### Gentle shake test of `antivideoMode`

Share of the hand shake left in the picture. 1.0 means nothing was removed. Three runs of normal video, two with the key at 1080p, one with the key at 4K, 8 seconds each.

| Movement | Normal video | Key, 1080p | Key, 4K |
|---|---|---|---|
| Up and down, slow (1 to 3 a second) | 1.01 to 1.16 | 0.54 and 0.66 | 0.28 |
| Up and down, fast (3 to 8 a second) | 0.98 to 1.27 | 0.27 and 0.32 | 0.08 |
| Sideways, fast | 0.37 to 1.21 | 0.39 and 0.88 | 0.15 |
| Roll (turning like a steering wheel), slow | 0.39 to 0.89 | 0.94 and 0.95 | 0.82 |

- **It works for up and down shake.** At 4K it passes the 60% goal, at 1080p only for fast shake.
- Sideways looks good at 4K, but the normal video values vary too much to give an exact number.
- **It does not really correct roll.**
- The picture comes about 10 ms later at 1080p and 35 to 40 ms later at 4K.
- 4K rests on one gentle run, so it must be repeated.

**Decision (2026-12-27):** build our own, because it also corrects roll and works on every phone with a gyroscope. The proposal that was not chosen: use `antivideoMode` with a 4K camera picture, and cut the smeared borders in `VideoEngine`. Correct the roll ourselves later, only if clips need it. This replaces stages 1 to 3. They stay below as the fallback for phones without this key.

Open before release: how much border must be cut, whether CameraX passes the key on when the session starts, front camera, zoom, sound sync, heat and lost frames over 5 minutes.

## What is built

- `ShakePath.kt`: turns gyroscope values into a calm path and 8 corrections per picture, from the first sensor line to the last. 7 unit tests.
- `VideoEngine.kt`: the correction is in the shader, where the camera picture is read. So the screen, file, stream, face shape and person blur all see the same steady picture.
- Standard cuts 8% from each side, Cinematic 13%. The plan first said 6% and 12%; simulations with recorded hand shake were clearly better with a little more.
- The camera picture is one size larger than the video (2560x1440 for 1080p), so 1080p keeps its detail. 4K has no larger size.
- Zoom and focus taps are taken into account. Dual Video and Slow Motion stay without it.
- Settings: Standard (default), Cinematic, Off. An old "Auto" becomes Standard. Hidden without a gyroscope.

First measurement on the phone, back camera, strong shaking (21 to 35 degrees a second), 5 seconds each. Share of shake left:

| Movement | Off | Standard | Cinematic |
|---|---|---|---|
| Up and down, slow | 0.94 | 0.23 and 0.37 | 0.22 and 0.30 |
| Up and down, fast | 1.03 | 0.41 and 0.49 | 0.17 and 0.63 |
| Roll, slow | 0.78 | 0.18 and 0.40 | 0.09 and 0.15 |
| Roll, fast | 0.74 | 0.49 and 0.50 | 0.12 and 0.46 |

Only one run with Off was usable. Sideways could not be judged, because the hand also moved sideways.

20 seconds of recording with Cinematic: 1080p 598 of 598 frames, 4K 592 of 598 (the same 1% as without it).

Second test, 8 seconds each, medium to strong hand shake. Movement between 1 and 8 shakes a second, in degrees a second, felt by the gyroscope and left in the picture:

| Run | Up and down | Roll |
|---|---|---|
| Off | 4.0 to 4.3 | 16.3 to 14.3 |
| Standard | 15.6 to 2.0 and 9.4 to 1.4 | 3.9 to 1.4 and 24.6 to 1.6 |
| Cinematic | 19.0 to 2.2 and 27.0 to 5.4 | 5.3 to 1.6 and 26.6 to 2.0 |

- Standard removed 85 to 87% of up and down shake and 64 to 93% of roll. Cinematic removed 80 to 88% and 70 to 92%. The goal was 60%.
- Sideways turning shrinks too, from 1.06 with Off to 0.14 to 0.38. But when the hand tilts, the phone also swings sideways, and that shift stays in the picture. A gyroscope cannot feel it. It shows most with things close by.
- The other Off run lost track of the picture too often to use.
- The time between picture and gyroscope is right: calculated 30 ms, measured 30 to 33 ms.

Still open: walking, straight lines in a real clip, front camera while moving, zoom, Video Portrait and Image Background, sound sync, 5 minutes of heat.

## Recommendation (before stage 0)

Try the maker's own keys first, for a short fixed time. If they do not work, build our own in `VideoEngine`. It already draws every frame on the GPU, for the screen, the file and the live stream, so one correction there covers all three.

## How our own would work

1. Read the gyroscope during video and keep the last second of turns with their times.
2. For each frame, work out how the phone was held at that moment.
3. Smooth that path. Small shakes disappear, a real pan stays.
4. Turn the picture by the difference. A few correction steps from top to bottom also remove the jelly effect.
5. Cut the edges a little, so no empty border shows. Near the limit the correction gets weaker instead of showing a border.

Example: with 10% cut from each side, the picture can be moved about 7 degrees along its long side and 4 degrees along its short side.

## Modes

| Mode | Cut from each side | For |
|---|---|---|
| Off | 0% | Tripod |
| Standard (default) | about 6% | Talking and standing |
| Cinematic | about 12% | Walking |

"Auto" goes, because it has no clear meaning here. A saved "Auto" becomes Standard. The percentages are starting values; stage 0 sets the final ones.

**Sharpness:** a 1080p clip can take a 4K picture from the camera, so the cut costs no real detail. A 4K clip has no spare points and gets a little softer. The app should say so at the 4K choice.

## Limits

- Shake during one picture blurs it. Stabilization cannot remove that blur, which shows most in dim light.
- The gyroscope sees turning, not moving. The up and down of footsteps gets less, but does not disappear.
- The view gets narrower.

## Stages

| Stage | Work | Done when |
|---|---|---|
| 0. Test | Try the maker's keys, half a day at most. Record gyroscope and frame times. Measure GPU time at 1080p and 4K. | We know which way to go, with numbers |
| 1. Movement | `ShakePath.kt`: gyroscope history, path smoothing, limits. No camera needed. | Unit tests pass: still phone, shake, slow pan, fast pan, limit |
| 2. Picture | Correction in `drawCamera`, the same for screen, file and stream. Back camera, Video and Vlog. | A test clip is visibly steadier, no borders |
| 3. Jelly | Correction in steps from top to bottom | Straight lines stay straight during a fast shake |
| 4. Other modes | Front camera, Video Portrait, Image Background. Face shape and person mask must move with the picture. | Each mode checked on the phone |
| 5. Settings | New choices, honest text, 4K note. On a phone without a gyroscope the setting is hidden. | Setting does what it says |

Slow Motion uses another camera view (`expo-camera`) and Dual Video has two cameras. Both stay without stabilization in this plan, and the setting must say so.

## How we check it

- Film the same walk twice, Off and each mode, flash and torch off.
- Follow fixed points through the clip and compare the shake left. Goal: Standard removes at least 60% of small hand shake.
- A slow pan must not lag or jump at the end.
- At most 1% of frames lost in 5 minutes at 1080p and 4K, and the phone no more than 3 C warmer than with Off.
- Sound stays in sync, because frame times do not change.

## Risks

| Risk | Plan |
|---|---|
| Gyroscope and picture are a few ms apart | Measure the offset in stage 0 and store it per phone model |
| 4K is too slow | Offer it at 1080p only and say so |
| Zoom makes shake bigger | Scale the correction with the zoom, and the limit with it |
| Smoothing without a view of the future lags a little in pans | Start with this simple form. Holding back a few frames for the file is smoother, but needs much more memory; only if the simple form is not enough. |
| Maker's keys change with a phone update | Check that they have effect, else use our own |

## Decisions needed

1. Default: Standard on, or Off? Recommended: Standard.
2. Is a slightly softer 4K picture fine when stabilization is on? Recommended: yes, with a note.
