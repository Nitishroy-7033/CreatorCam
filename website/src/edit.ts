import { adjustMatrix, BLUSH, LIPS, svgMatrix } from './data';
import { icon } from './icons';
import { img, src } from './phone';

type Pick = (group: HTMLElement, run: (b: HTMLButtonElement, i: number) => void) => void;
type Scrub = (id: string, run: (p: number) => void) => unknown;
const $ = <T extends Element = HTMLElement>(s: string, root: ParentNode = document) => root.querySelector<T>(s)!;
const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (a: number, b: number, v: number) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };

/* ---------- AI Beauty ---------- */
export function beauty(pick: Pick, motion: boolean) {
  const pic = $('#face-pic'), lips = $('.lips', pic), cheeks = [...pic.querySelectorAll<HTMLElement>('.cheek')];
  const amount = $<HTMLInputElement>('#face-amount'), wipe = $<HTMLInputElement>('#face-wipe');
  const dots = (list: string[][], on: number) => list.map(([n, c], i) => `<button style="--c:${c}" aria-label="${n}" title="${n}" aria-pressed="${i === on}"></button>`).join('');
  const seg = (list: string[], on: number) => list.map((n, i) => `<button aria-pressed="${i === on}">${n}</button>`).join('');
  $('#lip-dots').innerHTML = dots(LIPS, 0);
  $('#blush-dots').innerHTML = dots(BLUSH, 2);
  $('#lip-style').innerHTML = seg(['Matte', 'Satin', 'Gloss'], 1);
  $('#blush-style').innerHTML = seg(['Round', 'Sweep', 'Sun-kissed'], 0);
  // The picture of the lips holds only light and shade. The colour is laid over it.
  lips.style.setProperty('--lips', `url(${new URL(src('maya-lips'), document.baseURI).href})`);
  const paint = () => {
    const a = +amount.value / 100;
    lips.style.opacity = String(a);
    cheeks.forEach((c) => { c.style.opacity = String(a * 0.85); });
    $('#face-out').textContent = amount.value;
  };
  const lip = (i: number) => lips.style.setProperty('--c', LIPS[i][1]);
  const blush = (i: number) => pic.style.setProperty('--blush', BLUSH[i][1]);
  lip(0); blush(2); paint();
  pick($('#lip-dots'), (_, i) => lip(i));
  pick($('#blush-dots'), (_, i) => blush(i));
  pick($('#lip-style'), (_, i) => { lips.dataset.finish = String(i); });
  pick($('#blush-style'), (_, i) => { pic.dataset.blush = String(i); });
  lips.dataset.finish = '1'; pic.dataset.blush = '0';
  amount.addEventListener('input', paint);
  let touched = !motion;
  const set = (v: number) => pic.style.setProperty('--x', `${v}%`);
  wipe.addEventListener('input', () => { touched = true; set(+wipe.value); });
  set(motion ? 30 : 50);
  if (motion) new IntersectionObserver((e, me) => {
    if (!e[0].isIntersecting) return;
    me.disconnect();
    const t0 = performance.now();
    const go = (t: number) => { if (touched) return; const k = (t - t0) / 1900, v = lerp(92, 46, smooth(0, 1, k)); wipe.value = String(v); set(v); if (k < 1) requestAnimationFrame(go); };
    requestAnimationFrame(go);
  }, { threshold: 0.45 }).observe(pic);
}

