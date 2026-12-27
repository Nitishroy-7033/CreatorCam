import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import Lenis from 'lenis';
import { DUAL, LOOKS, MODES, svgMatrix } from './data';
import { effects } from './fx';
import { fillIcons, icon } from './icons';
import { LANDSCAPE, makeShader } from './landscape.glsl';
import { focusMark, grid, histogram, img, isVideo, modesPhone, phone, qr, src, talking, timer } from './phone';
import { APK_SIZE, APK_URL, APK_VERSION } from './site';
import { beauty, photoEditor, studio } from './edit';

gsap.registerPlugin(ScrollTrigger);
const $ = <T extends Element = HTMLElement>(s: string, root: ParentNode = document) => root.querySelector<T>(s)!;
const $$ = <T extends Element = HTMLElement>(s: string, root: ParentNode = document) => [...root.querySelectorAll<T>(s)];
const MOTION = document.documentElement.classList.contains('motion');
const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
/** 0 to 1 with a soft start and end, and still outside the range. */
const smooth = (a: number, b: number, v: number) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };

let lenis: Lenis | null = null;
if (MOTION) {
  lenis = new Lenis({ lerp: 0.11 });
  lenis.on('scroll', ScrollTrigger.update);
  gsap.ticker.add((t) => lenis!.raf(t * 1000));
  gsap.ticker.lagSmoothing(0);
}
const goTo = (y: number | HTMLElement) => (lenis ? lenis.scrollTo(y, { duration: 1.4 }) : typeof y === 'number' ? scrollTo(0, y) : y.scrollIntoView());

/** Calls `run` with 0 to 1 while a pinned scene is on screen. */
function scrub(id: string, run: (p: number) => void) {
  run(0);
  if (!MOTION) return null;
  return ScrollTrigger.create({ trigger: id, start: 'top top', end: 'bottom bottom', onUpdate: (s) => run(s.progress), onRefresh: (s) => run(s.progress) });
}
/** Runs `tick` on every frame, but only while the element can be seen. */
function whileSeen(el: Element, tick: (t: number) => void) {
  let on = false;
  new IntersectionObserver(([e]) => { on = e.isIntersecting; }).observe(el);
  gsap.ticker.add((t) => { if (on && !document.hidden) tick(t); });
}
/** One button of a group is on at a time. */
function pick(group: HTMLElement, run: (b: HTMLButtonElement, i: number) => void) {
  const all = $$<HTMLButtonElement>('button', group);
  all.forEach((b, i) => b.addEventListener('click', () => { all.forEach((o) => o.setAttribute('aria-pressed', String(o === b))); run(b, i); }));
}

/* ---------- things drawn once ---------- */
$('#look-defs').innerHTML = [...LOOKS.map((l, i) => [`look-${i}`, svgMatrix(l.matrix)]), ['look-live', svgMatrix(LOOKS[5].matrix)]]
  .map(([id, m]) => `<filter id="${id}" color-interpolation-filters="sRGB"><feColorMatrix type="matrix" values="${m}"/></filter>`).join('');
