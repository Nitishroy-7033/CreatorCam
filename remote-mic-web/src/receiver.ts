// Test stand-in for the Camera app: makes a room, plays the phone's sound,
// and asks for the full-quality copy. Lets the page be tested before the Android side exists.
import './style.css';
import { api } from './api';
import { ICE, gathered, tuneOpus } from './sdp';
import type { Channels, ToApp } from './protocol';
import { crc32 } from './wav';

const app = document.getElementById('app')!;
const log: string[] = [];
let pc: RTCPeerConnection, dc: RTCDataChannel;
let channels: Channels = 'mono';
let level = 0, rtt = 0, recId = '';
let copy: { id: string; bytes: number; crc32: number; got: Uint8Array[]; size: number } | null = null;
const w = window as unknown as Record<string, unknown>;

function say(s: string) {
  log.unshift(`${new Date().toLocaleTimeString()} ${s}`);
  const el = document.getElementById('log');
  if (el) el.textContent = log.slice(0, 30).join('\n');
}

function shell(code: string) {
  app.innerHTML = `<div class="top"><span class="logo">🎥</span>Test camera<span class="pill" id="st"><span class="dot"></span>Waiting</span></div>
  <div class="mid" style="flex:0;padding:24px 0">
    <h1 id="code">${code.slice(0, 3)} ${code.slice(3)}</h1>
    <p class="sub">Open <b>${location.origin}/c/${code}</b> on the other phone.</p>
    <a class="primary" style="text-decoration:none;display:block" href="/c/${code}" target="_blank">Open mic page in a new tab</a>
  </div>
  <div class="card">
    <div class="r">Level<span class="v" id="lvl">–</span></div>
    <div class="r">Round trip<span class="v" id="rtt">–</span></div>
    <div class="r">Channels<span class="v" id="ch">–</span></div>
    <div class="r">Recording<span class="v"><button class="primary" style="padding:8px 14px" id="rec">Start</button></span></div>
  </div>
  <audio id="out" autoplay controls style="width:100%;margin-bottom:12px"></audio>
  <div id="copy"></div>
  <pre id="log" style="font-size:11px;color:#ffffff90;white-space:pre-wrap"></pre>`;
  document.getElementById('rec')!.onclick = toggleRec;
}

function toggleRec() {
  const b = document.getElementById('rec')!;
  if (!recId) {
    recId = `clip-${Date.now()}`;
    dc.send(JSON.stringify({ t: 'start', id: recId }));
    b.textContent = 'Stop';
    say(`start ${recId}`);
  } else {
    dc.send(JSON.stringify({ t: 'stop', id: recId }));
    say(`stop ${recId}`);
    recId = '';
    b.textContent = 'Start';
  }
}

function onMessage(e: MessageEvent) {
  if (typeof e.data !== 'string') {
    if (!copy) return;
    const part = new Uint8Array(e.data as ArrayBuffer);
    copy.got.push(part);
    copy.size += part.length;
    document.getElementById('copy')!.textContent = `Receiving copy ${Math.round((copy.size / copy.bytes) * 100)}%`;
    return;
  }
  const m = JSON.parse(e.data) as ToApp;
  if (m.t === 'level') {
    level = m.v;
    document.getElementById('lvl')!.textContent = '█'.repeat(Math.round(level * 20)).padEnd(20, '·');
    return;
  }
  if (m.t === 'pong') {
    rtt = performance.now() - m.at;
    document.getElementById('rtt')!.textContent = `${rtt.toFixed(0)} ms`;
    return;
  }
  say(JSON.stringify(m));
  if (m.t === 'hello' || m.t === 'channels') {
    channels = m.channels;
    document.getElementById('ch')!.textContent = channels;
  }
  if (m.t === 'copy') copy = { id: m.id, bytes: m.bytes, crc32: m.crc32, got: [], size: 0 };
  if (m.t === 'copyDone' && copy) {
    const all = new Uint8Array(copy.size);
    let at = 0;
    for (const p of copy.got) (all.set(p, at), (at += p.length));
    const ok = all.length === copy.bytes && crc32(all) === copy.crc32;
    const url = URL.createObjectURL(new Blob([all], { type: 'audio/wav' }));
    const secs = (all.length - 44) / (48000 * 2 * (channels === 'stereo' ? 2 : 1));
    document.getElementById('copy')!.innerHTML = `<div class="card"><div class="r">Copy ${ok ? '✓ checksum OK' : '✗ checksum WRONG'}<span class="v">${(all.length / 1e6).toFixed(2)} MB · ${secs.toFixed(1)} s</span></div>
      <audio controls src="${url}" style="width:100%"></audio><a href="${url}" download="${copy.id}.wav" style="color:var(--accent)">Download WAV</a></div>`;
    w.lastCopy = { ok, bytes: all.length, seconds: secs };
    say(`copy ${ok ? 'OK' : 'BAD'} ${all.length} bytes`);
    copy = null;
  }
}

async function start() {
  pc = new RTCPeerConnection(ICE);
  pc.addTransceiver('audio', { direction: 'recvonly' });
  dc = pc.createDataChannel('mic', { ordered: true });
  dc.binaryType = 'arraybuffer';
  dc.onmessage = onMessage;
  dc.onopen = () => {
    say('data channel open');
    setInterval(() => dc.readyState === 'open' && dc.send(JSON.stringify({ t: 'ping', at: performance.now() })), 1000);
  };
  pc.ontrack = (e) => ((document.getElementById('out') as HTMLAudioElement).srcObject = e.streams[0] ?? new MediaStream([e.track]));
  pc.onconnectionstatechange = () => {
    const st = document.getElementById('st')!;
    st.className = `pill ${pc.connectionState === 'connected' ? 'on' : ''}`;
    st.lastChild!.textContent = pc.connectionState;
    say(`connection ${pc.connectionState}`);
  };
  await pc.setLocalDescription(await pc.createOffer());
  await gathered(pc);
  // Always offer stereo Opus: the phone can then send mono or stereo without a new handshake.
  const offer = tuneOpus(pc.localDescription!.sdp, true);
  const want = (new URLSearchParams(location.search).get('ch') as Channels) || 'mono';
  const room = (await api.createRoom({ offer, channels: want, copy: true, name: 'Test camera' }))!;
  shell(room.code);
  w.room = room;
  say(`room ${room.code}`);
  for (;;) {
    const a = await api.readAnswer(room.code, room.secret).catch((e: Error) => (say(e.message), null));
    if (a) {
      await pc.setRemoteDescription({ type: 'answer', sdp: a.answer });
      say('answer received');
      return;
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
}

app.innerHTML = '<div class="mid"><button class="primary" id="go">Make a room</button></div>';
document.getElementById('go')!.onclick = () => start().catch((e) => say(String(e)));