/* ---------- photo editor ---------- */
export function photoEditor() {
  const KEYS = [['brightness', 'Brightness', 6], ['contrast', 'Contrast', 14], ['saturation', 'Saturation', 12], ['warmth', 'Warmth', 22], ['fade', 'Fade', 0]] as const;
  const box = $('#fix-pic'), pic = $('.fix-in', box), marks = $('#fix-marks');
  $('#look-defs').insertAdjacentHTML('beforeend', '<filter id="fix-live" color-interpolation-filters="sRGB"><feColorMatrix type="matrix"/></filter>');
  const live = $('#fix-live feColorMatrix');
  $('#fix-sliders').innerHTML = [...KEYS.map(([k, n, v]) => [k, n, k === 'fade' ? 0 : -50, 50, v]), ['tilt', 'Straighten', -15, 15, 0]]
    .map(([k, n, a, b, v]) => `<label>${n}<input type="range" data-k="${k}" min="${a}" max="${b}" value="${v}" /><output>${v}</output></label>`).join('');
  const inputs = [...document.querySelectorAll<HTMLInputElement>('#fix-sliders input')];
  let turn = 0, flip = 1;
  const paint = () => {
    const v = Object.fromEntries(inputs.map((i) => [i.dataset.k, +i.value])) as Parameters<typeof adjustMatrix>[0] & { tilt: number };
    live.setAttribute('values', svgMatrix(adjustMatrix(v)));
    inputs.forEach((i) => { i.nextElementSibling!.textContent = i.value + (i.dataset.k === 'tilt' ? '°' : ''); });
    // Zooms in as far as needed, so a straightened or turned picture never shows empty corners.
    const a = ((v.tilt + turn * 90) * Math.PI) / 180, w = box.clientWidth, h = box.clientHeight, c = Math.abs(Math.cos(a)), s = Math.abs(Math.sin(a));
    pic.style.transform = `rotate(${v.tilt + turn * 90}deg) scale(${Math.max((w * c + h * s) / w, (w * s + h * c) / h)}) scaleX(${flip})`;
  };
  inputs.forEach((i) => i.addEventListener('input', paint));
  $('#fix-turn').addEventListener('click', () => { turn++; paint(); });
  $('#fix-flip').addEventListener('click', () => { flip = -flip; paint(); });
  $('#fix-reset').addEventListener('click', () => { turn = 0; flip = 1; inputs.forEach((i) => { i.value = '0'; }); marks.innerHTML = ''; paint(); });
  const PLACES = [[72, 30], [24, 26], [50, 18], [80, 66], [18, 68], [60, 50]];
  let n = 0;
  const put = (s: string) => { const [x, y] = PLACES[n % PLACES.length]; marks.insertAdjacentHTML('beforeend', `<span style="left:${x}%;top:${y}%;rotate:${((n * 37) % 40) - 20}deg">${s}</span>`); n++; if (marks.children.length > 6) marks.firstElementChild!.remove(); };
  $('#fix-stickers').innerHTML = ['❤️', '🔥', '✨', '😎', '🌸', '📍', '💯'].map((s) => `<button aria-label="Add ${s}">${s}</button>`).join('');
  $('#fix-stickers').addEventListener('click', (e) => { const b = (e.target as HTMLElement).closest('button'); if (b) put(b.textContent!); });
  addEventListener('resize', paint);
  paint();
}

/* ---------- Studio, the video editor ---------- */
const TOTAL = 18;
const CLIPS = [
  { pic: 'beach', small: 'beach-small', at: 0, end: 4, who: 'creator' },
  { pic: 'garlands', small: 'garlands-small', at: 4, end: 7.4, change: 'zoom' },
  { pic: 'food', small: 'food-small', at: 7.4, end: 10.6, change: 'slide' },
  { pic: 'peak', small: 'peak-small', at: 10.6, end: 14.2, change: 'black' },
  { pic: 'night', small: 'night-small', at: 14.2, end: 18, change: 'zoom' },
];
const LAYER = { at: 7.8, end: 11.6 };
const TITLES = [{ text: 'Day one', at: 0.6, end: 3.4 }, { text: 'One last stop', at: 12, end: 16.4 }];
const TOOLS = [['Scissors', 'wiggle'], ['Blend', 'wiggle'], ['Layers', 'pop'], ['Type', 'pop'], ['Magnet', 'wiggle'], ['Music', 'wiggle'], ['Mic', 'wiggle'], ['SlidersHorizontal', 'wiggle'], ['RectangleVertical', 'pop']] as const;
const EXPORTS = [['Smartphone', 'Reels & Shorts', '1080p · 30 fps'], ['MonitorPlay', 'YouTube', '4K · 30 fps'], ['Sparkles', 'Best quality', '4K · up to 60 fps'], ['Feather', 'Small file', '720p · 30 fps']];

