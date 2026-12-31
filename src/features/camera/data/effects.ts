import { combine, contrast, type Filter, saturation, tone } from './filters';

/** What an effect draws on top of its colours. Each is 0 to 1; what is left out is 0. */
export type FxAmounts = {
  /** Dark edges. */
  vignette?: number;
  /** Moving film grain. */
  grain?: number;
  /** The soft, round black frame of a small film. */
  frame?: number;
  /** Small jumps in brightness. */
  flicker?: number;
  /** The picture trembles, like film in an old projector. */
  shake?: number;
  /** Specks and scratches. */
  dust?: number;
  /** Warm light that falls in from the sides. */
  leak?: number;
  /** The lines and torn bands of a video tape. */
  lines?: number;
  /** Red and blue slide apart. */
  split?: number;
  /** Strips of the picture jump sideways. */
  glitch?: number;
  /** Bright parts shine softly. */
  glow?: number;
  /** Round lights float around the edges. */
  lights?: number;
};

/** The order in which the native side (Fx.kt) reads them. */
const ORDER: (keyof FxAmounts)[] = ['vignette', 'grain', 'frame', 'flicker', 'shake', 'dust', 'leak', 'lines', 'split', 'glitch', 'glow', 'lights'];

/** A filter that changes more than colours. `smooth` softens skin like the Beauty slider, 0 to 1. */
export type Effect = Filter & { fx: FxAmounts; smooth?: number };

/** Like the filters of social apps. They are drawn live, and saved into photos and videos. */
export const EFFECTS: Effect[] = [
  { name: 'Dark Mood', matrix: combine(saturation(0.72), contrast(1.06), tone([0.8, 0.74, 0.66], [2, 1, 0])), fx: { vignette: 0.95, glow: 0.3, grain: 0.12 }, smooth: 0.25 },
  { name: 'Super 8', matrix: combine(saturation(0.8), contrast(0.92), tone([1.02, 0.95, 0.74], [12, 9, 6])), fx: { frame: 1, grain: 0.6, flicker: 0.5, shake: 0.5, dust: 0.35, vignette: 0.25 } },
  { name: 'Soft Skin', matrix: combine(saturation(1.04), tone([1.03, 1.0, 0.98], [7, 5, 5])), fx: { glow: 0.3 }, smooth: 0.6 },
  { name: 'VHS', matrix: combine(saturation(1.25), contrast(0.95), tone([1.0, 0.98, 1.05], [8, 6, 14])), fx: { lines: 0.8, split: 0.35, grain: 0.35, glow: 0.2 } },
  { name: 'Glitch', matrix: combine(saturation(1.2), contrast(1.1)), fx: { glitch: 1, split: 0.6, lines: 0.2 } },
  { name: 'Light Leak', matrix: combine(saturation(0.95), contrast(0.95), tone([1.06, 0.99, 0.88], [12, 6, 4])), fx: { leak: 1, grain: 0.2 } },
  { name: 'Dreamy', matrix: combine(saturation(0.95), contrast(0.9), tone([1.03, 0.98, 1.03], [14, 9, 15])), fx: { glow: 0.95 }, smooth: 0.4 },
  { name: 'Old Movie', matrix: combine(saturation(0), contrast(1.15), tone([1.03, 0.97, 0.84], [8, 5, 0])), fx: { dust: 1, flicker: 1, shake: 0.6, grain: 0.7, vignette: 0.75 } },
  { name: 'Party Cam', matrix: combine(saturation(1.2), contrast(1.18), tone([1.06, 1.02, 0.92], [4, 4, 6])), fx: { vignette: 0.55, grain: 0.4, leak: 0.3 } },
  { name: 'Neon', matrix: combine(saturation(1.45), contrast(1.12), tone([1.04, 0.88, 1.2], [4, -4, 20])), fx: { glow: 0.65, vignette: 0.5, split: 0.18 } },
  { name: 'Bokeh', matrix: combine(saturation(1.06), tone([1.05, 1.0, 0.92], [4, 2, 0])), fx: { lights: 1, glow: 0.35 }, smooth: 0.25 },
  { name: '3D', matrix: combine(saturation(0.85), contrast(1.08)), fx: { split: 1 } },
];

const find = (name: string) => EFFECTS.find((e) => e.name === name);

/** The amounts at this strength (0 to 1) as the native side wants them, or null when the look has no effect. */
export function fxList(name: string, strength = 1): number[] | null {
  const effect = find(name);
  return effect && strength > 0 ? ORDER.map((key) => (effect.fx[key] ?? 0) * strength) : null;
}

/** How much this look softens skin, 0 to 1. */
export const effectSmooth = (name: string, strength = 1) => (find(name)?.smooth ?? 0) * strength;

export const EFFECT_NAMES = EFFECTS.map((e) => e.name);
/** An effect or a .cube look does more than change colours. On photos it can be seen live only on Android 13 and newer. */
export const needsShader = (look: string) => EFFECT_NAMES.includes(look) || look.endsWith('.lut');
export const effectMatrix = (name: string) => find(name)?.matrix ?? null;