$('#hero-phone').innerHTML = phone(grid + focusMark('left:30%;top:57%') + histogram + timer('00:00:12'), { active: 'Video' });
$('#modes-phone').innerHTML = modesPhone();
$('#v-rec').outerHTML = timer('00:00:00').replace('data-clock', 'id="v-clock"');
$('#v-histo').innerHTML = histogram;
$('#pair').innerHTML = `<div class="mini">${icon('Mic', 'wiggle')}Mic on</div><div class="beam">${[0, 1, 2, 3, 4].map((i) => `<i style="animation-delay:${-i * 0.48}s"></i>`).join('')}</div><div class="mini">${qr('Creator Camera remote mic')}Scan to join</div>`;
$('#mode-track').innerHTML = MODES.map((m) => `<button>${m.name}</button>`).join('');
$('#layouts').innerHTML = DUAL.map((d) => `<li><button>${d.name}</button></li>`).join('');
$('#look-list').innerHTML = LOOKS.map((l, i) => `<button aria-pressed="${i === 5}"><span><img src="${src('garlands-small')}" alt="" loading="lazy" style="filter:url(#look-${i})"/></span>${l.name}</button>`).join('');
$('#bars').innerHTML = ['Smooth', 'Skin Tone', 'Brighten', 'Slim Face', 'V Face', 'Chin', 'Enlarge Eyes', 'Nose'].map((n) => `<div>${n}<i></i></div>`).join('');
$('#marks').innerHTML = '<i class="c"></i><i class="s"></i><i class="k"></i><i class="d"></i>';
{
  // A log scale, like the app's own ruler: each doubling is the same distance.
  const X = (z: number) => (Math.log(z) / Math.log(10)) * 600;
  let d = '';
  for (let z = 1; z <= 10.01; z += z < 2 ? 0.1 : z < 5 ? 0.25 : 0.5) d += `M${X(z).toFixed(1)} 46v${Math.abs(z - Math.round(z)) < 0.01 ? 34 : 18}`;
  $('#zoom-ruler').innerHTML = `<svg width="1" height="100"><path d="${d}"/>${[1, 2, 3, 5, 10].map((z) => `<text x="${X(z)}" y="24">${z}×</text>`).join('')}</svg>`;
  const ticks = Array.from({ length: 61 }, (_, i) => `<line x1="0" x2="0" y1="${-460}" y2="${i % 5 ? -440 : -424}" transform="rotate(${(i - 30) * 1.9})" stroke="${i === 30 ? '#ff9500' : '#77777c'}" stroke-width="2.4" stroke-linecap="round"/>`).join('');
  $('.curve').innerHTML = `<svg viewBox="-420 -480 840 300"><g class="turn">${ticks}</g><path d="M0 -412l-8 14h16z" fill="#ff9500"/></svg>`;
}
/** Small round pictures that swap the big one. */
function tries(id: string, names: string[], run: (name: string) => void) {
  const box = $(id);
  box.innerHTML = names.map((n, i) => `<button aria-pressed="${!i}" aria-label="${n}">${img(`${n}-small`)}</button>`).join('');
  pick(box, async (_, i) => {
    const next = new Image();
    next.src = src(`${names[i]}-wide`);
    await next.decode().catch(() => {});
    run(names[i]);
  });
}
fillIcons();

/* ---------- download button ---------- */
if (APK_URL) {
  $$<HTMLAnchorElement>('[data-apk], [data-apk-final]').forEach((a) => { a.href = APK_URL; a.setAttribute('download', ''); });
  $('#apk-note').textContent = `Version ${APK_VERSION}, ${APK_SIZE}. For Android 7 or newer, 64-bit phones.`;
  $('#end-qr').innerHTML = `${qr(new URL(APK_URL, location.href).href)}<span>On a computer? Scan this with your phone.</span>`;
} else {
  const a = $<HTMLAnchorElement>('[data-apk-final]');
  a.removeAttribute('href');
  a.classList.add('off');
  $('span', a).textContent = 'APK coming soon';
  $('#apk-note').textContent = 'The download opens here at release. For Android 7 or newer.';
}
$$<HTMLAnchorElement>('a[href^="#"]').forEach((a) => a.addEventListener('click', (e) => {
  const to = a.hash === '#top' ? document.body : document.querySelector<HTMLElement>(a.hash);
  if (!to || !lenis) return;
  e.preventDefault();
  history.replaceState(null, '', a.hash);
  goTo(to);
  if (a.classList.contains('skip')) { to.tabIndex = -1; to.focus({ preventScroll: true }); }
}));

/* ---------- the whole page is one recording ---------- */
const tc = $('#tc');
const needle = $('.ruler b');
const two = (n: number) => String(Math.floor(n)).padStart(2, '0');
function page() {
  const max = document.documentElement.scrollHeight - innerHeight;
  const f = Math.round(scrollY / 9);
  tc.textContent = `${two(f / 86400)}:${two((f / 1440) % 60)}:${two((f / 24) % 60)}:${two(f % 24)}`;
  needle.style.transform = `translateY(${clamp(scrollY / max) * (innerHeight - 3)}px)`;
}
addEventListener('scroll', page, { passive: true });
page();
setInterval(() => $$('[data-clock]').forEach((el) => {
  const [h, m, s] = el.textContent!.split(':').map(Number);
  const t = h * 3600 + m * 60 + s + 1;
  el.textContent = `${two(t / 3600)}:${two((t / 60) % 60)}:${two(t % 60)}`;
}), MOTION ? 1000 : 1e9);

