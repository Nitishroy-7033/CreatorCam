# Plan: Phone camera as an OBS webcam

## Goal
Show the phone's camera picture on the laptop, with every look, beauty and filter applied, and add it to OBS
easily. The picture must be clean: no buttons or overlays.

## Confirmed answers
| Topic | Answer |
|---|---|
| Connection | Both: Wi‑Fi (OBS Browser Source) first, USB cable second |
| Quality | Picked in the app: 720p / 1080p, 30 / 60 fps |
| Sound | A switch in the app: on sends the chosen Microphone (phone, wired or the remote iPhone mic) |
| Phone screen | Dims after a few seconds while live; tap to wake |

## How it works
```
Camera -> VideoEngine (looks, beauty, filters on the GPU) -> screen preview
                                                          -> ClipWriter (recording)
                                                          -> NEW StreamOutput -> WebRTC video track -> laptop
```
VideoEngine already draws each finished, filtered frame into extra surfaces (`Output`, used by `record()`).
The stream becomes one more surface of the same kind, so OBS gets exactly what the screen shows.
No UI is drawn into it, because the buttons belong to React Native, not to the engine.

### Path 1: Wi‑Fi through an OBS Browser Source (build first)
1. The phone taps **Stream to OBS**. It makes a WebRTC offer (sendonly video, plus audio when the sound switch is
   on), puts it in a room on the existing site (`creatorcam-mic.vercel.app`, the same room API as the remote mic),
   and shows a link such as `https://creatorcam-mic.vercel.app/obs/482913`.
2. In OBS: **Sources › + › Browser**, then paste the link, set the width and height to the chosen quality, and tick
   "Control audio via OBS".
3. The page at `/obs/<code>` answers the offer. It shows only a full-size `<video>` with a black background: no
   text, no buttons. A small status line appears only while it is connecting.
4. Pairing is remembered, like the remote mic: when OBS reloads the source or the phone app restarts, they find each
   other again by themselves. The OBS link stays the same, so the scene never needs editing.

### Path 2: USB cable (build second)
- The phone also offers the same stream through a local web server on the phone (port 8765).
- On the laptop, `adb forward tcp:8765 tcp:8765` makes `http://localhost:8765` reach it over the cable. A one-click
  helper script (Windows `.cmd`) runs this command and copies the OBS link.
- The same viewer page and WebRTC are used, so the code and the look match the Wi‑Fi path. Only the way the two sides
  find each other changes: no internet is needed.

## Changes by area
**Android native (`modules/camera-looks`)**
- `VideoEngine.kt`: support a stream output surface beside recording (start, stop, change size), with frame pacing
  at 30 or 60 fps.
- New `StreamOut.kt`: WebRTC sender. A `SurfaceTextureHelper` and `VideoSource` take the engine's frames. A hardware
  H.264 encoder is used, with the bitrate set from the quality. Audio comes from the chosen mic (the
  ClipWriter-style reader or the RemoteMic feed) when the switch is on. It shows its state (off, waiting, live,
  lost) and the viewer count.
- New `LocalServer.kt` (USB path): a tiny HTTP server that serves the viewer page and the offer/answer.
- `CameraLooksModule.kt` and `index.ts`: `obsStart(quality, fps, sound)`, `obsStop`, `obsState`, and an `onObs`
  event.

**App (React Native)**
- Settings: a new **Stream to OBS** page with: Start/Stop, the link with Copy and QR, Wi‑Fi or USB, the quality
  picker (720p30, 720p60, 1080p30, 1080p60), the sound switch, and how-to steps for OBS.
- Camera screen: a small "LIVE · OBS" pill. The screen dims after 10 s while streaming, and a tap wakes it. Looks,
  beauty and zoom keep working live.
- Recording a clip during the stream still works.

**Website (`remote-mic-web`)**
- New `obs.html` and `src/obs.ts`: the clean viewer, auto reconnect, no browser mic prompt.
- Room API: allow `kind: "obs"` rooms. The viewer answers and the phone polls, as it does now. Tests are added.

## Risks and limits
- **Heat and battery:** camera, effects and encoder together run warm. Dimming the screen helps. 1080p60 may drop
  frames on weaker phones; the app warns about this.
- **Wi‑Fi quality:** guest or office networks can block phone-to-laptop traffic. The answer then is USB or a hotspot.
- **Delay:** Wi‑Fi about 100–300 ms, USB about 80–150 ms. Use OBS's sync offset to line up an external mic.
- Not in scope: a Windows virtual-webcam driver (so Zoom or Teams see it as a camera). OBS's own **Virtual Camera**
  button already does that once the source is in OBS.

## Build order and checks
1. Engine stream output plus the WebRTC sender; a viewer page on a laptop browser (picture only, 720p30).
2. Quality picker, the sound switch, and the remembered pairing for the OBS link.
3. The Settings page and the LIVE pill with dimming. Design mock first, for approval.
4. The USB path: local server plus the helper script.
5. Test on your phone with OBS: the looks match the screen, the delay, a 30-minute heat test, and a reconnect after an
   OBS reload. Flash stays off.
