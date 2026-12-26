import { api } from './api';
import { ICE, gathered } from './sdp';

/**
 * The laptop side of "Stream to Laptop / OBS". Shows the camera phone's picture full size; add this page to OBS as a
 * Browser Source. With ?panel (or the gear that shows when the mouse moves) a control panel changes looks, beauty,
 * camera, exposure, quality and sound on the phone. The phone sends its state back, so phone and panel always match.
 *
 * The link names the phone's pairing id, so it stays the same: the page waits for the phone and reconnects by itself.
 */
const video = document.getElementById('v') as HTMLVideoElement;
const note = document.getElementById('note')!;
const toastEl = document.getElementById('toast')!;
const dock = document.getElementById('dock')!;
const panel = document.getElementById('panel') as HTMLElement;
/** The typed code (k7qm-4xpa) in the form the phone uses (K7QM4XPA). */
const tidy = (raw: string) => (/^[0-9a-f]{32,64}$/.test(raw) || /^\d{6}$/.test(raw) ? raw : raw.toUpperCase().replace(/[^A-Z0-9]/g, ''));
const id = tidy(decodeURIComponent(location.pathname.match(/^\/obs\/([^/?#]+)/)?.[1] ?? ''));
const isPair = id.length > 6;
// The tidy form goes in the address, so the link copied from here is the clean one.
if (id && location.pathname !== `/obs/${id}`) history.replaceState(null, '', `/obs/${id}${location.search}`);

type Camera = {
  filter: string;
  filters: { value: string; label: string }[];
  beauty: Record<string, number>;
  beautyControls: { key: string; name: string }[];
  facing: 'front' | 'back';
  zoom: number;
  maxZoom: number;
  ev: number;
  wb: string;
  wbChoices: string[];
  focusLocked: boolean;
};
type State = { onAir?: boolean; quality: string; fps: number; sound: boolean; mirror: boolean; fpsChoices: number[]; camera: Camera | null };
type Tab = 'look' | 'beauty' | 'camera' | 'stream';

let pc: RTCPeerConnection | null = null;
let ctl: RTCDataChannel | null = null;
let state: State | null = null;
let connected = false;
let dragging = false; // a slider is held: the phone's echo must not move it under the mouse
let tab: Tab = (localStorage.getItem('obs.tab') as Tab) || 'look';
let beautyKey = '';
let snapshot = '';
const stats = { res: '—', fps: '—', mbps: '—', ms: '—' };

// ---------- icons (Lucide shapes) ----------

const ICONS: Record<string, string> = {
  palette: '<circle cx="13.5" cy="6.5" r="1.5"/><circle cx="17.5" cy="10.5" r="1.5"/><circle cx="8.5" cy="7.5" r="1.5"/><circle cx="6.5" cy="12.5" r="1.5"/><path d="M12 2a10 10 0 0 0 0 20 2 2 0 0 0 2-2v-.5a2 2 0 0 1 2-2h2a4 4 0 0 0 4-4C22 7 17.5 2 12 2z"/>',
  sparkles: '<path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/><path d="M19 3v4M17 5h4M5 17v4M3 19h4"/>',
  camera: '<path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3z"/><circle cx="12" cy="13" r="3"/>',
  radio: '<circle cx="12" cy="12" r="2"/><path d="M16.24 7.76a6 6 0 0 1 0 8.49M7.76 16.24a6 6 0 0 1 0-8.49M19.07 4.93a10 10 0 0 1 0 14.14M4.93 19.07a10 10 0 0 1 0-14.14"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  gear: '<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>',
  expand: '<path d="M8 3H5a2 2 0 0 0-2 2v3M21 8V5a2 2 0 0 0-2-2h-3M3 16v3a2 2 0 0 0 2 2h3M16 21h3a2 2 0 0 0 2-2v-3"/>',
  copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  flip: '<path d="M3 12a9 9 0 0 1 15-6.7L21 8M21 3v5h-5M21 12a9 9 0 0 1-15 6.7L3 16M3 21v-5h5"/>',
  mirror: '<path d="M8 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h3M16 3h3a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-3M12 20v2M12 14v2M12 8v2M12 2v2"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/>',
  zoom: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3M11 8v6M8 11h6"/>',
  lock: '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
  temp: '<path d="M14 4v10.54a4 4 0 1 1-4 0V4a2 2 0 0 1 4 0Z"/>',
  mic: '<rect x="9" y="2" width="6" height="12" rx="3"/><path d="M19 10v2a7 7 0 0 1-14 0v-2M12 19v3"/>',
  reset: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5"/>',
  wand: '<path d="m15 4-1 1M19 8l-1 1M21 3l-1 1M18 6l-12 12-3-3L15 3z"/>',
  drop: '<path d="M12 22a7 7 0 0 0 7-7c0-2-1-3.9-3-5.5s-3.5-4-4-6.5c-.5 2.5-2 4.9-4 6.5S5 13 5 15a7 7 0 0 0 7 7z"/>',
  face: '<path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2"/><path d="M8 14s1.5 2 4 2 4-2 4-2M9 9h.01M15 9h.01"/>',
  shrink: '<path d="m15 15 6 6m-6-6v4.8m0-4.8h4.8M9 19.8V15m0 0H4.2M9 15l-6 6M15 4.2V9m0 0h4.8M15 9l6-6M9 4.2V9m0 0H4.2M9 9 3 3"/>',
  chin: '<path d="M12 17V3M6 11l6 6 6-6M19 21H5"/>',
  eye: '<path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/>',
  nose: '<path d="M6 3h12l4 6-10 13L2 9Z"/>',
  wifi: '<path d="M5 13a10 10 0 0 1 14 0M8.5 16.5a5 5 0 0 1 7 0M2 8.82a15 15 0 0 1 20 0M12 20h.01"/>',
  pause: '<rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/>',
  keyboard: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="M6 8h.01M10 8h.01M14 8h.01M18 8h.01M8 12h.01M12 12h.01M16 12h.01M7 16h10"/>',
};
const BEAUTY_ICON: Record<string, string> = { smooth: 'wand', tone: 'drop', brighten: 'sun', slim: 'face', vFace: 'shrink', chin: 'chin', eyes: 'eye', nose: 'nose' };

function icon(name: string, size = 18) {
  const t = document.createElement('template');
  t.innerHTML = `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] ?? ''}</svg>`;
  return t.content.firstChild as SVGElement;
}

// What each built-in look roughly does, for its tile (the phone draws the real one).
const LOOK_CSS: Record<string, string> = {
  Original: 'none',
  Vivid: 'saturate(1.45) contrast(1.1)',
  Warm: 'sepia(.25) saturate(1.2) hue-rotate(-8deg)',
  Cool: 'saturate(1.05) hue-rotate(12deg) brightness(1.04)',
  Golden: 'sepia(.45) saturate(1.35) brightness(1.04)',
  Cinema: 'contrast(1.15) saturate(1.1) sepia(.15) hue-rotate(-12deg)',
  Film: 'contrast(.92) saturate(.85) sepia(.18) brightness(1.06)',
  Fade: 'contrast(.75) saturate(.7) brightness(1.18)',
  Rose: 'sepia(.15) saturate(1.1) hue-rotate(-18deg)',
  Vintage: 'sepia(.6) saturate(.7) contrast(.95)',
  'B&W': 'grayscale(1)',
  Noir: 'grayscale(1) contrast(1.5)',
};
const WB_INFO: Record<string, { name: string; tint: string }> = {
  Auto: { name: 'Auto', tint: 'linear-gradient(135deg,#7fb2ff,#ffd59a)' },
  '2800K': { name: 'Bulb', tint: '#7FB2FF' },
  '3200K': { name: 'Warm light', tint: '#A9C8FF' },
  '4000K': { name: 'Tube', tint: '#D7E3FF' },
  '5500K': { name: 'Sunny', tint: '#FFF4DC' },
  '6500K': { name: 'Cloudy', tint: '#FFD59A' },
  '7500K': { name: 'Shade', tint: '#FFB45C' },
};

// ---------- small helpers ----------

function say(text: string) {
  note.textContent = text;
  note.classList.toggle('off', !text);
}

let toastTimer: ReturnType<typeof setTimeout> | null = null;
function toast(text: string) {
  toastEl.textContent = text;
  toastEl.classList.add('show');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), 1400);
}

function command(c: Record<string, unknown>) {
  if (ctl?.readyState === 'open') ctl.send(JSON.stringify(c));
}

type Kid = Node | string | null | false | undefined;
function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...kids: Kid[]) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'cls') n.className = String(v);
    else if (k === 'style') n.setAttribute('style', String(v));
    else if (k.startsWith('aria') || k === 'title' || k === 'type') n.setAttribute(k === 'ariaLabel' ? 'aria-label' : k === 'ariaPressed' ? 'aria-pressed' : k, String(v));
    else (n as unknown as Record<string, unknown>)[k] = v;
  }
  n.append(...(kids.filter(Boolean) as (Node | string)[]));
  return n;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ---------- connection ----------