/* ---------- hero ---------- */
{
  const canvas = $<HTMLCanvasElement>('#live');
  const pic = $('.hero-pic');
  const shader = MOTION ? makeShader(canvas, LANDSCAPE) : null;
  if (!shader) canvas.remove();
  else {
    const size = () => {
      const k = Math.min(1, 1280 / Math.max(innerWidth, innerHeight)) * (innerWidth < 760 ? 0.9 : 1);
      canvas.width = Math.round(pic.clientWidth * k);
      canvas.height = Math.round(pic.clientHeight * k);
    };
    size();
    addEventListener('resize', size);
    let mx = 0, sx = 0, n = 0;
    addEventListener('pointermove', (e) => { mx = (e.clientX / innerWidth - 0.5) * 2; }, { passive: true });
    // Half the frames are plenty for slow water, and leave room for the scroll work.
    whileSeen(canvas, (t) => { if (n++ % 2) return; sx = lerp(sx, mx, 0.06); shader.draw({ uTime: 12 + t, uMood: 0, uShift: [sx * 0.5, 0] }); });
    canvas.addEventListener('webglcontextlost', () => canvas.remove());
  }
  if (MOTION) {
    const iris = $('.iris');
    iris.innerHTML = Array.from({ length: 8 }, (_, i) => `<i data-a="${i * 45}"></i>`).join('');
    const o = { r: 0, a: -50, w: 72 };
    const h1 = $('h1');
    const blades = $$('i', iris);
    const draw = () => {
      blades.forEach((b, i) => { b.style.transform = `rotate(${i * 45 + o.a}deg) translateY(${o.r}vmax)`; });
      h1.style.fontStretch = `${o.w}%`;
    };
    draw();
    gsap.timeline({ onUpdate: draw, onComplete: () => iris.remove() })
      .to(o, { r: 9, a: -20, duration: 0.55, ease: 'power2.out' }, 0.1)
      .to(o, { r: 74, a: 30, duration: 1.0, ease: 'power3.inOut' }, 0.6)
      .to(o, { w: 116, duration: 1.3, ease: 'expo.out' }, 0.95)
      .from('.hero-side > *', { y: 26, opacity: 0, duration: 0.8, stagger: 0.09, ease: 'expo.out' }, 1.1);

    const stage = $('.stage'), ph = $('#hero-phone'), view = $('.p-view', ph), copy = $('.hero-copy');
    const calls = $$('.calls li'), ui = [$('.p-top', ph), $('.p-zoom', ph), $('.p-modes', ph), $('.p-shut', ph), $('.histo', ph), $('.rec-time', ph)];
    let box = [0, 0, 0, 0], round = 10;
    const measure = () => {
      let x = 0, y = 0, el: HTMLElement | null = view;
      while (el && el !== stage) { x += el.offsetLeft; y += el.offsetTop; el = el.offsetParent as HTMLElement | null; }
      box = [y, stage.clientWidth - x - view.offsetWidth, stage.clientHeight - y - view.offsetHeight, x];
      round = parseFloat(getComputedStyle(view).borderRadius);
    };
    measure();
    ScrollTrigger.addEventListener('refreshInit', measure);
    scrub('.hero', (p) => {
      const k = smooth(0.02, 0.36, p);
      pic.style.clipPath = `inset(${box.map((v) => `${v * k}px`).join(' ')} round ${round * k}px)`;
      copy.style.opacity = String(1 - smooth(0.0, 0.11, p));
      copy.style.transform = `translateY(${-90 * smooth(0, 0.16, p)}px)`;
      copy.style.visibility = p > 0.12 ? 'hidden' : 'visible';
      // Never fully 0: the browser then draws the phone once behind the opening iris, not in the middle of the first scroll.
      ph.style.opacity = String(Math.max(0.004, smooth(0.27, 0.36, p)));
      ph.style.transform = `scale(${lerp(1.25, 1, smooth(0.1, 0.36, p))})`;
      const turn = smooth(0.36, 0.55, p) * (1 - smooth(0.72, 0.95, p));
      stage.style.transform = `rotateY(${-24 * turn}deg) rotateX(${7 * turn}deg) rotateZ(${2 * turn}deg)`;
      ui.forEach((el, i) => { const t = smooth(0.33 + i * 0.022, 0.41 + i * 0.022, p); el.style.opacity = String(Math.max(0.01, t)); el.style.scale = String(lerp(0.9, 1, t)); });
      const small = innerWidth <= 760;
      calls.forEach((el, i) => {
        const a = 0.44 + i * (small ? 0.13 : 0.075);
        const t = smooth(a, a + 0.07, p) * (small && i < 3 ? 1 - smooth(a + 0.1, a + 0.13, p) : 1);
        el.style.opacity = String(t);
        el.style.transform = small ? `translateY(${(1 - t) * 14}px)` : `translateX(${(1 - t) * (i % 2 ? 50 : -50)}px)`;
      });
    });
  }
}