/** The same bars for the same `seed`, so a recording and the sound of its clip look alike. */
const wave = (n: number, seed: number) => {
  let d = '';
  for (let i = 0; i < n; i++) { const a = 3 + 17 * Math.abs(Math.sin(i * 0.31 + seed) * Math.sin(i * 1.7 + seed * 3)); d += `M${i * 4 + 2} ${20 - a}V${20 + a}`; }
  return `<svg viewBox="0 0 ${n * 4} 40" preserveAspectRatio="none" aria-hidden="true"><path d="${d}"/></svg>`;
};

export function studio(scrub: Scrub, motion: boolean) {
  const canvas = $('#s-canvas'), rows = $('#s-rows'), line = $('#s-line'), out = $('#s-export'), time = $('#s-time');
  canvas.innerHTML = CLIPS.map((c) => `<div class="s-shot">${img(`${c.pic}-wide`, 'fill')}${c.who ? img(c.who, 'person') : ''}</div>`).join('')
    + `<div class="s-pip">${img('cafe-wide', 'fill')}${img('maya', 'person')}</div>${TITLES.map((t) => `<b class="s-title">${t.text}</b>`).join('')}`;
  const pct = (s: number) => `${(s / TOTAL) * 100}%`;
  const box = (cls: string, at: number, end: number, inner: string) => `<div class="${cls}" style="left:${pct(at)};width:${pct(end - at)}">${inner}</div>`;
  rows.innerHTML = `<div class="s-row r-ruler">${Array.from({ length: TOTAL / 2 }, (_, i) => `<i style="left:${pct(i * 2)}">${i * 2}s</i>`).join('')}</div>
    <div class="s-row r-text">${TITLES.map((t) => box('s-pill', t.at, t.end, `${icon('Type')}${t.text}`)).join('')}</div>
    <div class="s-row r-layer">${box('s-clip', LAYER.at, LAYER.end, `<span class="film" style="background-image:url(${src('cafe-wide')})"></span>`)}</div>
    <div class="s-row r-main">${CLIPS.map((c) => box('s-clip', c.at, c.end, `<span class="film" style="background-image:url(${src(c.small)})"></span>${c.change ? `<em>${icon('Blend', 'wiggle')}</em>` : ''}`)).join('')}</div>
    <div class="s-row r-voice">${box('s-sound', 10.6, 17.2, `${wave(150, 1.4)}<small>${icon('Mic', 'wiggle')}Separate mic</small>`)}</div>
    <div class="s-row r-music">${box('s-sound', 0, TOTAL, `${wave(340, 4)}<small>${icon('Music', 'wiggle')}Music</small>`)}</div>`;
  $('#s-tools').innerHTML = TOOLS.map(([n, m]) => `<span>${icon(n, m)}</span>`).join('');
  $('#s-play').innerHTML = icon('Play');
  out.innerHTML = EXPORTS.map(([i, n, d]) => `<span>${icon(i)}<b>${n}</b><small>${d}</small></span>`).join('');

  const steps = [...document.querySelectorAll<HTMLElement>('.s-steps li')], tools = [...document.querySelectorAll('#s-tools span')];
  const shots = [...canvas.querySelectorAll<HTMLElement>('.s-shot')], pip = $('.s-pip', canvas), titles = [...canvas.querySelectorAll<HTMLElement>('.s-title')];
  const first = $('.r-main .s-clip', rows), rest = [...rows.querySelectorAll<HTMLElement>('.r-main .s-clip')].slice(1), voice = $('.r-voice .s-sound', rows);
  const cards = [...out.children], row = (n: string) => $(`.r-${n}`, rows);
  // Which rows and which round button each step is about.
  const ABOUT = [['main'], ['main'], ['layer'], ['text', 'music', 'voice'], ['voice', 'main'], []];
  const NAMES = ['text', 'layer', 'main', 'voice', 'music'];
  const TIMES = [0.4, 3.2, 7.2, 11.9, 14.9, 15.8, 15.8];

  const draw = (p: number) => {
    const f = Math.min(p * 6, 5.999), n = Math.floor(f), k = f - n, t = lerp(TIMES[n], TIMES[n + 1], k);
    if (motion) steps.forEach((el, i) => {
      const o = (i ? smooth(i - 0.02, i + 0.14, f) : 1) * (i < 5 ? 1 - smooth(i + 0.84, i + 0.97, f) : 1);
      el.style.opacity = String(o);
      el.style.transform = `translateY(${(f < i + 0.5 ? 1 - o : o - 1) * 34}px)`;
      el.style.visibility = o < 0.01 ? 'hidden' : 'visible';
    });
    rows.style.transform = `translateX(${line.clientWidth / 2 - (t / TOTAL) * rows.offsetWidth}px)`;
    time.textContent = `00:${String(Math.floor(t)).padStart(2, '0')}`;
    // The first clip starts too long. Its end is pulled in and everything after it closes up.
    const extra = 1.6 * (1 - smooth(0.25, 0.7, f));
    first.style.width = pct(4 + extra);
    first.classList.toggle('on', f < 0.95);
    rest.forEach((el) => { el.style.translate = `${(extra / TOTAL) * rows.offsetWidth}px 0`; });

    const now = CLIPS.findIndex((c) => t < c.end), at = CLIPS[now], into = clamp((t - at.at) / 0.6);
    shots.forEach((el, i) => {
      const shown = i === now || (i === now - 1 && into < 1);
      el.style.visibility = shown ? 'visible' : 'hidden';
      el.style.zIndex = String(i);
      const e = i === now ? smooth(0, 1, into) : 1;
      el.style.transform = i === now && at.change === 'slide' ? `translateX(${(1 - e) * 100}%)` : i === now && at.change === 'zoom' ? `scale(${lerp(0.2, 1, e)})` : '';
      el.style.opacity = i === now && at.change ? String(at.change === 'slide' ? 1 : e) : '1';
    });
    const inLayer = smooth(LAYER.at, LAYER.at + 0.35, t) * (1 - smooth(LAYER.end - 0.25, LAYER.end, t));
    pip.style.opacity = String(inLayer);
    pip.style.transform = `translate(${lerp(40, 0, smooth(7.8, 9, t))}%, ${lerp(20, 0, smooth(7.8, 9, t))}%) scale(${lerp(0.7, 1, smooth(7.8, 9.6, t))}) rotate(${lerp(9, -4, smooth(8, 10, t))}deg)`;
    TITLES.forEach((x, i) => { const o = smooth(x.at, x.at + 0.35, t) * (1 - smooth(x.end - 0.3, x.end, t)); titles[i].style.opacity = String(o); titles[i].style.transform = `translate(-50%, ${(1 - o) * 26}px)`; });
    voice.style.translate = `${(1 - smooth(4.3, 4.7, f)) * 1.1 * (rows.offsetWidth / TOTAL)}px 0`;
    voice.classList.toggle('on', f >= 4 && f < 5);
    voice.classList.toggle('match', f >= 4.68 && f < 5);
    NAMES.forEach((name) => row(name).classList.toggle('dim', motion && n < 5 && !ABOUT[n].includes(name)));
    tools.forEach((el, i) => el.classList.toggle('on', n < 5 && i === n));
    // Export: the canvas becomes upright and the presets come in.
    const e = smooth(5.05, 5.4, f);
    canvas.style.setProperty('--tall', String(e));
    out.style.opacity = String(e);
    out.style.visibility = e < 0.01 ? 'hidden' : 'visible';
    const card = e < 0.99 ? 0 : Math.min(3, Math.floor((f - 5.4) / 0.15));
    cards.forEach((c, i) => c.classList.toggle('on', i === card));
  };
  scrub('#studio', draw);
  if (!motion) draw(0.42);
}
