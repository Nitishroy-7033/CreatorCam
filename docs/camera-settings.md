# Camera settings on Android phones, and what Creator Camera uses

Date: 2026-12-31. This list comes from the Android and CameraX documentation (links at the end) and from the code of the app.

Every phone has a different camera. Android tells an app what each camera can do. The app must ask, and must not assume.
The rule of the app from this date: **if the phone cannot do it, the app does not show it, and it picks the best choice that works.**

## Status words

| Word | Meaning |
|---|---|
| Yes | The app has it. |
| New | Added on 2026-12-31. Not tested on a phone yet (see "Checks"). |
| Later | Android gives it to apps. The app does not use it yet. |
| No | Android does not give it to other apps. |

## Which phones can install the app

| Need | Value | Note |
|---|---|---|
| Android version | 7.0 or newer | Some features need a newer version. See "By Android version". |
| System | 64-bit ARM (`arm64-v8a`) | `scripts/release.ps1` builds only this type. A phone with a 32-bit system cannot install the app. Many low-cost phones from before 2021 have a 32-bit system. |
| Graphics | OpenGL ES 3.0 | The video engine needs it. 64-bit phones have it. |

A build for 32-bit phones is possible (see "Later"). It makes the download larger for every phone. The oldest 32-bit phones also do not have OpenGL ES 3.0, so the video modes cannot run there.

## 1. Lenses and zoom

| Setting | Which phones | In the app |
|---|---|---|
| Back camera and front camera | All phones. A tablet can have only one. | Yes. New: with one camera the app starts on it and hides the flip button. |
| Digital zoom, up to 10x | All | Yes |
| Telephoto lens | Phones that join their lenses into one camera. The phone changes the lens while you zoom. | Yes, through the zoom |
| Ultra-wide lens (zoom below 1x, such as 0.6x) | Android 11 and newer, and only where the maker joins the lens into the main camera (Pixel, many Samsung). | New: a button for the lens and a longer zoom ruler show when the camera reports it. The stabilizer uses the wider view. The full-size photo (50 MP) stays for 1x and above. |
| A lens that the phone lists as a separate camera | Many Xiaomi, realme and TECNO phones | Later |
| A lens that the maker hides | Some phones | No |
| Macro (focus as close as the lens can) | Cameras with autofocus | Yes. New: hidden on a camera with fixed focus. |
| Both cameras at the same time | Android 11 and newer, and only where the phone has the system feature `android.hardware.camera.concurrent` and allows the pair | Yes (Dual Video). New: hidden on other phones, with its settings. |

## 2. Photo size and file

| Setting | Which phones | In the app |
|---|---|---|
| Photo sizes of the sensor | All. The app reads the list from the camera. | Yes |
| Full sensor size (50 MP and more) | Phones that list a "high resolution" size | Yes |
| Full size in the official full-sensor list | Android 12 and newer, where the maker fills that list | New (`HdPhoto.find`). Not tested on a phone: the LAVA LXX529 leaves that list empty. |
| Full size that TECNO, Infinix and itel hide | Those phones, Android 10 and newer | Yes (`HdPhoto.find`, experimental) |
| Full size that the maker only states, such as "50M" | Android 9 and newer. Seen on the LAVA LXX529: no list has the size, and the system property `ro.odm.camera.rear.resolution` says `50M`. | New (`HdPhoto.find`). The stated megapixels must fit the largest normal size times 2, 3 or 4 on each side: 4096x3072 and "50M" give 8192x6144. The app asks for that size and reads the size of the photo that it gets. If the photo is smaller, the app does not offer the size again. |
| "Maximum resolution" sensor mode (108 MP, 200 MP) | Android 12 and newer, cameras with `ULTRA_HIGH_RESOLUTION_SENSOR` | Later |
| Shape: 4:3, 16:9, 1:1, Full | All | Yes |
| JPEG quality | All | Yes |
| HEIC photos | Phones with an HEIC encoder | Yes, hidden on other phones |
| RAW (DNG) | Cameras with the RAW ability | Yes, in Pro, shown only where it works |
| Ultra HDR photo (JPEG with a gain map) | Android 14 and newer | Later. The filters must first learn to keep the gain map. |