/* ---------- modes ---------- */
{
  const row = $('#mode-track'), names = $$<HTMLButtonElement>('button', row), views = $$('.mode-view');
  const track = $('.modes-phone .p-track'), small = $$('span', track), text = $('#mode-text'), ico = $('#mode-ico');
  const shutter = $('.modes-phone .shutter');
  let now = -1;
  const mid = (el: HTMLElement) => el.offsetLeft + el.offsetWidth / 2;
  function show(i: number) {
    if (i === now) return;
    now = i;
    [names, views, small].forEach((list) => list.forEach((el, j) => el.classList.toggle('on', j === i)));
    names.forEach((b, j) => (j === i ? b.setAttribute('aria-current', 'true') : b.removeAttribute('aria-current')));
    track.style.transform = `translateX(${track.parentElement!.offsetWidth / 2 - mid(small[i])}px)`;
    shutter.classList.toggle('vid', isVideo(MODES[i].name));
    ico.innerHTML = icon(MODES[i].icon, MODES[i].motion);
    text.textContent = MODES[i].say;
    if (MOTION) gsap.fromTo([ico, text], { y: 18, opacity: 0 }, { y: 0, opacity: 1, duration: 0.5, stagger: 0.05, ease: 'expo.out', overwrite: true });
  }
  const st = scrub('#modes', (p) => {
    const f = clamp(p * MODES.length - 0.5, 0, MODES.length - 1);
    const i = Math.floor(f), t = smooth(0.25, 0.75, f - i);
    show(Math.round(f));
    if (MOTION) row.style.transform = `translateX(${innerWidth / 2 - lerp(mid(names[i]), mid(names[Math.min(i + 1, names.length - 1)]), t)}px)`;
  });
  names.forEach((b, i) => b.addEventListener('click', () => (st ? goTo(st.start + ((i + 0.5) / MODES.length) * (st.end - st.start)) : show(i))));
}

/* ---------- video ---------- */
{
  const steps = $$('.steps li'), flip = $('.flip'), zebra = $('.zebra'), peak = $('.peaking'), back = $('.side.back');
  const clock = $('#v-clock'), rate = $('#v-rate'), look = $('#v-look'), histo = $('#v-histo');
  const RATES = [10, 20, 35, 50, 80, 100];
  scrub('#video', (p) => {
    if (!MOTION) return;
    const f = p * 5;
    steps.forEach((el, i) => {
      const t = (i ? smooth(i - 0.02, i + 0.16, f) : 1) * (i < 4 ? 1 - smooth(i + 0.82, i + 0.97, f) : 1);
      el.style.opacity = String(t);
      el.style.transform = `translateY(${f < i + 0.5 ? (1 - t) * 40 : (t - 1) * 40}px)`;
      el.style.visibility = t < 0.01 ? 'hidden' : 'visible';
    });
    const turn = smooth(1.05, 1.42, f) - smooth(1.78, 2.05, f);
    flip.style.transform = `translateZ(${-420 * Math.sin(turn * Math.PI)}px) rotateY(${turn * 180}deg)`;
    zebra.style.opacity = String(smooth(2.05, 2.2, f) * (1 - smooth(2.85, 3, f)));
    peak.style.opacity = String(smooth(3.05, 3.2, f) * (1 - smooth(3.85, 4, f)));
    const cinema = f > 4.18;
    back.style.filter = cinema ? 'url(#look-5)' : '';
    look.textContent = cinema ? 'Cinema' : 'Original';
    look.style.color = cinema ? 'var(--orange)' : '';
    const t = Math.floor(p * 95);
    clock.textContent = `00:${two(t / 60)}:${two(t % 60)}`;
    rate.textContent = `${RATES[Math.min(5, Math.floor(clamp((f - 0.08) / 0.7) * 6))]} Mbps`;
    histo.style.transform = `scaleY(${1 + Math.sin(p * 60) * 0.05})`;
  });
}