async function findOffer() {
  if (!isPair) return api.takeOffer(id);
  for (;;) {
    try {
      const room = await api.pairOffer(id);
      if (room) return room;
    } catch {
      // a network blip: try again
    }
    say('Waiting for the camera · turn on Stream on the phone');
    await sleep(3000);
  }
}

/** No code in the address: a box to type the code shown on the phone. */
function askCode() {
  say('');
  const input = el('input', { cls: 'code-in', placeholder: 'K7QM-4XPA', maxLength: 9, autocomplete: 'off', spellcheck: false, ariaLabel: 'Stream code' }) as HTMLInputElement;
  const go = el('button', { cls: 'code-go', type: 'submit' }, 'Watch');
  const bad = el('div', { cls: 'code-bad' });
  input.addEventListener('input', () => {
    const t = input.value.toUpperCase().replace(/[^A-HJ-NP-Z2-9]/g, '').slice(0, 8);
    input.value = t.length > 4 ? `${t.slice(0, 4)}-${t.slice(4)}` : t;
    bad.textContent = '';
  });
  const form = el(
    'form',
    { cls: 'code-card' },
    el('div', { cls: 'code-ico' }, icon('camera', 26)),
    el('h1', {}, 'Watch your camera'),
    el('p', {}, 'Type the stream code from the phone: Settings → Video → Stream Code'),
    el('div', { cls: 'code-row' }, input, go),
    bad,
  ) as HTMLFormElement;
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const code = tidy(input.value);
    if (code.length !== 8) {
      bad.textContent = 'The code has 8 letters and numbers';
      input.focus();
      return;
    }
    location.href = `/obs/${code}${location.search}`;
  });
  document.body.append(form);
  input.focus();
}