## 3. Photo processing

| Setting | Which phones | In the app |
|---|---|---|
| HDR from several pictures | All (the app joins them itself) | Yes |
| Night | All (the app joins the pictures itself) | Yes |
| Portrait blur | The phone's own blur where the maker shares it, else the app's own | Yes |
| The maker's other modes: Night, HDR, Auto, Face Retouch | Only phones on the CameraX Extensions list | Later |
| Skin, face shape, makeup, effects and `.cube` looks on a live photo | Android 13 and newer | Yes. New: hidden on older phones in the photo modes. Colour filters and Adjust stay. AI Beauty is then the video camera only. |
| `.cube` looks in the editor | Android 13 and newer | Yes. New: hidden on older phones. |
| The same looks on video | All (the video engine draws them) | Yes |
| Flash: Off, Auto, On, Ring light | Each camera says if it has a light | Yes. New: Auto and On are hidden for a camera without a light. The Flash button is hidden when only Off is left. |
| Strength of the torch | Android 13 and newer, some phones | Later |
| Photos with no delay (zero shutter lag) | Some cameras | Later. The app already uses the fast capture mode. |

Why the looks are hidden before Android 13: the app can put them on a saved photo on every phone. But the live picture and the filter tiles cannot show them there. A look that you cannot see before the shot is not a good choice, so the app does not offer it. See "Later" for the real fix.

## 4. Focus

| Setting | Which phones | In the app |
|---|---|---|
| Autofocus that follows the scene | Cameras with autofocus | Yes |
| Tap to focus, and hold to lock | All with autofocus | Yes |
| Focus peaking | All (the app draws it) | Yes |
| Focus distance by hand, with a slider | Cameras with full manual control | Later |

## 5. Brightness (exposure)

| Setting | Which phones | In the app |
|---|---|---|
| Brighter or darker (EV) | All | Yes |
| ISO and shutter speed by hand | Cameras with manual sensor control. Many low-cost phones do not have it, and many front cameras do not have it. | Yes. New: each camera is asked. A camera without it shows only EV and WB in Pro. Light Trails needs it on the back camera and is hidden without it. |
| Lock of brightness | All | Yes |
| Zebra stripes and histogram | All (the app draws them) | Yes |
| Only ISO or only shutter by hand, the phone does the rest | Android 16 and newer | Later |
| Low Light Boost (brighter live picture and video) | Android 15 and newer, some phones | Later |
| Mains flicker 50 Hz or 60 Hz | All (automatic) | Later, as a choice |

## 6. White and colour

| Setting | Which phones | In the app |
|---|---|---|
| Automatic white, and sun, cloud, lamp | All | Yes |
| Lock of white | All | Yes |
| Colour temperature in kelvin, and tint | Android 16 and newer | Later |
| Filters, effects, `.cube` looks, Adjust | See section 3 | Yes |
| Wide colour (Display P3) | Android 14 and newer, some phones | Later |

## 7. Video

| Setting | Which phones | In the app |
|---|---|---|
| 720p, 1080p, 1440p, 4K | A size needs two things: the camera gives 16:9 pictures of that size, and the phone has an encoder for it. Front cameras often stop at 1080p. Many low-cost phones stop at 1440p: their encoder cannot make 4K files. | Yes. New: each camera shows only its own sizes. A setting above them becomes the best size that works. New: 1440p (Quad HD), for the phones that stop there. |
| 8K | Few phones | Later |
| 20 to 30 pictures a second (24, 25 and 30 on most phones) | The back camera says its steady speeds | Yes. New: the setting is hidden when there is only 30. |
| 60 pictures a second | Many phones | Later. The video engine is made for 30. |
| H.265 and H.264 | H.264: all. H.265: phones with that encoder for 720p and more. | Yes. New: the choice is hidden without H.265, and H.264 is used. |
| Bitrate | The maker's own rate, times Video Quality, or a fixed value from 10 to 100 Mbit/s | Yes. New: Settings shows only the rates that an encoder of the phone takes. A rate above the limit of the encoder goes down to the limit. Before, the recording did not start. |
| H.264 "High" form | Most phones | Yes. New: the app asks for High at the wanted level, then at lower levels, then for the form that the phone prefers, and last without a wish for a changing bitrate. Before, a phone without the wanted level recorded in the other format, or did not record. |
| Stabilization | With a gyroscope: the app's own. Without one: the phone's own, on Android 13 and newer. | Yes |
| Optical stabilization of the lens | Phones with that lens. It is on by itself. | Yes |
| HDR video in 10 bits (HLG, HDR10, Dolby Vision) | Android 13 and newer, cameras with 10-bit output | Later |
| Real slow motion (120 or 240 pictures a second) | Some back cameras | Later. Slow Motion now makes the extra pictures itself, so it works on all phones. |
| Time lapse, pause, camera switch in a clip, recording with the screen off | All | Yes |
| Export of the editor in 720p, 1080p, 1440p or 4K | The sizes that an encoder of the phone takes | Yes. New: only these sizes show. New: 1440p. A ready-made choice that asks for more, such as "Best quality", uses the largest size that works. |

