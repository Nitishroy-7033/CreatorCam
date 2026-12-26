import './style.css';
import { api, type Offer } from './api';
import { icon } from './icons';
import { ICE, gathered } from './sdp';
import { PIECE_BYTES, type Channels, type ToApp, type ToPage } from './protocol';
import { crc32, interleave, wavFile } from './wav';
import workletUrl from './capture-worklet.ts?worker&url';

type Screen = 'join' | 'allow' | 'connecting' | 'live' | 'lost' | 'error' | 'rejoin';

/** The camera this phone was last connected to, so it can come back by itself. */
type Saved = { pair: string; name: string };
const SAVED_KEY = 'remote-mic.camera';
function saved(): Saved | null {
  try {
    const v = JSON.parse(localStorage.getItem(SAVED_KEY) ?? 'null') as Saved | null;
    return v && /^[0-9a-f]{32,64}$/.test(v.pair) ? v : null;
  } catch {
    return null;
  }
}
function remember(v: Saved | null) {
  try {
    if (v) localStorage.setItem(SAVED_KEY, JSON.stringify(v));
    else localStorage.removeItem(SAVED_KEY);
  } catch {
    /* private mode: just no auto rejoin */
  }
}

const app = document.getElementById('app')!;
const S = {
  screen: 'join' as Screen,
  code: location.pathname.match(/^\/c\/(\d{6})/)?.[1] ?? '',
  step: '',
  channels: 'mono' as Channels,
  copy: true,
  camera: 'Camera',
  muted: false,
  rec: null as null | { id: string; t0: number },
  sending: null as null | number,
  error: '',
  awake: false,
  wasHidden: false,
  /** Connection strength, 0 (lost) to 4 (strong); -1 while still measuring. */
  bars: -1,
  rtt: 0,
  sheet: false,
};
if (S.code) S.screen = 'allow';

let pc: RTCPeerConnection | undefined;
let dc: RTCDataChannel | undefined;
let stream: MediaStream | undefined;
let ctx: AudioContext | undefined;
let source: MediaStreamAudioSourceNode | undefined;
let analyser: AnalyserNode | undefined;
let capture: AudioWorkletNode | undefined;
let wake: { release(): Promise<void> } | undefined;
let rate = 48_000;
let pieces: Int16Array[] = [];
const levels = new Array<number>(20).fill(0);

// ───────────────────────── rendering ─────────────────────────

const head = () => {
  const [cls, txt] =
    S.screen === 'live'
      ? S.rec
        ? ['rec', `Recording on ${esc(S.camera)}`]
        : ['on', `Connected to ${esc(S.camera)}`]
      : S.screen === 'lost' || S.screen === 'error'
        ? ['bad', 'Not connected']
        : S.screen === 'connecting' || S.screen === 'rejoin'
          ? ['', S.screen === 'rejoin' ? 'Reconnecting…' : 'Connecting…']
          : ['', 'Not connected'];
  return `<div class="top"><span class="logo">${icon('mic', 'pop', 18)}</span>Remote Mic<span class="pill ${cls}" role="status"><span class="dot"></span>${txt}</span></div>`;
};