async function connect() {
  if (!id) return askCode();
  try {
    say('Finding the camera…');
    const room = await findOffer();
    if (!room) throw new Error('No answer from the server');
    const code = 'code' in room && typeof room.code === 'string' ? room.code : id;
    const peer = new RTCPeerConnection(ICE);
    pc = peer;
    const stream = new MediaStream();
    peer.ontrack = (e) => {
      stream.addTrack(e.track);
      if (video.srcObject !== stream) video.srcObject = stream;
      void video.play().catch(() => {});
    };
    peer.ondatachannel = (e) => {
      if (e.channel.label !== 'ctl') return;
      ctl = e.channel;
      ctl.onopen = () => command({ hello: true });
      ctl.onmessage = (m) => {
        try {
          const data = JSON.parse(String(m.data));
          if (data.state) {
            state = data.state;
            airNote();
            if (!dragging) draw();
          }
        } catch {}
      };
    };
    let retried = false;
    const again = () => {
      if (retried) return;
      retried = true;
      connected = false;
      ctl = null;
      draw();
      peer.close();
      if (isPair) {
        say('Camera lost · reconnecting');
        setTimeout(connect, 1500);
      } else say('Lost the camera · start the stream again on the phone');
    };
    peer.onconnectionstatechange = () => {
      const st = peer.connectionState;
      if (st === 'connected') {
        connected = true;
        airNote();
        draw();
      } else if (st === 'disconnected') {
        say('Camera out of reach…');
        setTimeout(() => peer.connectionState === 'disconnected' && again(), 6000);
      } else if (st === 'failed' || st === 'closed') again();
    };
    await peer.setRemoteDescription({ type: 'offer', sdp: room.offer });
    await peer.setLocalDescription(await peer.createAnswer());
    say('Connecting over Wi‑Fi…');
    await gathered(peer);
    await api.sendAnswer(code, peer.localDescription!.sdp);
    setTimeout(() => peer.connectionState !== 'connected' && again(), 20_000);
  } catch (e) {
    if (isPair) {
      say(e instanceof Error && /not valid/.test(e.message) ? 'This code is not right · check it on the phone' : 'Reconnecting…');
      setTimeout(connect, 3000);
    } else say(e instanceof Error ? e.message : String(e));
  }
}

