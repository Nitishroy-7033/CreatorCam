import qrcode from 'qrcode-generator';
import { MODES } from './data';
import { icon } from './icons';
import { MEDIA } from './site';

/** Real photos live in public/photos, drawn pictures in public/scenes. */
const PHOTOS = /^(night|trails|macro|splash|beach|garlands|food|peak|street|cafe|studio|camel|skyline|ridge)(-wide|-small|-pano)?$/;
export const src = (name: string) => `${import.meta.env.BASE_URL}${PHOTOS.test(name) ? 'photos' : 'scenes'}/${name}.webp`;
export const img = (name: string, cls = '', alt = '') =>
  `<img class="${cls}" src="${src(name)}" alt="${alt}" decoding="async" loading="lazy" draggable="false" />`;

/** The creator talking: the closed mouth waits under the open one, which blinks on and off. */
export const talking = (cls = '') => img('creator-shut', `person ${cls}`) + img('creator', `person talk ${cls}`);

/** A real, scannable code. */
export function qr(text: string) {
  const q = qrcode(0, 'M');
  q.addData(text);
  q.make();
  const n = q.getModuleCount();
  let d = '';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x} ${y}h1v1h-1z`;
  return `<svg viewBox="-2 -2 ${n + 4} ${n + 4}" class="qr" aria-hidden="true"><rect x="-2" y="-2" width="${n + 4}" height="${n + 4}" rx="2" fill="#fff"/><path d="${d}" fill="#111" shape-rendering="crispEdges"/></svg>`;
}

export const timer = (text = '00:04:12') => `<span class="rec-time"><b></b><span data-clock>${text}</span></span>`;
export const focusMark = (style = '') => `<span class="focus-mark" style="${style}"></span>`;
export const grid = '<span class="grid3"></span>';
export const histogram = '<svg class="histo" viewBox="0 0 100 46" aria-hidden="true"><path d="M4 44 L8 34 12 12 15 4 19 14 24 24 30 29 36 34 43 30 50 27 57 24 63 20 69 23 75 26 81 24 86 30 91 38 96 44Z"/></svg>';

/** What the camera sees in each mode. */
const VIEW: Record<string, () => string> = {
  Photo: () => img('food', 'fill') + grid + focusMark('left:38%;top:44%'),
  'AI Beauty': () => img('garlands-soft', 'fill') + img('maya', 'person') + '<span class="face-mesh"></span><span class="pro-row beauty-row"><em>Looks</em><em>Skin</em><em>Reshape</em><em class="on">Makeup</em></span>',
  Video: () => img('peak', 'fill drift') + histogram + timer() + '<span class="wand">' + icon('WandSparkles', 'wiggle') + '</span>',
  Vlog: () => img('beach', 'fill') + talking() + timer('00:01:08') + `<span class="chips"><em>${icon('Folder', 'nod')}Morning</em><em>Market walk</em><em>Studio</em></span>`,
  Portrait: () => img('garlands-soft', 'fill') + img('maya', 'person') + '<span class="blur-slider"><b></b></span>',
  'Video Portrait': () => img('cafe', 'fill') + img('sam', 'person') + timer('00:00:36'),
  'Image Background': () => img('street-wide', 'fill') + `<span class="bubble">${img('maya')}</span>` + timer('00:02:20'),
  'Dual Video': () => img('beach', 'fill') + `<span class="pip">${img('cafe', 'fill')}${talking()}</span>` + timer('00:00:51'),
  Night: () => img('night', 'fill develop') + '<span class="hint">Hold still</span>',
  Pro: () => img('camel-wide', 'fill') + '<span class="pro-row"><em>ISO<b>200</b></em><em class="on">S<b>1/250</b></em><em>EV<b>0.0</b></em><em>WB<b>5500K</b></em></span>',
  'Slow Motion': () => img('splash', 'fill breathe') + '<span class="hint">8× slower</span>',
  'Time Lapse': () => `<span class="lapse">${img('skyline', 'fill').repeat(4)}</span><span class="hint">120× faster</span>`,
  Panorama: () => img('ridge-pano', 'pano') + '<span class="pano-guide"><b></b></span><span class="hint">Move slowly to the right</span>',
  'Light Trails': () => img('trails', 'fill faint') + img('trails', 'fill draw') + '<span class="hint">Drawing with light</span>',
  Macro: () => img('macro', 'fill breathe') + focusMark('left:52%;top:52%'),
  Documents: () => '<span class="desk"><span class="paper"><b></b><i></i><i></i><i></i><i></i><i></i><i></i><i></i></span><svg class="page-edge" viewBox="0 0 100 133" preserveAspectRatio="none" aria-hidden="true"><path d="M20 21 L77 14 L86 108 L15 116Z"/></svg></span>',
  Scan: () => `<span class="desk dark">${qr('Creator Camera')}<span class="scan-line"></span></span><span class="hint">Creator Camera · Copy</span>`,
};

const isVideo = (name: string) => /Video|Vlog|Image Background|Motion|Lapse|Trails/.test(name);
const tall = (name: string) => !/Documents|Scan|Panorama/.test(name);

export function view(mode: string) {
  const own = MEDIA[mode];
  if (own) return /\.(mp4|webm)$/i.test(own) ? `<video class="fill" src="${own}" autoplay muted loop playsinline></video>` : `<img class="fill" src="${own}" alt="" loading="lazy" />`;
  return VIEW[mode]();
}

const topBar = `<div class="p-top"><span>${icon('ZapOff', 'zap')}</span><span class="wide">4K</span><span>${icon('ChevronUp', 'nod')}</span><span class="wide">16:9</span><span>${icon('Settings', 'spin')}</span></div>`;

/** The app's own screen: top buttons, picture, zoom, mode row and shutter. */
export function phone(screen: string, opts: { modes?: string[]; active?: string; cls?: string; video?: boolean } = {}) {
  const active = opts.active ?? 'Video';
  const modes = opts.modes ?? ['Photo', 'Video', 'Pro'];
  return `<div class="phone ${opts.cls ?? ''}" aria-hidden="true"><div class="p-in">
    ${topBar}
    <div class="p-view">${screen}</div>
    <div class="p-zoom"><b>1×</b><span>2</span></div>
    <div class="p-modes"><div class="p-track">${modes.map((m) => `<span class="${m === active ? 'on' : ''}">${m}</span>`).join('')}</div></div>
    <div class="p-shut"><span class="sq">${icon('Images', 'pop')}</span><span class="shutter ${opts.video === false ? '' : 'vid'}"><b></b></span><span class="rd">${icon('SwitchCamera', 'spin')}</span></div>
  </div></div>`;
}

export const modesPhone = () =>
  phone(MODES.map((m, i) => `<div class="mode-view ${i ? '' : 'on'} ${tall(m.name) ? '' : 'short'}" data-view="${m.name}">${view(m.name)}</div>`).join(''), {
    modes: MODES.map((m) => m.name), active: 'Photo', cls: 'modes-phone', video: false,
  });
export { isVideo };
