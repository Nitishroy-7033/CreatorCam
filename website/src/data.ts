/** What the app really has. Names and numbers are copied from the app's own source. */

export type Mode = { name: string; icon: string; motion: Motion; say: string };
export type Motion = 'pop' | 'spin' | 'wiggle' | 'zap' | 'nod';

export const MODES: Mode[] = [
  { name: 'Photo', icon: 'Camera', motion: 'pop', say: 'JPEG or HEIC, up to the largest size your sensor offers. Tap anywhere to shoot if you like.' },
  { name: 'Video', icon: 'Video', motion: 'pop', say: 'Record in 4K, 1080p or 720p. Looks, beauty and your watermark go straight into the file.' },
  { name: 'Vlog', icon: 'Clapperboard', motion: 'nod', say: 'Everything Video does, and each clip lands in the folder you picked.' },
  { name: 'Portrait', icon: 'UserRound', motion: 'nod', say: 'You stay sharp and the background melts. One slider sets how much.' },
  { name: 'Video Portrait', icon: 'UserRoundCheck', motion: 'nod', say: 'The same soft background while you record, in up to 1080p.' },
  { name: 'Image Background', icon: 'Wallpaper', motion: 'pop', say: 'Put yourself in a circle or box over any picture you choose.' },
  { name: 'Dual Video', icon: 'Users', motion: 'nod', say: 'Front and back cameras in one video, in five layouts.' },
  { name: 'Night', icon: 'Moon', motion: 'wiggle', say: 'Lines up several frames and blends them, so dark scenes come out cleaner.' },
  { name: 'Pro', icon: 'Aperture', motion: 'spin', say: 'ISO, shutter, exposure and white balance by hand. RAW where your phone supports it.' },
  { name: 'Slow Motion', icon: 'CirclePlay', motion: 'pop', say: 'Plays back 2, 4 or 8 times slower, with smooth in-between frames.' },
  { name: 'Time Lapse', icon: 'Hourglass', motion: 'wiggle', say: 'Hours in seconds: 10, 30, 60 or 120 times faster.' },
  { name: 'Panorama', icon: 'GalleryHorizontal', motion: 'pop', say: 'Sweep across the view and get one wide picture.' },
  { name: 'Light Trails', icon: 'Sparkles', motion: 'zap', say: 'Leaves the shutter open to the road, so passing lights draw lines.' },
  { name: 'Macro', icon: 'Flower', motion: 'spin', say: 'Get close to the small things.' },
  { name: 'Documents', icon: 'FileText', motion: 'nod', say: 'Finds the page, straightens it and cleans it up.' },
  { name: 'Scan', icon: 'ScanLine', motion: 'nod', say: 'Reads a code, then lets you open or copy what it says.' },
];

/** A 4x5 colour matrix with offsets from 0 to 255, the same shape the app uses. */
export type ColorMatrix = number[];
type Rgb = [number, number, number];
const LUMA: Rgb = [0.2126, 0.7152, 0.0722];
export const IDENTITY: ColorMatrix = [1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0];

function saturation(s: number): ColorMatrix {
  const [r, g, b] = LUMA.map((l) => l * (1 - s));
  return [r + s, g, b, 0, 0, r, g + s, b, 0, 0, r, g, b + s, 0, 0, 0, 0, 0, 1, 0];
}
function tone(gain: Rgb, offset: Rgb = [0, 0, 0]): ColorMatrix {
  return [gain[0], 0, 0, 0, offset[0], 0, gain[1], 0, 0, offset[1], 0, 0, gain[2], 0, offset[2], 0, 0, 0, 1, 0];
}
function contrast(c: number): ColorMatrix {
  const o = 127.5 * (1 - c);
  return tone([c, c, c], [o, o, o]);
}
function combine(...steps: ColorMatrix[]): ColorMatrix {
  return steps.reduce((first, next) => {
    const out: number[] = [];
    for (let row = 0; row < 4; row++) {
      for (let col = 0; col < 5; col++) {
        let v = col === 4 ? next[row * 5 + 4] : 0;
        for (let k = 0; k < 4; k++) v += next[row * 5 + k] * first[k * 5 + col];
        out.push(v);
      }
    }
    return out;
  });
}

/** Copied from src/features/camera/data/filters.ts, so the page shows the app's real colours. */
export const LOOKS: { name: string; matrix: ColorMatrix }[] = [
  { name: 'Original', matrix: IDENTITY },
  { name: 'Vivid', matrix: combine(saturation(1.4), contrast(1.1)) },
  { name: 'Warm', matrix: combine(saturation(1.1), tone([1.1, 1.02, 0.86], [4, 0, 0])) },
  { name: 'Cool', matrix: combine(saturation(1.05), tone([0.9, 1.0, 1.12], [0, 2, 6])) },
  { name: 'Golden', matrix: combine(saturation(1.15), tone([1.14, 1.03, 0.76], [10, 4, 0])) },
  { name: 'Cinema', matrix: combine(saturation(1.1), contrast(1.12), tone([1.12, 1.0, 0.86], [-10, 2, 16])) },
  { name: 'Film', matrix: combine(saturation(0.85), contrast(0.94), tone([1.0, 0.99, 0.9], [8, 10, 12])) },
  { name: 'Fade', matrix: combine(saturation(0.75), tone([0.8, 0.8, 0.8], [36, 36, 40])) },
  { name: 'Rose', matrix: combine(saturation(1.05), tone([1.08, 0.95, 1.0], [8, 0, 6])) },
  { name: 'Vintage', matrix: combine(saturation(0.45), contrast(0.95), tone([1.08, 0.98, 0.78], [14, 8, 2])) },
  { name: 'B&W', matrix: saturation(0) },
  { name: 'Noir', matrix: combine(saturation(0), contrast(1.4)) },
];

/** SVG wants offsets from 0 to 1. `strength` mixes the look with the untouched picture. */
export const svgMatrix = (m: ColorMatrix, strength = 1) =>
  m.map((v, i) => {
    const mixed = IDENTITY[i] + (v - IDENTITY[i]) * strength;
    return (i % 5 === 4 ? mixed / 255 : mixed).toFixed(4);
  }).join(' ');

/** Left, top, width, height in percent of the 9:16 picture, then corner roundness in percent. From dualLayout.ts. */
type Box = [number, number, number, number, number];
export const DUAL: { name: string; front: Box; back: Box; top: 'front' | 'back' }[] = [
  { name: 'Top & Bottom', front: [0, 0, 100, 50, 0], back: [0, 50, 100, 50, 0], top: 'front' },
  { name: 'Side by Side', front: [0, 0, 50, 100, 0], back: [50, 0, 50, 100, 0], top: 'front' },
  { name: 'Front Small', front: [4, 7, 34, 25.5, 12], back: [0, 0, 100, 100, 0], top: 'front' },
  { name: 'Back Small', front: [0, 0, 100, 100, 0], back: [4, 7, 34, 25.5, 12], top: 'back' },
  { name: 'Circle', front: [4, 7, 34, 19.1, 50], back: [0, 0, 100, 100, 0], top: 'front' },
];