/* ---------- looks ---------- */
{
  const box = $('#compare'), wipe = $<HTMLInputElement>('#wipe'), strength = $<HTMLInputElement>('#strength');
  const live = $('#look-live feColorMatrix'), name = $('#look-name'), out = $('#str-out');
  let look = 5, touched = false;
  const set = (v: number) => { box.style.setProperty('--x', `${v}%`); };
  const paint = () => { live.setAttribute('values', svgMatrix(LOOKS[look].matrix, +strength.value / 100)); name.textContent = LOOKS[look].name; out.textContent = strength.value; };
  wipe.addEventListener('input', () => { touched = true; set(+wipe.value); });
  strength.addEventListener('input', paint);
  pick($('#look-list'), (_, i) => { look = i; paint(); if (+wipe.value > 85) { touched = true; wipe.value = '35'; set(35); } });
  tries('#look-photos', ['garlands', 'food', 'street', 'beach', 'night'], (n) => {
    $$<HTMLImageElement>(':scope > img', box).forEach((i) => { i.src = src(`${n}-wide`); });
    $$<HTMLImageElement>('#look-list img').forEach((i) => { i.src = src(`${n}-small`); });
  });
  if (MOTION) ScrollTrigger.create({ trigger: box, start: 'top 80%', end: 'center center', onUpdate: (s) => { if (touched) return; const v = lerp(96, 42, smooth(0, 1, s.progress)); wipe.value = String(v); set(v); } });
  else { wipe.value = '50'; set(50); }
}

effects(whileSeen, pick, MOTION);
beauty(pick, MOTION);
photoEditor();
studio(scrub, MOTION);

/* ---------- pro: a lens with three rings ---------- */
{
  const RINGS = [
    { key: 'wb', r: 288, step: 17, list: ['2800K', '3200K', '4000K', '5500K', '6500K', '7500K'] },
    { key: 's', r: 366, step: 11, list: ['1/1000', '1/500', '1/250', '1/100', '1/50', '1/30', '1/15', '1/8', '1/4', '1/2', '1s'] },
    { key: 'iso', r: 444, step: 14, list: ['100', '200', '400', '800', '1600', '3200'] },
  ];
  $('#lens').innerHTML = `<svg viewBox="-500 -500 1000 1000" aria-hidden="true"><circle class="body" r="488"/>${[488, 408, 328, 250].map((r) => `<circle class="rim" r="${r}"/>`).join('')}
    ${RINGS.map((g) => `<g data-ring="${g.key}">${Array.from({ length: Math.round(360 / (g.step / 4)) }, (_, i) => `<line class="tick" x1="${-g.r - 44}" x2="${-g.r - (i % 4 ? 36 : 31)}" transform="rotate(${(i * g.step) / 4})"/>`).join('')}${g.list.map((v, i) => `<text transform="rotate(${i * g.step}) translate(${-g.r + 3} 0)">${v}</text>`).join('')}</g>`).join('')}
    </svg><div class="glass"><img src="${src('camel-wide')}" alt="" loading="lazy"/><div class="warm"></div></div><svg viewBox="-500 -500 1000 1000" aria-hidden="true"><path d="M-520 -13 L-496 0 L-520 13Z" fill="#ff9500"/><rect x="-489" y="-24" width="239" height="48" rx="8" fill="none" stroke="#ff9500" stroke-width="2.5"/></svg>`;
  const pic = $<HTMLImageElement>('.glass img'), warm = $('.warm');
  const parts = RINGS.map((g) => ({ ...g, el: $(`[data-ring="${g.key}"]`), texts: $$(`[data-ring="${g.key}"] text`), read: $(`[data-k="${g.key}"]`) }));
  const [wb, s, iso] = parts;
  const turn = (g: (typeof parts)[number], v: number, active: boolean) => {
    const f = v * (g.list.length - 1), i = Math.floor(f), at = i + smooth(0.2, 0.8, f - i), n = Math.round(at);
    g.el.setAttribute('transform', `rotate(${-at * g.step})`);
    g.texts.forEach((t, j) => t.classList.toggle('on', j === n));
    $('dd', g.read).textContent = g.list[n];
    g.read.classList.toggle('on', active);
  };
  const draw = (p: number) => {
    const a = smooth(0.03, 0.3, p) * 0.4, b = smooth(0.35, 0.63, p) * 0.5, c = smooth(0.68, 0.95, p);
    turn(iso, a, p < 0.33); turn(s, b, p >= 0.33 && p < 0.66); turn(wb, c, p >= 0.66);
    pic.style.filter = `brightness(${0.22 + a * 0.85 + b * 0.95})`;
    pic.style.scale = String(1.25 - p * 0.2);
    warm.style.background = c < 0.5 ? `rgba(20,110,255,${(0.5 - c) * 0.8})` : `rgba(255,140,20,${(c - 0.5) * 0.9})`;
  };
  scrub('#pro', draw);
  if (!MOTION) draw(1);
}