// Picture size, frame rate, bit rate and delay, read from the connection every second.
let lastBytes = 0;
let lastAt = 0;
setInterval(async () => {
  if (!pc || !connected) return;
  const report = await pc.getStats();
  report.forEach((s) => {
    if (s.type === 'inbound-rtp' && s.kind === 'video') {
      if (s.frameHeight) stats.res = `${Math.min(s.frameWidth, s.frameHeight)}p`;
      if (s.framesPerSecond) stats.fps = `${Math.round(s.framesPerSecond)}`;
      if (lastAt) stats.mbps = (((s.bytesReceived - lastBytes) * 8) / ((s.timestamp - lastAt) * 1000)).toFixed(1);
      lastBytes = s.bytesReceived;
      lastAt = s.timestamp;
    }
    if (s.type === 'candidate-pair' && s.nominated && s.currentRoundTripTime !== undefined) stats.ms = `${Math.round(s.currentRoundTripTime * 1000)}`;
  });
  drawStats();
}, 1000);

// A small still of the picture every few seconds, for the look tiles.
const grab = document.createElement('canvas');
setInterval(() => {
  if (panel.hidden || tab !== 'look' || !video.videoWidth) return;
  const w = 160;
  const h = Math.round((w * video.videoHeight) / video.videoWidth);
  grab.width = w;
  grab.height = h;
  grab.getContext('2d')!.drawImage(video, 0, 0, w, h);
  snapshot = grab.toDataURL('image/jpeg', 0.7);
  panel.querySelectorAll<HTMLElement>('.thumb').forEach((t) => (t.style.backgroundImage = `url(${snapshot})`));
}, 3000);

// ---------- controls ----------

function fill(input: HTMLInputElement) {
  const min = Number(input.min);
  const max = Number(input.max);
  input.style.setProperty('--p', `${((Number(input.value) - min) / (max - min)) * 100}%`);
}

function slider(o: { name: string; ico?: string; value: number; min: number; max: number; step: number; show: (v: number) => string; send: (v: number) => void; centered?: boolean; reset?: number }) {
  const val = el('span', { cls: 'val' }, o.show(o.value));
  const input = el('input', { type: 'range', min: o.min, max: o.max, step: o.step, value: o.value, ariaLabel: o.name, cls: o.centered ? 'centered' : '' }) as HTMLInputElement;
  input.value = String(o.value);
  fill(input);
  const box = el('div', { cls: `slider${o.value !== (o.reset ?? o.min) ? ' active' : ''}` });
  let last = 0;
  input.addEventListener('pointerdown', () => (dragging = true));
  const done = () => {
    if (!dragging) return;
    dragging = false;
    o.send(Number(input.value));
  };
  input.addEventListener('pointerup', done);
  input.addEventListener('change', () => o.send(Number(input.value)));
  input.addEventListener('input', () => {
    const v = Number(input.value);
    val.textContent = o.show(v);
    fill(input);
    const now = Date.now();
    if (now - last > 80) {
      last = now;
      o.send(v); // live while dragging, a few times a second
    }
  });
  const name = el('span', { cls: 'name' }, o.ico ? icon(o.ico, 16) : null, o.name);
  if (o.reset !== undefined) {
    name.style.cursor = 'pointer';
    name.title = 'Double-click to reset';
    name.addEventListener('dblclick', () => o.send(o.reset!));
  }
  box.append(el('div', { cls: 'row' }, name, val), input);
  return box;
}

function seg<T extends string | number>(choices: { value: T; label: string; ico?: string }[], current: T, pick: (v: T) => void) {
  return el('div', { cls: 'seg', role: 'radiogroup' }, ...choices.map((c) => el('button', { cls: c.value === current ? 'on' : '', ariaPressed: c.value === current, onclick: () => pick(c.value) }, c.ico ? icon(c.ico, 15) : null, c.label)));
}

function toggle(o: { name: string; hint?: string; ico: string; on: boolean; flip: (v: boolean) => void }) {
  return el(
    'button',
    { cls: `toggle${o.on ? ' on' : ''}`, ariaPressed: o.on, onclick: () => o.flip(!o.on) },
    el('span', { cls: 'ico' }, icon(o.ico, 16)),
    el('span', { cls: 'txt' }, o.name, o.hint ? el('small', {}, o.hint) : null),
    el('span', { cls: 'sw' }),
  );
}

function group(label: Kid, ...kids: Kid[]) {
  return el('div', { cls: 'group' }, label ? el('div', { cls: 'label' }, label) : null, el('div', { cls: 'card' }, ...kids));
}