## 8. Sound

| Setting | Which phones | In the app |
|---|---|---|
| Microphone: phone, wired, USB, Bluetooth, other phone | What is connected | Yes |
| Stereo, 48 kHz | All | Yes |
| Noise reduction | Phones with a noise suppressor | Yes, hidden on other phones |
| Microphone volume and level | All | Yes |
| Direction of the microphone (front, back, zoom) | Android 10 and newer, some phones | Later |

## 9. Gallery and files

| Setting | Which phones | In the app |
|---|---|---|
| Save photos and videos to the gallery of the phone | All | Yes |
| Gallery of the app: its own photos and videos, with the photo editor | Android 10 and newer. Older versions do not keep a list of the files of each app. | Yes. New: on Android 9 and older the gallery button opens the gallery app of the phone. |
| Save only the sound of a video, and save a project as a file | Android 10 and newer | Yes, hidden on older phones |

## 10. What an app cannot get

- The picture processing of the maker's own camera app. An app gets it only where the maker shares it as a "camera extension".
- Lenses that the maker does not list.
- More than the hardware level of the camera allows. Android has the levels LEGACY, LIMITED, FULL and LEVEL_3. LEGACY and LIMITED cameras often have no manual control and no RAW.

## By Android version

| Android | What is different in the app |
|---|---|
| 7.0 and 7.1 | Video is H.264 in the form that the phone prefers, not "High". "High" can store pictures in a different order, and the file writer of Android 7 cannot store that. |
| 8.0 to 9 | Video is H.264 "High", with a rule that keeps the pictures in their order (`KEY_LATENCY` 1). |
| 8.0 and older | The small picture of a vlog clip comes from a full-size picture. |
| 9 and older | The gallery button opens the gallery app of the phone. No "Only sound" export, no project file. A full photo size that the phone hides: on Android 9 only the size that the maker states, and nothing on Android 8.1 and older (`HdPhoto.find`). |
| 10 and older | No Dual Video. No ultra-wide lens through the zoom. The Auto bitrate of 1440p starts from 29.5 Mbit/s: Android has no value of the maker for this size before version 11. |
| 12 and older | No skin, face shape, makeup, effects or `.cube` looks on a live photo. No `.cube` looks in the editor. |
| 13 and newer | Everything in this list with "Yes". |

## How the app decides (added 2026-12-31)

`PhoneSupport.kt` asks the phone one time. `phone()` in `src/features/settings/phone.ts` gives the answer to the screens.
`src/features/settings/phoneFit.ts` holds the rules. It has no Android code, so `scripts/phone-fit.test.mjs` tests it on the computer.