/* ---------- dual video ---------- */
{
  const front = $('.pane.front'), back = $('.pane.back'), pic = $('#dual-pic'), names = $$<HTMLButtonElement>('#layouts button');
  const place = (el: HTMLElement, a: number[], b: number[], t: number, up: boolean) => {
    const [x, y, w, h, r] = a.map((v, i) => lerp(v, b[i], t));
    const min = (Math.min(w * 9, h * 16) / 1600) * pic.clientHeight;
    Object.assign(el.style, { left: `${x}%`, top: `${y}%`, width: `${w}%`, height: `${h}%`, zIndex: up ? '2' : '1', borderRadius: `${(r / 100) * min}px` });
  };
  const draw = (f: number) => {
    const i = Math.min(Math.floor(f), DUAL.length - 1), n = Math.min(i + 1, DUAL.length - 1), t = smooth(0.3, 0.7, f - i);
    const top = (t < 0.5 ? DUAL[i] : DUAL[n]).top;
    place(front, DUAL[i].front, DUAL[n].front, t, top === 'front');
    place(back, DUAL[i].back, DUAL[n].back, t, top === 'back');
    names.forEach((b, j) => b.classList.toggle('on', j === (t < 0.5 ? i : n)));
  };
  const st = scrub('#dual', (p) => draw(clamp(p * 5 - 0.5, 0, 4)));
  names.forEach((b, i) => b.addEventListener('click', () => (st ? goTo(st.start + ((i + 0.5) / 5) * (st.end - st.start)) : draw(i))));
}

/* ---------- image background ---------- */
{
  const card = $('#imgbg'), me = $('#me');
  tries('#bg-photos', ['night', 'beach', 'camel', 'street', 'peak'], (n) => {
    const pic = $<HTMLImageElement>('#bg-pic');
    pic.src = src(`${n}-wide`);
    if (MOTION) gsap.fromTo(pic, { scale: 1.12, opacity: 0.3 }, { scale: 1, opacity: 1, duration: 0.9, ease: 'expo.out' });
  });
  let x = 30, y = 54, drag: [number, number] | null = null;
  const put = () => { x = clamp(x, 8, 92); y = clamp(y, 12, 92); me.style.left = `${x}%`; me.style.top = `${y}%`; };
  me.addEventListener('dragstart', (e) => e.preventDefault());
  me.addEventListener('pointerdown', (e) => { me.setPointerCapture(e.pointerId); drag = [e.clientX, e.clientY]; });
  me.addEventListener('pointermove', (e) => {
    if (!drag) return;
    x += ((e.clientX - drag[0]) / card.clientWidth) * 100;
    y += ((e.clientY - drag[1]) / card.clientHeight) * 100;
    drag = [e.clientX, e.clientY];
    put();
  });
  ['pointerup', 'pointercancel'].forEach((n) => me.addEventListener(n, () => { drag = null; }));
  me.addEventListener('keydown', (e) => {
    const d = { ArrowLeft: [-3, 0], ArrowRight: [3, 0], ArrowUp: [0, -3], ArrowDown: [0, 3] }[e.key];
    if (d) { e.preventDefault(); x += d[0]; y += d[1]; put(); }
  });
  pick($('#me-shape'), (b) => { me.dataset.shape = b.textContent!; });
  $<HTMLInputElement>('#me-size').addEventListener('input', (e) => me.style.setProperty('--s', (e.target as HTMLInputElement).value));
}

/* ---------- teleprompter ---------- */
{
  const script = $('#script'), win = $('.prompter');
  scrub('#prompter', (p) => { script.style.transform = `translateY(${lerp(win.clientHeight * 0.38, win.clientHeight * 0.34 - script.offsetHeight + 30, clamp(p * 1.06))}px)`; });
}