function emptyState(ico: string, text: string) {
  return el('div', { cls: 'empty' }, icon(ico, 34), el('div', {}, text));
}

// ---------- tabs ----------

function lookTab(cam: Camera) {
  const tiles = cam.filters.map((f) =>
    el(
      'button',
      { cls: `look${f.value === cam.filter ? ' on' : ''}`, onclick: () => (command({ filter: f.value }), toast(`Look: ${f.label}`)) },
      el('div', { cls: 'thumb', style: `filter:${LOOK_CSS[f.value] ?? 'saturate(1.2) contrast(1.05)'};${snapshot ? `background-image:url(${snapshot})` : ''}` }),
      f.label,
    ),
  );
  return [el('div', { cls: 'group' }, el('div', { cls: 'label' }, 'Looks', el('span', {}, `${cam.filters.length}`)), el('div', { cls: 'looks' }, ...tiles))];
}

function beautyTab(cam: Camera) {
  if (!beautyKey || !cam.beautyControls.some((b) => b.key === beautyKey)) beautyKey = cam.beautyControls[0]?.key ?? '';
  const any = cam.beautyControls.some((b) => (cam.beauty[b.key] ?? 0) > 0);
  const faces = el(
    'div',
    { cls: 'faces' },
    ...cam.beautyControls.map((b) => {
      const v = cam.beauty[b.key] ?? 0;
      return el(
        'button',
        { cls: `face${b.key === beautyKey ? ' on' : ''}`, onclick: () => ((beautyKey = b.key), draw()) },
        el('span', { cls: 'ring', style: `--v:${v}` }, icon(BEAUTY_ICON[b.key] ?? 'sparkles', 20)),
        b.name.replace('Enlarge ', ''),
        el('span', { cls: 'num' }, v ? `${v}` : 'Off'),
      );
    }),
  );
  const current = cam.beautyControls.find((b) => b.key === beautyKey);
  return [
    group(
      el('span', {}, 'Beauty', ' · ', any ? 'On' : 'Off'),
      faces,
      current &&
        slider({
          name: current.name,
          ico: BEAUTY_ICON[current.key],
          value: cam.beauty[current.key] ?? 0,
          min: 0,
          max: 100,
          step: 1,
          reset: 0,
          show: (v) => (v ? `${v}` : 'Off'),
          send: (v) => command({ beauty: { key: current.key, value: v } }),
        }),
    ),
    el('div', { cls: 'group' }, el('button', { cls: 'ghost', onclick: () => (command({ beautyReset: true }), toast('Beauty off')) }, 'Turn all beauty off')),
  ];
}

function cameraTab(cam: Camera, s: State) {
  const zoomStops = [1, 2, 3, 5].filter((z) => z <= cam.maxZoom);
  return [
    group(
      'Lens',
      seg(
        [
          { value: 'back', label: 'Back', ico: 'camera' },
          { value: 'front', label: 'Front', ico: 'face' },
        ],
        cam.facing,
        (v) => command({ facing: v }),
      ),
      slider({ name: 'Zoom', ico: 'zoom', value: cam.zoom, min: 1, max: Math.max(1.1, cam.maxZoom), step: 0.1, reset: 1, show: (v) => `${v.toFixed(1)}×`, send: (v) => command({ zoom: v }) }),
      el('div', { cls: 'chips' }, ...zoomStops.map((z) => el('button', { cls: `chip${Math.abs(cam.zoom - z) < 0.05 ? ' on' : ''}`, onclick: () => command({ zoom: z }) }, `${z}×`))),
      toggle({ name: 'Mirror front camera', hint: 'Same as the phone screen', ico: 'mirror', on: s.mirror, flip: (v) => command({ mirror: v }) }),
    ),
    group(
      'Exposure',
      slider({ name: 'Brightness', ico: 'sun', value: cam.ev, min: -1, max: 1, step: 0.05, centered: true, reset: 0, show: (v) => (Math.abs(v) < 0.01 ? '0' : v > 0 ? `+${v.toFixed(2)}` : v.toFixed(2)), send: (v) => command({ ev: v }) }),
      toggle({ name: 'Lock focus and exposure', hint: 'Keeps them while you move', ico: 'lock', on: cam.focusLocked, flip: (v) => command({ focusLock: v }) }),
    ),
    group(
      'White balance',
      el(
        'div',
        { cls: 'chips' },
        ...cam.wbChoices.map((w) => {
          const info = WB_INFO[w] ?? { name: w, tint: '#888' };
          return el('button', { cls: `chip${w === cam.wb ? ' on' : ''}`, title: w, onclick: () => command({ wb: w }) }, el('span', { cls: 'dot', style: `background:${info.tint}` }), info.name);
        }),
      ),
    ),
  ];
}