| Answer | Asked from | What it hides |
|---|---|---|
| `back`, `front` | List of cameras | The flip button, the start camera |
| `videoBack`, `videoFront` | 16:9 picture sizes of the camera, and the encoders | Video sizes in Settings, the resolution sheet and the top button |
| `encode` | Encoders | Sizes and ready-made choices in the export of the editor |
| `maxRate` | Highest bitrate of the encoders, in Mbit/s | Bitrates in Settings. The Bitrate row when only Auto is left. |
| `hevc` | Encoders | Video file format, HEVC in the export |
| `heic` | HEIC writer | Photo format |
| `dual` | The system feature `android.hardware.camera.concurrent`, and the camera pairs that can run together | Dual Video and its settings |
| `manualBack`, `manualFront` | Manual sensor control of each camera | ISO and shutter in Pro. Light Trails (back camera). |
| `macro` | Closest focus distance of the back camera | Macro |
| `flashBack`, `flashFront` | Light of each camera | Flash choices Auto and On, the Flash buttons |
| `liveLooks` | Android 13 | Looks that a live photo cannot show |
| `gallery` | Android 10 | The gallery of the app. The button opens the gallery app of the phone. |
| `saveFiles` | Android 10 | "Only sound" export, "Save as a file for OneClick" |

Rules:

- If a question fails, the answer is "yes". A feature that shows by mistake is better than one that is gone by mistake.
- Saved settings are fitted when they are read and when they are reset. The saved mode layout is not changed, only filtered.
- A fitted setting never goes up. A video size above the limit becomes the largest size that works. A bitrate above the limit becomes the highest rate that works.
- `maxRate` is the highest rate of the H.264 or the H.265 encoder, whichever takes more. The file writer (`ClipWriter`) still keeps each rate inside the range of the encoder that it really uses.
- The widest zoom does not come from this list. Each camera reports it when it starts, because it can change with the mode.
- The phone logs its answers one time, with the tag `PhoneSupport`. Read them with `adb logcat -s PhoneSupport`.
- 1440p counts only when the camera gives a picture of exactly 2560x1440. For a missing size CameraX gives the next smaller picture. A looser rule would save a smaller picture as 1440p.
- Every video size above 1080p uses the path of the video engine that 4K uses.
- The Auto bitrate of 1440p starts from the value of the maker for Quad HD (Android 11 and newer). Without that value it starts from 29.5 Mbit/s.
- `dual` needs the system feature too. CameraX refuses two cameras without it, also when the phone lists a pair.
- The export of the editor fits its ready-made choices with `exportSize`. "Best quality" is 1440p on a phone that stops there.

## Known limits

- The stabilizer takes a zoom below 1x as the view of an ultra-wide lens. A phone whose only lens reports a zoom below 1x gets a correction that is a little wrong there. No such phone was at hand.
- A RAW photo (DNG) ignores the zoom. Below 1x it can come from a different lens than the JPEG.
- 1440p and 4K with the stabilizer on use a camera picture of the same size. 720p and 1080p use a larger one, so the stabilizer has more room there.
- At 1440p the encoders of the LAVA LXX529 are at their limit with 30 pictures a second. A phone of that kind cannot record 1440p faster.
- The top row keeps the place of a hidden Flash button empty, as it does for its other hidden buttons.

## First start of a new install (fixed 2026-12-31)

Version 1.1.3 closed at the moment a new user allowed the camera. At the next start it worked.
The crash record of the LAVA LXX529 showed it: 2026-12-31 02:19:31, 9 seconds after the install, `Rendered more hooks than during the previous render` in `CameraScreen`.

- Cause: without the camera permission, the camera screen ended early, above nine hooks. With the permission it ran them. React stops an app that runs more hooks than in the drawing before.
- Who had it: a new install, at the first "Allow". An update did not have it, because the permission was there already.
- Since when: the wrong order came into `CameraScreen.tsx` on 2026-12-26 (commit `1125288`), before the first release file was built. The check finds it in each later version of the file. Only the crash of version 1.1.3 was seen in a record.
- Fix: the early end is now below the last hook. The lines for the stream ask for the permission themselves, so the stream gets the same answers as before.
- Check: `scripts/hook-order.test.mjs` looks at every component and hook of the app. It fails on the code of version 1.1.3 (9 places) and passes now. The project has no ESLint, so nothing looked for this before.
- Not seen on a phone yet: a new install of a build with the fix.

## Checks

Run on the computer on 2026-12-31. On that day the work on the full-size photo (see "Photo size and file") came into the same tree.
All results are from the tree with both pieces of work in it:

| Check | Result |
|---|---|
| Type check (`npm run typecheck`) | 0 errors |
| JavaScript tests (`npm test`) | 43 tests, 43 passed. 40 are from before the full-size photo work, 3 came with it. |
| Unit tests of the native module (`:camera-looks:testDebugUnitTest`) | 13 groups, 71 tests, 0 failed, 1 skipped. 68 are from before the full-size photo work, 3 came with it. |
| Full release build for `arm64-v8a` with R8 (`:app:assembleRelease`) | Built at 12:20, as a test copy with its own package name. 3344 modules in the JavaScript bundle. |
| Release file of version 1.1.4 (`npm run release`) | Built and signed at 13:42. It carries version 1.1.4, code 6 and the release key. Its JavaScript bundle is the same as in the test copy (the same SHA-256). The native code was compiled again. |
| Android lint (`:camera-looks:lintDebug`) | 38 errors, 149 warnings. Lint ran again at 14:17 on the code of version 1.1.4. The 38 errors are the same as before the full-size photo work. The one new warning is a style note in `HdPhoto.kt`. None of the errors is on a line that the phone support work added. See the table below. |

After the test copy was built, one line came into `HdPhoto.kt`: the check for Android 9 in `find`. The unit tests ran again with that line at 12:25, with the same result. The release file of version 1.1.4 has that line.

`npm test` now also runs `scripts/hook-order.test.mjs`. See "First start of a new install".

### On a phone

**Nothing in this list with "New" was confirmed on a real phone when this list was written.**
The release file of version 1.1.4 was built on 2026-12-31 before a phone test of these points.
A LAVA LXX529 was connected on 2026-12-31. A test copy of this tree (`com.creatorcamera.app.mptest`, version 1.1.3-mptest) was installed on it at 12:21 for the test of the full-size photo. At 12:23 it was open and it waited for the camera permission.
Only the lists of Android were read from it: the cameras (`dumpsys media.camera`), the encoders (`dumpsys media.player`), the system features and the crash records.

| The LAVA LXX529 says | So the new build should do this there |
|---|---|
| Android 16, 64-bit ARM, MediaTek MT6858 | It installs. Live looks, the gallery of the app and the file saves show. |
| H.264 and H.265 encoders: pictures up to 2560x1440, up to 60 Mbit/s, 30 pictures a second at 1440p | No 4K. The video sizes are 1440p, 1080p and 720p. The bitrates stop at 50 Mbit/s. H.265 shows. |
| Both cameras list 3840x2160, 2560x1440, 1920x1080 and 1280x720 | A saved 4K becomes 1440p on both cameras. Version 1.1.3 offers 4K there. By its code it cannot start a 4K recording on this phone. |
| No system feature `android.hardware.camera.concurrent` | Dual Video and its settings are hidden. |
| Back camera: manual control, RAW, autofocus, a light. Front camera: manual control, RAW, fixed focus, no light | Pro shows ISO and shutter on both cameras. Macro shows. The front camera has the flash choices Off and Ring light only. |
| The zoom starts at 1.0x on both cameras | No button for an ultra-wide lens. |
| Steady speeds of 10, 15, 20, 24 and 30 pictures a second | The speed setting shows 30, 24 and 20, as in version 1.1.3. No 60. |
| Largest photo for apps: 4096x3072 (back), 4208x3120 (front). The switch of MediaTek for the full sensor size is there, but no list of full sizes | The phone states `50M` for the back camera and nothing for the front camera. So the photo sizes of the back camera start with 50MP (8192x6144), and the front camera keeps its normal sizes. |

The right column comes from the lists and the code. It is not a test result.

To check on a phone, in this order:

1. A new install, or the app after "Clear storage": allow the camera at the first start. The app must stay open.
2. Read the answers of the phone with `adb logcat -s PhoneSupport`. Compare them with the table above.
3. On a phone that stops at 1440p: record 1440p in H.265 and in H.264, with and without the stabilizer. The line `ClipWriter` in the log shows the encoder and the bitrate. Then export 1440p from the editor.
4. On a phone with 4K: see that 4K, Pro and Dual Video still show where the phone has them.
5. Not possible on the two test phones (TECNO LJ7, LAVA LXX529): the button for an ultra-wide lens, the paths for Android 12 and older, and an encoder that knows only a steady bitrate.

