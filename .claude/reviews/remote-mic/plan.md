# Plan: Remote Mic (use another phone as a microphone)

Date: 2026-12-26 · Status: waiting for approval (Approval 1) · Mocks approved: `design/app-add-source-mock.html`, `design/web-mic-mock.html`

## 1. Confirmed requirements

- Any phone (iPhone or Android) can be used as a mic **without installing an app**. It opens a web page in Safari or Chrome.
- The web page is hosted on **Vercel** (HTTPS is needed for mic access in Safari).
- In the Camera app: **Settings › Video › Microphone** gets an "Other phones" group with **+ Add new source**, which opens the connect panel (QR code or 6-digit code).
- **Mono or Stereo** can be chosen in the app and on the web page. Both use 48 kHz.
- **Live sound plus a full-quality copy:** the live stream is recorded into the clip. After you stop, the phone's clean copy is sent over and replaces the live sound.
- Both phones must be on the **same Wi‑Fi** (or one phone's hotspot).

Out of scope for v1: connecting over the internet (needs a TURN server), more than one remote phone at a time, and iOS builds of the Camera app.

## 2. How it works

```
 iPhone (Safari)                    Vercel                         Camera app (Android)
 remotemic.vercel.app       /api/room (connection helper)          Settings › Microphone
 ─────────────────          ────────────────────────────           ───────────────────────
                       ◄─────  1. app creates room 482915  ─────── Add new source → QR code
 2. scan QR / type code ──► reads app's offer
 3. allow mic, send answer ──► stores answer  ────────────────────► 4. app reads answer
 ════════════ 5. direct WebRTC link over Wi‑Fi (no server in the middle) ═════════════
 audio track (Opus, live)  ─────────────────────────────────────────► into ClipWriter
 data channel: start/stop, level, full-quality WAV  ◄──────────────►  swap audio after stop
```

- **WebRTC** is the only way a Safari page can send live sound to another device: a page loaded over HTTPS is not allowed to open a plain `ws://` link to a local IP address.
- The **connection helper** only passes two small text messages (offer and answer). It never sees the audio, and the audio is always encrypted (DTLS-SRTP).
- **Simple handshake:** each side gathers all its network addresses first, then sends a single message. That means 2 HTTP calls and no long-running server, which suits Vercel's short-lived functions.

## 3. Parts to build

### A. Connection helper (Vercel, `remote-mic-web/api/`)
| Endpoint | Does |
|---|---|
| `POST /api/room` | App sends its offer. The helper returns a 6-digit code and a secret. The room expires after 10 minutes. |
| `GET /api/room/:code` | Web page fetches the offer. This works once only (the room is then marked taken). |
| `POST /api/room/:code/answer` | Web page sends its answer. |
| `GET /api/room/:code/answer?secret=` | App asks for the answer every second until it arrives. |

- Storage: **Upstash Redis** (free tier, added from the Vercel Marketplace). Keys expire on their own.
- Safety: 6-digit codes, single use, 10-minute expiry, rate limit of 10 tries a minute per IP, and the app must send its secret. No personal data is stored.

### B. Web mic page (Vercel, `remote-mic-web/`)
- Plain **Vite + TypeScript** with no framework, to keep it small and fast on phones. It uses the same look as the mock (black background, orange `#FF9500`).
- Screens, as in the approved mock: join with code → allow mic → live meter → "Recording on camera" with timer → sending the copy.
- `getUserMedia({audio:{echoCancellation:false,noiseSuppression:false,autoGainControl:false,channelCount}})` gives raw, unprocessed sound.
- Live sound: an Opus track at 48 kHz (stereo when chosen; `maxaveragebitrate=256000`).
- **Full-quality copy:** an `AudioWorklet` writes raw 48 kHz PCM to IndexedDB in pieces between the start and stop commands. After stop it is sent as WAV over the data channel in 64 KB pieces, each checked against a checksum, with a progress bar.
- **Wake Lock API** keeps the screen on. If the page is hidden or the screen locks, it shows a clear warning.
- `/c/:code` (the QR link) fills in the code and connects straight away.

### C. Camera app: Android native (`modules/camera-looks`)
- Add `io.github.webrtc-sdk:android` (libwebrtc 125+, which supports an `AudioTrackSink` to get the received sound as raw PCM).
- New `RemoteMic.kt`: creates the WebRTC connection, makes the offer, calls the helper's API, receives the PCM, and reports connection quality.
- New `SoundSource` interface in `ClipWriter.kt`. Today `hear(mic: AudioRecord, …)` at `ClipWriter.kt:361` reads straight from the phone's mic:
  - `PhoneSource` wraps the existing `AudioRecord` code (no change in behavior).
  - `RemoteSource` reads from a ring buffer that `RemoteMic` fills, with a 120 ms jitter buffer. If no sound arrives, it fills the gap with silence so the clip keeps its timing.
- **Sync:** the live sound arrives about 50–150 ms late. The delay is measured from WebRTC stats (`jitterBufferDelay` plus round-trip time / 2), and the audio timestamps are moved back by that amount.
- **Full-quality copy:** after stop, `RemoteMic` receives the WAV, and new `AudioSwap.kt` (MediaExtractor + MediaMuxer) copies the video track unchanged and encodes the WAV to AAC in its place. It lines up using the start command's sample index and the measured delay. If the copy fails or the phone disconnects, the clip keeps its live sound.
- `Microphones.kt`: add kind `"remote"` with key `remote:<name>`. A remote phone appears in the list only while it is connected.
- New `CameraLooksModule` functions: `createRemoteMic(channels)`, `remoteMicStatus` events (waiting / connected / level / quality / lost), `closeRemoteMic()`.

### D. Camera app: React Native UI (`src/features/settings`)
- `pages.tsx` microphone page: add an "Other phones" group, a connected-phone row (live dot, Mono/Stereo, Wi‑Fi quality) and an **Add new source** row.
- New `components/AddSourceSheet.tsx`: a bottom sheet with Scan QR / Enter code, Sound (Mono/Stereo), After recording (copy / live only), the QR code (`react-native-qrcode-svg`), a link with a Copy button, steps, waiting status, a connected screen with a meter, and **Use this microphone**.
- New settings: `remoteChannels` (`mono` | `stereo`) and `remoteCopy` (bool).
- Camera screen: if the remote phone disconnects while recording, show a banner ("Remote mic lost — using phone mic"). Recording keeps going on the phone's own mic.
- All icons from Lucide with `AnimatedIcon`, as everywhere else in the app.

## 4. Build order
1. Connection helper and web page (Vercel), tested browser to browser.
2. Native `RemoteMic.kt`, tested with the debug `RemoteMicTestActivity` (like `RecorderTestActivity`).
3. `SoundSource` refactor in `ClipWriter`. Check that the phone mic still behaves exactly as before.
4. Live remote sound in clips, plus sync.
5. Full-quality copy and `AudioSwap.kt`.
6. Settings UI and the add-source sheet, matched against the approved mock.
7. Full device test with your iPhone and the Android phone (flash off).

## 5. Tests
- **Helper API:** room create/read/answer, expiry, single use, wrong secret, rate limit (Vitest).
- **Web page:** state changes, WAV header and checksum, piece sizes (Vitest).
- **Native:** ring buffer underrun → silence; delay math; AudioSwap keeps the video bytes the same and the length within 1 frame (JVM unit tests and the debug activity).
- **On the phones:** iPhone Safari → Android, mono and stereo, a 5-minute clip, a clap test for sync (target under 40 ms), switching Wi‑Fi off in the middle, locking the iPhone in the middle.

## 6. Risks
| Risk | Plan |
|---|---|
| Safari hides local IPs (mDNS) | Mic permission is granted before connecting, which shows real IPs. Google STUN is a backup. |
| The iPhone screen locks and the mic stops | Wake Lock, a warning on the page, and the app falls back to the phone mic. |
| Some routers block devices from talking to each other ("client isolation") | Show "Can't reach the phone — try a hotspot" after 10 s. |
| libwebrtc adds about 8 MB to the APK | Accepted. Only arm64 and armeabi-v7a ABIs. |
| Opus live sound is not as clean as raw | That is what the full-quality copy fixes. |

## 7. What you need to do
- A Vercel account and the project name (for example `remotemic`), and add Upstash Redis from the Vercel Marketplace (free).
- I can make the code and the deploy setup. The first `vercel deploy` and login must be done by you.