/* ---------- microphone ---------- */
{
  const c = $<HTMLCanvasElement>('#wave'), x = c.getContext('2d')!;
  let gain = 1, now = 1;
  const GAINS = [0.5, 1, 1.9];
  const draw = (t: number) => {
    const k = Math.min(devicePixelRatio, 2), w = c.clientWidth, h = c.clientHeight;
    if (c.width !== Math.round(w * k)) { c.width = Math.round(w * k); c.height = Math.round(h * k); }
    now = lerp(now, gain, 0.08);
    x.setTransform(k, 0, 0, k, 0, 0);
    x.clearRect(0, 0, w, h);
    const step = w < 760 ? 7 : 10, n = Math.ceil(w / step), lim = h * 0.4;
    for (let i = 0; i < n; i++) {
      const u = i / n, s = i * 0.9;
      const voice = Math.max(0, Math.sin(u * 9 - t * 1.5) * 0.6 + Math.sin(u * 21 + t * 2.3) * 0.4) ** 1.2;
      const grain = 0.45 + 0.55 * Math.abs(Math.sin(s * 2.7 + t * 5) * Math.cos(s * 1.3 - t * 3.1));
      const raw = (0.04 + voice * grain * 0.72) * h * 0.5 * now;
      // Above the limit only a little gets through: that is the loud-peak control.
      const a = raw > lim * 0.8 ? lim * 0.8 + (raw - lim * 0.8) * 0.18 : raw;
      x.fillStyle = raw > lim * 0.8 ? '#ff9500' : '#e9e6e0';
      x.beginPath();
      x.roundRect(i * step, h / 2 - a, step * 0.46, a * 2 + 2, 3);
      x.fill();
    }
  };
  if (MOTION) whileSeen(c, draw);
  else requestAnimationFrame(() => { draw(2); });
  pick($('#gain'), (_, i) => { gain = GAINS[i]; if (!MOTION) { now = gain; draw(2); } });
}

/* ---------- stream ---------- */
{
  const feed = $('.feed');
  const layers = `<div class="cam-pic">${img('studio-wide', 'fill')}${talking()}${img('garlands-wide', 'fill rear')}</div>`;
  feed.insertAdjacentHTML('afterbegin', layers);
  $('.person', feed).setAttribute('alt', 'The phone picture shown on a laptop');
  $('#rig-phone').innerHTML = phone(layers + timer('00:18:40'), { active: 'Video' });
  const pics = $$('#rig .cam-pic');
  const LIST = [0, 1, 5, 6, 10];
  $('#r-looks').innerHTML = LIST.map((n, i) => `<button aria-pressed="${!i}">${LOOKS[n].name}</button>`).join('');
  let look = 0, zoom = 1, exp = 1;
  const paint = () => pics.forEach((p) => { p.style.filter = `url(#look-${look}) brightness(${exp})`; p.style.scale = String(zoom); });
  pick($('#r-cam'), (_, i) => $$('#rig .rear').forEach((e) => { e.style.opacity = String(i); }));
  pick($('#r-looks'), (_, i) => { look = LIST[i]; paint(); });
  $<HTMLInputElement>('#r-zoom').addEventListener('input', (e) => { zoom = +(e.target as HTMLInputElement).value; paint(); });
  $<HTMLInputElement>('#r-exp').addEventListener('input', (e) => { exp = +(e.target as HTMLInputElement).value; paint(); });
  if (MOTION) {
    setInterval(() => { $('#mbps').textContent = (7.4 + Math.random() * 0.6).toFixed(1); }, 1200);
    const tl = gsap.timeline({ scrollTrigger: { trigger: '#rig', start: 'top 85%', end: 'top 25%', scrub: 0.6 } });
    tl.from('#rig-phone', { x: -160, rotate: -12, opacity: 0 }, 0).from('.laptop', { x: 160, opacity: 0 }, 0).from('.wire', { clipPath: 'inset(-50% 100% -50% 0)' }, 0.3);
  }
}