What a user can notice:

- 4K goes away on a phone that cannot make 4K files, or whose camera gives no 16:9 picture of that size. Before, such a phone showed 4K, and then it did not record or it saved an enlarged picture.
- The bitrate list can get shorter. The line `ClipWriter` in the log shows the rate that a clip really uses.

### Android lint: calls that need a newer Android than 7.0

Lint cannot see a check that is in a different function. Each place in the main code was read:

| Place | Needs | Why an older phone is safe |
|---|---|---|
| `EditFonts.kt:24` (`Typeface.Builder`) | Android 8 | It is inside `runCatching`. An older phone uses the font of the system. |
| `HdPhoto.kt:250`, `:305`, `:319` and `:341`, all in `take` | Android 10 for line 250, Android 9 for the others | `HdPhoto.find` gives nothing below Android 9, so `take` does not run there. The key by name in `take` needs Android 10, and it is inside `runCatching`. |
| `Tuning.kt:72` | Android 10 | It is inside `runCatching`. |
| `Tuning.kt:88` | Android 10 | It runs only after line 72 found the MediaTek key. |
| `VolumeKeys.kt:33` | Android 8 | Android calls this function only from version 8 on. |
| `Vlog.kt` (`getScaledFrameAtTime`) | Android 8.1 | Fixed on 2026-12-31: an older phone uses `getFrameAtTime`. |
| `Gallery.kt` (`loadThumbnail`, the list of own files) | Android 10 | Fixed on 2026-12-31: a clear message in place of a crash, and the gallery button opens the gallery app of the phone. |

The other errors are not about old phones: 18 calls in the test screens of debug builds, 5 missing opt-in marks, 2 permission notes (the camera permission is in the manifest of the app, not of the module), 1 private CameraX function (`setCaptureRequestTemplate`) and 1 constant name.

## Later

In the order of value for "all phones, full quality":

1. Draw the live photo with the video engine. Then skin, face shape, makeup, effects and `.cube` looks work on photos on Android 12 and older.
2. The gallery of the app on Android 9 and older. It needs a different way to find the files of the app.
3. An ultra-wide lens that the phone lists as a separate camera (many Xiaomi, realme and TECNO phones).
4. A phone test of the full-size photo from the official full-sensor list of Android 12 (many Samsung, Xiaomi and Pixel phones). The code is there. The LAVA LXX529 does not fill that list, so the test needs a different phone.
5. A build for phones with a 32-bit system. Decide first if the larger download is acceptable.
6. 60 pictures a second.
7. HDR video in 10 bits (HLG), and Ultra HDR photos.
8. The maker's Night and HDR through CameraX Extensions.
9. Small choices: mains flicker, torch strength, Low Light Boost, kelvin and tint, focus distance by hand, photos with no delay.

## Sources

- [CameraCharacteristics](https://developer.android.com/reference/android/hardware/camera2/CameraCharacteristics)
- [Multi-camera API](https://developer.android.com/media/camera/camera2/multi-camera) and [multi-camera support](https://source.android.com/docs/core/camera/multi-camera)
- [CameraX Extensions API](https://developer.android.com/media/camera/camerax/extensions-api)
- [Ultra HDR](https://source.android.com/docs/core/camera/ultra-hdr) and [CameraX 1.4](https://android-developers.googleblog.com/2024/12/whats-new-in-camerax-140-and-jetpack-compose-support.html)
- [CameraX 1.5: video recording and image capture](https://android-developers.googleblog.com/2025/11/introducing-camerax-15-powerful-video.html)
- [HDR video capture](https://developer.android.com/media/camera/camera2/hdr-video-capture) and [10-bit camera output](https://source.android.com/docs/core/camera/10-bit-camera-output)
- [Preview stabilization](https://source.android.com/docs/core/camera/camera-preview-stabilization)
- [Android 16 beta 2: hybrid auto exposure, colour temperature and tint](https://android-developers.googleblog.com/2025/02/second-beta-android16.html)
- [Low Light Boost](https://android-developers.googleblog.com/2025/12/brighten-your-real-time-camera-feeds.html)