function streamTab(s: State) {
  const clean = `${location.origin}${location.pathname}`;
  const code = id.length === 8 ? `${id.slice(0, 4)}-${id.slice(4)}` : '';
  return [
    group(
      'Quality',
      seg(
        [
          { value: '720p', label: '720p HD' },
          { value: '1080p', label: '1080p Full HD' },
        ],
        s.quality,
        (v) => (command({ quality: v }), toast(`Quality: ${v}`)),
      ),
      seg(s.fpsChoices.map((f) => ({ value: f, label: `${f} fps` })), s.fps, (v) => command({ fps: v })),
    ),
    group('Sound', toggle({ name: 'Send phone mic', hint: 'Reconnects for a moment', ico: 'mic', on: s.sound, flip: (v) => command({ sound: v }) })),
    group(
      'Add to OBS',
      el('ol', { cls: 'steps' }, el('li', {}, 'In OBS, open ', el('b', {}, 'Sources → + → Browser')), el('li', {}, 'Paste the link below'), el('li', {}, 'Set ', el('b', {}, 'Width 1920'), ' and ', el('b', {}, 'Height 1080'))),
      el(
        'div',
        { cls: 'copy' },
        el('code', {}, clean),
        el('button', { cls: 'icon-btn', ariaLabel: 'Copy link', title: 'Copy link', onclick: () => void navigator.clipboard.writeText(clean).then(() => toast('Link copied')) }, icon('copy', 16)),
      ),
    ),
    ...(code
      ? [
      group(
        'Stream code',
        el('div', { cls: 'copy' }, el('code', { cls: 'big' }, code), el('button', { cls: 'icon-btn', ariaLabel: 'Copy code', title: 'Copy code', onclick: () => void navigator.clipboard.writeText(code).then(() => toast('Code copied')) }, icon('copy', 16))),
        el('div', { cls: 'keys' }, 'Open ', el('b', {}, `${location.host}/obs`), ' on any computer and type this code. A new code from the phone stops this one.'),
      ),
        ]
      : []),
    group(
      el('span', {}, 'Keyboard'),
      el('div', { cls: 'keymap' }, el('span', {}, el('kbd', {}, 'Space')), el('span', {}, 'Go live / pause'), el('span', {}, el('kbd', {}, 'H')), el('span', {}, 'Show or hide panel'), el('span', {}, el('kbd', {}, 'F')), el('span', {}, 'Full screen'), el('span', {}, el('kbd', {}, '←'), el('kbd', {}, '→')), el('span', {}, 'Previous / next look'), el('span', {}, el('kbd', {}, 'C')), el('span', {}, 'Flip camera'), el('span', {}, el('kbd', {}, '1'), '–', el('kbd', {}, '4')), el('span', {}, 'Switch tab')),
    ),
  ];
}

// ---------- live / pause ----------

/** Paused streams say so over the picture, so nobody thinks the camera froze. */
function airNote() {
  if (!connected) return;
  say(state && !state.onAir ? 'Paused · press Go Live (Space)' : '');
}

function setAir(on: boolean) {
  command({ onAir: on });
  toast(on ? 'Live · the phone is locked' : 'Paused · the phone is free');
}

function airButton() {
  const on = !!state?.onAir;
  return el(
    'button',
    { cls: `air${on ? ' on' : ''}`, disabled: !connected || !state, title: on ? 'Pause (Space)' : 'Go live (Space)', onclick: () => setAir(!on) },
    icon(on ? 'pause' : 'radio', 16),
    on ? 'Pause' : 'Go Live',
  );
}

// ---------- panel ----------

const TABS: { key: Tab; label: string; ico: string }[] = [
  { key: 'look', label: 'Look', ico: 'palette' },
  { key: 'beauty', label: 'Beauty', ico: 'sparkles' },
  { key: 'camera', label: 'Camera', ico: 'camera' },
  { key: 'stream', label: 'Stream', ico: 'radio' },
];