/* ---------- vlog folders ---------- */
{
  const FOLDERS = ['Morning', 'Market walk', 'Studio'];
  $('#folders').innerHTML = FOLDERS.map((n) => `<div class="folder"><div class="f-back"></div><div class="f-front"><b>${n}</b><span>${MOTION ? 0 : 3} clips</span></div></div>`).join('');
  if (MOTION) {
    const SHOTS: [string, string?][] = [['beach-small', 'creator'], ['garlands-small'], ['studio-wide', 'sam'], ['food-small'], ['cafe-wide', 'maya'], ['peak-small'], ['camel-small'], ['street-small'], ['studio-wide', 'creator-side']];
    $('#clips').innerHTML = SHOTS.map(([bg, who], i) => `<div class="clip">${img(bg, 'fill')}${who ? img(who, 'person') : ''}<span>0:${two(8 + ((i * 17) % 50))}</span></div>`).join('');
    const clips = $$('.clip'), folders = $$('.folder'), counts = $$('.f-front span'), stick = $('.vlog .stick'), wrap = $('#folders');
    const WHERE = [[0.1, 0.42, -8], [0.33, 0.47, 5], [0.55, 0.41, -4], [0.77, 0.46, 9], [0.62, 0.1, 6], [0.8, 0.22, -7], [0.22, 0.56, 7], [0.46, 0.57, -9], [0.9, 0.07, 10]];
    const TO = [0, 1, 2, 1, 2, 0, 0, 1, 2];
    scrub('#vlog', (p) => {
      const W = stick.clientWidth, H = stick.clientHeight, cw = clips[0].offsetWidth, small = W < 760, got = [0, 0, 0];
      clips.forEach((el, i) => {
        const a = 0.12 + i * 0.065, t = smooth(a, a + 0.24, p), [fx, fy, r] = WHERE[i], f = folders[TO[i]];
        const x0 = fx * (W - cw), y0 = (small ? 0.36 + fy * 0.42 : fy) * H;
        const fan = Math.floor(i / 3) - 1;
        const x1 = wrap.offsetLeft + f.offsetLeft + f.offsetWidth * (0.5 + fan * 0.22) - cw / 2, y1 = wrap.offsetTop - el.offsetHeight * 0.3 + Math.abs(fan) * 14;
        const s = lerp(1, Math.min(0.85, (f.offsetWidth / cw) * 0.5), t);
        el.style.transform = `translate(${lerp(x0, x1, t)}px,${lerp(y0, y1, t) - Math.sin(t * Math.PI) * 90}px) rotate(${lerp(r + Math.sin(p * 8 + i) * 2, fan * 9, t)}deg) scale(${s})`;
        if (t > 0.9) got[TO[i]]++;
      });
      got.forEach((n, i) => { const s = `${n} clip${n === 1 ? '' : 's'}`; if (counts[i].textContent !== s) { counts[i].textContent = s; if (n) gsap.fromTo($('.f-front', folders[i]), { y: 12 }, { y: 0, duration: 0.5, ease: 'back.out(3)' }); } });
    });
  }
}

/* ---------- beauty bars and gentle entrances ---------- */
{
  const PRESETS = [[30, 15, 10, 0, 0, 0, 0, 0], [50, 20, 15, 25, 0, 0, 20, 0], [65, 35, 25, 45, 40, 0, 40, 30], [20, 0, 0, 70, 60, 35, 0, 0]];
  const bars = $$('#bars i');
  const set = (n: number) => bars.forEach((b, i) => b.style.setProperty('--v', String(PRESETS[n][i] / 100)));
  set(2);
  if (MOTION) {
    let n = 2;
    setInterval(() => set((n = (n + 1) % 4)), 2600);
    gsap.from('.bento article', { y: 70, opacity: 0, stagger: 0.07, duration: 0.9, ease: 'expo.out', scrollTrigger: { trigger: '.bento', start: 'top 82%' } });
    gsap.fromTo('.end .fill', { scale: 1.35 }, { scale: 1, ease: 'none', scrollTrigger: { trigger: '.end', start: 'top bottom', end: 'bottom bottom', scrub: true } });
    gsap.fromTo('.end h2', { fontStretch: '62%' }, { fontStretch: '125%', ease: 'none', scrollTrigger: { trigger: '.end', start: 'top 70%', end: 'bottom bottom', scrub: true } });
  }
}

/* Loads and unpacks the pictures while the reader is still on the first screen, one at a time, so scrolling stays smooth. */
addEventListener('load', () => setTimeout(async () => {
  for (const src of new Set($$<HTMLImageElement>('main img').map((i) => i.getAttribute('src')!))) {
    const i = new Image();
    i.src = src;
    await i.decode().catch(() => {});
  }
}, MOTION ? 2200 : 0));

document.fonts.ready.then(() => ScrollTrigger.refresh());