function esc(s: string) {
  return s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

function render() {
  if (S.screen === 'rejoin') {
    app.innerHTML = `${head()}<div class="mid"><div class="big-ico">${icon('wifi', 'pulse', 40)}</div>
      <h1>Reconnecting to ${esc(S.camera)}</h1>
      <p class="sub">${esc(S.step || 'Waiting for the camera phone. Open its app on the same Wi‑Fi; this phone joins by itself.')}</p>
      <span class="spinner" style="margin:18px auto"></span>
      <button class="ghost" id="forget">Stop and forget this camera</button></div>
      <p class="hint">Keep this page open and the screen on.</p>`;
    app.querySelector<HTMLButtonElement>('#forget')!.onclick = () => {
      remember(null);
      location.assign('/');
    };
    return;
  }
  const known = saved();
  if (S.screen === 'join' && known) {
    app.innerHTML = `${head()}<div class="mid"><h1>${esc(known.name)}</h1>
      <p class="sub">This phone was the microphone for ${esc(known.name)}. Tap to connect again: no code needed.</p>
      <button class="mic" id="back" aria-label="Reconnect">${icon('mic', 'pulse', 64)}</button>
      <button class="ghost" id="other" style="margin-top:22px">Use a code for another camera</button></div>
      <p class="hint">Both phones must be on the same Wi‑Fi.</p>`;
    app.querySelector<HTMLButtonElement>('#back')!.onclick = () => void comeBack(known);
    app.querySelector<HTMLButtonElement>('#other')!.onclick = () => {
      remember(null);
      render();
    };
    return;
  }
  if (S.screen === 'join') {
    const boxes = Array.from({ length: 6 }, (_, i) => `<span class="${i === S.code.length ? 'f' : ''}">${S.code[i] ?? ''}</span>`).join('');
    app.innerHTML = `${head()}<div class="mid"><h1>Join a camera</h1>
      <p class="sub">Scan the QR code on the camera phone, or type the 6‑digit code shown there.</p>
      <label class="code" aria-label="6-digit code">${boxes}<input id="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" value="${S.code}"></label>
      <button class="primary" id="go" ${S.code.length === 6 ? '' : 'disabled'}>Connect</button></div>
      <p class="hint">Both phones must be on the same Wi‑Fi.</p>`;
    const input = app.querySelector<HTMLInputElement>('#code')!;
    input.focus();
    input.oninput = () => {
      S.code = input.value.replace(/\D/g, '').slice(0, 6);
      render();
    };
    app.querySelector<HTMLButtonElement>('#go')!.onclick = () => {
      S.screen = 'allow';
      render();
    };
    return;
  }
  if (S.screen === 'allow' || S.screen === 'connecting') {
    const busy = S.screen === 'connecting';
    app.innerHTML = `${head()}<div class="mid"><h1>${busy ? 'Connecting…' : 'Allow the microphone'}</h1>
      <p class="sub">${busy ? esc(S.step) : 'Tap the mic. Your browser will ask for access: tap “Allow” so the camera can hear this phone.'}</p>
      <button class="mic" id="mic" ${busy ? 'disabled' : ''} aria-label="Allow microphone and connect">${busy ? '<span class="spinner"></span>' : icon('mic', 'pulse', 64)}</button>
      <p class="sub" style="margin-top:22px">Code ${S.code.slice(0, 3)} ${S.code.slice(3)}</p></div>`;
    if (!busy) app.querySelector<HTMLButtonElement>('#mic')!.onclick = connect;
    return;
  }
  if (S.screen === 'lost' || S.screen === 'error') {
    const lost = S.screen === 'lost';
    app.innerHTML = `${head()}<div class="mid"><div class="big-ico bad">${icon(lost ? 'wifi' : 'alert', 'shake', 40)}</div>
      <h1>${lost ? 'Connection lost' : 'Could not connect'}</h1><p class="sub">${esc(S.error)}</p>
      <button class="primary" id="again">Join again</button></div>
      <p class="hint">Make a new code on the camera phone, then join with it.</p>`;
    app.querySelector<HTMLButtonElement>('#again')!.onclick = () => location.assign('/');
    return;
  }
  // live: one big button, the rest tucked into a sheet
  const locked = !!S.rec || S.sending != null;
  app.innerHTML = `<div class="top"><span class="logo">${icon('mic', 'pop', 18)}</span><span class="who">${esc(S.camera)}</span>
      <span class="sig" id="sig" role="status">${signal()}</span></div>
    <div class="mid">
      ${S.wasHidden ? `<div class="warn-box">${icon('alert', 'shake', 20)}<span>This page was in the background. The sound may have stopped for a moment.</span></div>` : ''}
      <button class="mic ${S.muted ? 'muted' : 'live'} ${S.rec ? 'rec' : ''}" id="mute" aria-pressed="${S.muted}" aria-label="${S.muted ? 'Unmute' : 'Mute'}">
        <span class="ring" id="ring"></span>${S.muted ? icon('micOff', 'pop', 56) : icon('mic', 'pop', 56)}</button>
      <div class="status" id="status"></div>
      <div class="meter" id="meter">${'<i></i>'.repeat(levels.length)}</div>
      ${S.sending != null ? `<div class="bar"><i id="sent" style="width:${Math.round(S.sending * 100)}%"></i></div>` : ''}
      <p class="tap">${S.muted ? 'Tap to turn the mic back on' : 'Tap to mute'}</p>
    </div>
    <div class="foot">
      ${S.awake ? '' : `<span class="nudge">${icon('sun', 'pulse', 14)}Keep the screen on</span>`}
      <button class="gear" id="more" aria-label="Settings">${icon('settings', 'turn', 20)}</button>
    </div>
    ${S.sheet ? sheet(locked) : ''}`;
  app.querySelector<HTMLButtonElement>('#mute')!.onclick = toggleMute;
  app.querySelector<HTMLButtonElement>('#more')!.onclick = () => {
    S.sheet = true;
    render();
  };
  // The dim backdrop and the close button both close the sheet; taps inside the sheet do not.
  app.querySelectorAll<HTMLElement>('[data-close]').forEach(
    (b) =>
      (b.onclick = (e) => {
        if (b.classList.contains('scrim') && e.target !== b) return;
        S.sheet = false;
        render();
      }),
  );
  app.querySelectorAll<HTMLButtonElement>('[data-ch]').forEach((b) => (b.onclick = () => changeChannels(b.dataset.ch as Channels)));
  drawStatus();
}

const STRENGTH = ['Reconnecting…', 'Weak', 'Fair', 'Good', 'Strong'];

/** Four bars like a phone's signal icon, plus one word. */
function signal() {
  const n = S.bars;
  const bars = [1, 2, 3, 4].map((i) => `<i class="${n >= i ? 'on' : ''}" style="height:${i * 25}%"></i>`).join('');
  const tone = n < 0 ? '' : n <= 1 ? 'bad' : n === 2 ? 'mid' : 'good';
  return `<span class="bars ${tone}">${bars}</span>${n < 0 ? 'Checking' : STRENGTH[n]}`;
}

function sheet(locked: boolean) {
  const row = (label: string, value: string) => `<div class="r">${label}<span class="v">${value}</span></div>`;
  return `<div class="scrim" data-close><div class="sheet" role="dialog" aria-label="Settings">
      <div class="sheet-head"><b>Settings</b><button data-close aria-label="Close">${icon('x', 'pop', 20)}</button></div>
      <div class="r">Sound<div class="seg" role="radiogroup">${(['mono', 'stereo'] as const)
        .map((c) => `<button role="radio" aria-checked="${c === S.channels}" class="${c === S.channels ? 'on' : ''}" data-ch="${c}" ${locked ? 'disabled' : ''}>${c === 'mono' ? 'Mono' : 'Stereo'}</button>`)
        .join('')}</div></div>
      ${locked ? '<p class="note">Sound can be changed when the camera is not recording.</p>' : ''}
      ${row('Connection', `${signal()}${S.bars > 0 ? ` · ${Math.round(S.rtt)} ms` : ''}`)}
      ${row('Full-quality copy', S.copy ? 'Sent after each clip' : 'Off')}
      ${row('Screen', S.awake ? 'Kept awake' : 'Keep it on')}
      <p class="note">Keep this page open. Locking the phone stops the mic.</p>
    </div></div>`;
}

function drawStatus() {
  const el = document.getElementById('status');
  if (!el) return;
  if (S.sending != null) el.innerHTML = `${icon('upload', 'bob', 16)}Sending full-quality copy… keep this page open`;
  else if (S.rec) {
    const s = Math.floor((Date.now() - S.rec.t0) / 1000);
    el.innerHTML = `<span style="color:var(--rec)">●</span> REC ${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
  } else el.innerHTML = S.muted ? 'Muted' : '<span class="live-dot"></span>Live';
}

// ───────────────────────── audio ─────────────────────────

function getMic(ch: Channels) {
  return navigator.mediaDevices.getUserMedia({
    audio: {
      channelCount: { ideal: ch === 'stereo' ? 2 : 1 },
      sampleRate: { ideal: 48_000 },
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
    },
  });
}

async function wire(s: MediaStream) {
  ctx ??= new AudioContext({ sampleRate: 48_000 });
  if (ctx.state === 'suspended') await ctx.resume();
  if (!capture) {
    await ctx.audioWorklet.addModule(workletUrl);
    capture = new AudioWorkletNode(ctx, 'capture', { numberOfOutputs: 1, channelCountMode: 'explicit', channelCount: 2 });
    capture.port.onmessage = (e: MessageEvent<{ rate?: number; chans?: Float32Array[] }>) => {
      if (e.data.rate) rate = e.data.rate;
      if (e.data.chans) pieces.push(interleave(pick(e.data.chans)));
    };
    const silent = ctx.createGain();
    silent.gain.value = 0;
    capture.connect(silent).connect(ctx.destination); // keeps the worklet running
    analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
  }
  source?.disconnect();
  source = ctx.createMediaStreamSource(s);
  source.connect(analyser!);
  source.connect(capture);
}

/** The copy has the channels chosen, whatever the mic gives. */
function pick(chans: Float32Array[]): Float32Array[] {
  if (S.channels === 'mono') return [chans[0]];
  return [chans[0], chans[1] ?? chans[0]];
}

function meterLoop() {
  const buf = new Float32Array(1024);
  let last = 0;
  const tick = (now: number) => {
    if (analyser) {
      analyser.getFloatTimeDomainData(buf);
      let sum = 0;
      for (const v of buf) sum += v * v;
      const db = 20 * Math.log10(Math.sqrt(sum / buf.length) + 1e-9);
      const level = S.muted ? 0 : Math.max(0, Math.min(1, (db + 60) / 60));
      levels.shift();
      levels.push(level);
      document.querySelectorAll<HTMLElement>('#meter i').forEach((b, i) => (b.style.height = `${6 + levels[i] * 94}%`));
      const ring = document.getElementById('ring');
      if (ring) {
        ring.style.opacity = String(level * 0.9);
        ring.style.transform = `scale(${1 + level * 0.12})`;
      }
      if (now - last > 100) {
        last = now;
        send({ t: 'level', v: Math.round(level * 100) / 100 });
        drawStatus();
      }
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

// ───────────────────────── connection ─────────────────────────

function send(m: ToApp) {
  if (dc?.readyState === 'open') dc.send(JSON.stringify(m));
}

function step(text: string) {
  S.step = text;
  render();
}

function fail(message: string, screen: Screen = 'error') {
  S.error = message;
  S.screen = screen;
  S.rec = null;
  render();
}

async function connect() {
  S.screen = 'connecting';
  try {
    step('Waiting for microphone access…');
    ctx = new AudioContext({ sampleRate: 48_000 }); // made inside the tap so Safari lets it play
    try {
      stream = await getMic(S.channels);
    } catch {
      return fail('The microphone is blocked. On iPhone: Settings › Safari › Microphone › Allow. Then reload this page.');
    }

    step('Finding the camera…');
    const room = await api.takeOffer(S.code);
    if (!room) throw new Error('No answer from the server');
    await join(room, S.code);
  } catch (e) {
    failJoin(e);
  }
}

function failJoin(e: unknown) {
  fail(
    e instanceof Error && e.message === 'timeout'
      ? 'The camera phone could not reach this phone. Check both are on the same Wi‑Fi, or turn on a hotspot on one and join it with the other.'
      : e instanceof Error
        ? e.message
        : String(e),
  );
}

/** Connects to one room. The microphone is already open. */
async function join(room: Offer, code: string) {
  {
    S.code = code;
    if (room.pair) remember({ pair: room.pair, name: room.name });
    S.camera = room.name;
    S.copy = room.copy;
    if (room.channels !== S.channels) {
      S.channels = room.channels;
      stream?.getTracks().forEach((t) => t.stop());
      stream = await getMic(S.channels);
    }
    await wire(stream!);

    step('Connecting over Wi‑Fi…');
    pc = new RTCPeerConnection(ICE);
    pc.ondatachannel = (e) => setupChannel(e.channel);
    pc.onconnectionstatechange = watchConnection;
    await pc.setRemoteDescription({ type: 'offer', sdp: room.offer });
    pc.addTrack(stream!.getAudioTracks()[0], stream!);
    stream!.getAudioTracks().forEach((t) => (t.enabled = !S.muted));
    await pc.setLocalDescription(await pc.createAnswer());
    await gathered(pc);
    await api.sendAnswer(code, pc.localDescription!.sdp);

    step('Waiting for the camera…');
    await opened(20_000);
    S.screen = 'live';
    send({ t: 'hello', device: deviceName(), channels: S.channels, rate });
    await keepAwake();
    render();
    if (!looping) meterLoop();
    looping = true;
    qualityLoop();
  }
}
let looping = false;

/** A tap on "connect again" after the page was reloaded: open the mic, then wait for the camera. */
async function comeBack(known: Saved) {
  S.camera = known.name;
  S.screen = 'rejoin';
  S.step = 'Waiting for microphone access…';
  render();
  ctx = new AudioContext({ sampleRate: 48_000 });
  try {
    stream = await getMic(S.channels);
  } catch {
    return fail('The microphone is blocked. On iPhone: Settings › Safari › Microphone › Allow. Then reload this page.');
  }
  void rejoin(known);
}

let rejoining = false;
/**
 * The connection dropped: keep the microphone open and ask every 2 seconds for the camera's next room. The camera
 * makes one by itself when it notices this phone is gone, and again each time the app opens.
 */
async function rejoin(known: Saved) {
  if (rejoining) return;
  rejoining = true;
  S.camera = known.name;
  S.screen = 'rejoin';
  S.step = '';
  S.rec = null;
  S.sending = null;
  S.bars = 0;
  render();
  try {
    while (S.screen === 'rejoin' && saved()?.pair === known.pair) {
      const room = await api.pairOffer(known.pair).catch(() => null);
      if (room) {
        drop();
        try {
          await join(room, room.code);
          return;
        } catch (e) {
          console.warn('rejoin failed, trying again', e);
          S.screen = 'rejoin';
          render();
        }
      }
      await new Promise((r) => setTimeout(r, 2000));
    }
  } finally {
    rejoining = false;
  }
}

/** Closes the old connection but keeps the microphone open. */
function drop() {
  clearTimeout(lostTimer);
  lostTimer = undefined;
  if (dc) {
    dc.onclose = null;
    dc.onmessage = null;
    dc.close();
  }
  if (pc) {
    pc.onconnectionstatechange = null;
    pc.close();
  }
  dc = undefined;
  pc = undefined;
  capture?.port.postMessage({ on: false });
}

/** Lost: come back by itself when this camera is remembered, otherwise show the error. */
function lost(message: string) {
  const known = saved();
  if (known && stream) {
    drop();
    void rejoin(known);
  } else fail(message, 'lost');
}

function opened(ms: number) {
  return new Promise<void>((ok, bad) => {
    const t0 = Date.now();
    const check = () => (dc?.readyState === 'open' ? ok() : Date.now() - t0 > ms ? bad(new Error('timeout')) : setTimeout(check, 100));
    check();
  });
}

let lostTimer: ReturnType<typeof setTimeout> | undefined;
function watchConnection() {
  const st = pc?.connectionState;
  if (st === 'connected') {
    clearTimeout(lostTimer);
    lostTimer = undefined;
  } else if (st === 'disconnected' && S.screen === 'live') {
    S.bars = 0;
    drawSignal();
    render();
    lostTimer ??= setTimeout(() => lost('The camera phone stopped answering. It may have left the Wi‑Fi or closed the app.'), 6000);
  } else if (st === 'failed' || st === 'closed') {
    if (S.screen === 'live') lost('The camera phone stopped answering. It may have left the Wi‑Fi or closed the app.');
  }
}

function setupChannel(ch: RTCDataChannel) {
  dc = ch;
  dc.binaryType = 'arraybuffer';
  dc.bufferedAmountLowThreshold = 256 * 1024;
  dc.onmessage = (e) => {
    if (typeof e.data !== 'string') return;
    let m: ToPage;
    try {
      m = JSON.parse(e.data) as ToPage;
    } catch {
      return;
    }
    if (m.t === 'ping') send({ t: 'pong', at: m.at });
    else if (m.t === 'start') startCopy(m.id);
    else if (m.t === 'stop') void stopCopy(m.id);
  };
  dc.onclose = () => S.screen === 'live' && lost('The camera closed the connection.');
}

function drawSignal() {
  const el = document.getElementById('sig');
  if (el) el.innerHTML = signal();
}

async function qualityLoop() {
  while (pc && S.screen === 'live') {
    const stats = await pc.getStats();
    stats.forEach((r) => {
      if (r.type === 'candidate-pair' && r.nominated && r.state === 'succeeded' && typeof r.currentRoundTripTime === 'number') {
        const ms = r.currentRoundTripTime * 1000;
        S.rtt = ms;
        S.bars = ms < 40 ? 4 : ms < 90 ? 3 : ms < 200 ? 2 : 1;
        drawSignal();
      }
    });
    await new Promise((r) => setTimeout(r, 2000));
  }
}

// ───────────────────────── controls ─────────────────────────

function toggleMute() {
  S.muted = !S.muted;
  stream?.getAudioTracks().forEach((t) => (t.enabled = !S.muted));
  send({ t: 'muted', on: S.muted });
  render();
}

async function changeChannels(ch: Channels) {
  if (ch === S.channels || S.rec || S.sending != null || !pc) return;
  const fresh = await getMic(ch).catch(() => null);
  if (!fresh) return;
  const sender = pc.getSenders().find((x) => x.track?.kind === 'audio');
  await sender?.replaceTrack(fresh.getAudioTracks()[0]);
  stream?.getTracks().forEach((t) => t.stop());
  stream = fresh;
  stream.getAudioTracks().forEach((t) => (t.enabled = !S.muted));
  S.channels = ch;
  await wire(stream);
  send({ t: 'channels', channels: ch });
  render();
}

function startCopy(id: string) {
  pieces = [];
  S.rec = { id, t0: Date.now() };
  capture?.port.postMessage({ on: true });
  send({ t: 'started', id });
  render();
}

async function stopCopy(id: string) {
  capture?.port.postMessage({ on: false });
  S.rec = null;
  if (!S.copy || !dc) {
    pieces = [];
    return render();
  }
  const wav = wavFile(pieces, rate, S.channels === 'stereo' ? 2 : 1);
  pieces = [];
  const count = Math.ceil(wav.length / PIECE_BYTES);
  S.sending = 0;
  render();
  send({ t: 'copy', id, bytes: wav.length, crc32: crc32(wav), pieces: count });
  try {
    for (let i = 0; i < count; i++) {
      while (dc.bufferedAmount > 1024 * 1024) await new Promise((r) => dc!.addEventListener('bufferedamountlow', r, { once: true }));
      if (dc.readyState !== 'open') throw new Error('closed');
      dc.send(wav.slice(i * PIECE_BYTES, (i + 1) * PIECE_BYTES).buffer);
      S.sending = (i + 1) / count;
      const bar = document.getElementById('sent');
      if (bar) bar.style.width = `${Math.round(S.sending * 100)}%`;
    }
    send({ t: 'copyDone', id });
  } catch {
    // The camera keeps its live sound when the copy does not arrive.
  }
  S.sending = null;
  render();
}

// ───────────────────────── screen ─────────────────────────

async function keepAwake() {
  try {
    const nav = navigator as Navigator & { wakeLock?: { request(type: 'screen'): Promise<{ release(): Promise<void> }> } };
    wake = await nav.wakeLock?.request('screen');
    S.awake = !!wake;
  } catch {
    S.awake = false;
  }
}

document.addEventListener('visibilitychange', async () => {
  const hidden = document.visibilityState === 'hidden';
  send({ t: 'hidden', on: hidden });
  if (S.screen !== 'live') return;
  if (hidden) S.wasHidden = true;
  else {
    await keepAwake();
    if (ctx?.state === 'suspended') await ctx.resume();
    render();
    setTimeout(() => {
      S.wasHidden = false;
      render();
    }, 6000);
  }
});

function deviceName() {
  const ua = navigator.userAgent;
  if (/iPhone/.test(ua)) return 'iPhone';
  if (/iPad/.test(ua)) return 'iPad';
  if (/Android/.test(ua)) return 'Android phone';
  return 'Phone';
}

window.addEventListener('pagehide', () => {
  void wake?.release();
  pc?.close();
});

render();