let statsBox: HTMLElement | null = null;
function drawStats() {
  if (!statsBox) return;
  const items: [string, string][] = [
    [stats.res, 'Picture'],
    [stats.fps, 'FPS'],
    [stats.mbps, 'Mbps'],
    [stats.ms, 'ms'],
  ];
  statsBox.replaceChildren(...items.map(([b, s]) => el('div', { cls: 'stat' }, el('b', {}, connected ? b : '—'), el('span', {}, s))));
}

function setTab(next: Tab) {
  tab = next;
  localStorage.setItem('obs.tab', next);
  draw();
}

function draw() {
  if (panel.hidden) return;
  const old = panel.querySelector('.body');
  const scroll = old?.scrollTop ?? 0;
  statsBox = el('div', { cls: 'stats' });
  const top = el(
    'div',
    { cls: 'top' },
    el(
      'div',
      { cls: 'title' },
      el('h1', {}, 'Camera'),
      el('span', { cls: `pill${connected && state?.onAir ? ' live' : ''}` }, !connected ? 'OFFLINE' : state?.onAir ? 'LIVE' : 'PAUSED'),
      el('button', { cls: 'icon-btn', ariaLabel: 'Full screen', title: 'Full screen (F)', onclick: fullScreen }, icon('expand', 17)),
      el('button', { cls: 'icon-btn', ariaLabel: 'Close controls', title: 'Close (H)', onclick: () => openPanel(false) }, icon('x', 18)),
    ),
    airButton(),
    statsBox,
    el('div', { cls: 'tabs', role: 'tablist' }, ...TABS.map((t) => el('button', { cls: `tab${t.key === tab ? ' on' : ''}`, role: 'tab', ariaSelected: t.key === tab, onclick: () => setTab(t.key) }, icon(t.ico, 18), t.label))),
  );
  let content: Node[];
  if (!state || !connected) content = [emptyState('wifi', 'Controls appear when the camera is connected.')];
  else if (tab === 'stream') content = streamTab(state);
  else if (!state.camera) content = [emptyState('camera', 'Open the camera screen on the phone to change looks, beauty and the camera.')];
  else if (tab === 'look') content = lookTab(state.camera);
  else if (tab === 'beauty') content = beautyTab(state.camera);
  else content = cameraTab(state.camera, state);
  const body = el('div', { cls: 'body', role: 'tabpanel' }, ...content);
  panel.replaceChildren(top, body);
  body.scrollTop = scroll;
  drawStats();
}

function openPanel(open: boolean) {
  panel.hidden = !open;
  document.body.classList.toggle('panel-open', open);
  draw();
}

function fullScreen() {
  if (document.fullscreenElement) void document.exitFullscreen();
  else void document.documentElement.requestFullscreen().catch(() => {});
}

function stepLook(by: number) {
  const cam = state?.camera;
  if (!cam || !cam.filters.length) return;
  const i = cam.filters.findIndex((f) => f.value === cam.filter);
  const next = cam.filters[(i + by + cam.filters.length) % cam.filters.length];
  command({ filter: next.value });
  toast(`Look: ${next.label}`);
}

dock.append(
  el('button', { cls: 'fab', ariaLabel: 'Full screen', title: 'Full screen (F)', onclick: fullScreen }, icon('expand', 20)),
  el('button', { cls: 'fab gear', ariaLabel: 'Camera controls', title: 'Camera controls (H)', onclick: () => openPanel(true) }, icon('gear', 20)),
);
let still: ReturnType<typeof setTimeout> | null = null;
document.addEventListener('mousemove', () => {
  document.body.classList.add('moving');
  if (still) clearTimeout(still);
  still = setTimeout(() => document.body.classList.remove('moving'), 2500);
});
document.addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement || e.ctrlKey || e.metaKey || e.altKey) return;
  const k = e.key.toLowerCase();
  if (k === 'h') openPanel(panel.hidden);
  else if (k === 'f') fullScreen();
  else if (e.key === ' ' && connected && state) setAir(!state.onAir);
  else if (e.key === 'ArrowRight') stepLook(1);
  else if (e.key === 'ArrowLeft') stepLook(-1);
  else if (k === 'c' && state?.camera) command({ facing: state.camera.facing === 'back' ? 'front' : 'back' });
  else if (['1', '2', '3', '4'].includes(k)) {
    if (panel.hidden) openPanel(true);
    setTab(TABS[Number(k) - 1].key);
  } else return;
  e.preventDefault();
});
if (new URLSearchParams(location.search).has('panel')) openPanel(true);

void connect();
