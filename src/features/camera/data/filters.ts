/** A 4x5 colour matrix: rows R, G, B, A. The last column is an offset from 0 to 255. */
export type ColorMatrix = number[];

/** `matrix` is null for the untouched picture. */
export type Filter = { name: string; matrix: ColorMatrix | null };

type Rgb = [number, number, number];

// How bright each colour looks to the eye; used to turn colours into grey.
const LUMA: Rgb = [0.2126, 0.7152, 0.0722];

/** 0 is black and white, 1 is unchanged, above 1 is more colourful. */
export function saturation(s: number): ColorMatrix {
  const [r, g, b] = LUMA.map((l) => l * (1 - s));
  return [r + s, g, b, 0, 0, r, g + s, b, 0, 0, r, g, b + s, 0, 0, 0, 0, 0, 1, 0];
}

/** Multiplies each colour, then adds an offset. Offsets mostly change the dark parts, gains the bright parts. */
export function tone(gain: Rgb, offset: Rgb = [0, 0, 0]): ColorMatrix {
  return [gain[0], 0, 0, 0, offset[0], 0, gain[1], 0, 0, offset[1], 0, 0, gain[2], 0, offset[2], 0, 0, 0, 1, 0];
}

/** Above 1 makes darks darker and brights brighter, around middle grey. */
export function contrast(c: number): ColorMatrix {
  const o = 127.5 * (1 - c);
  return tone([c, c, c], [o, o, o]);
}

/** One matrix that does the same as applying the given ones from first to last. */
export function combine(...steps: ColorMatrix[]): ColorMatrix {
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

/** The same matrix is used for the live preview, the saved photo and the saved video. */
export const FILTERS: Filter[] = [
  { name: 'Original', matrix: null },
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

export const FILTER_NAMES = FILTERS.map((f) => f.name);

export const filterMatrix = (name: string) => FILTERS.find((f) => f.name === name)?.matrix ?? null;

/** The Adjust tab of the filter panel. Each runs from -50 to 50; 0 leaves the picture as it is. */
export type Adjust = {
  brightness: number; contrast: number; saturation: number; warmth: number;
  /** Green (-) to magenta (+). */
  tint?: number;
  /** Lifts the blacks for a washed, film look; 0 to 50 (below 0 deepens them). */
  fade?: number;
  /** How much of each colour channel: below 0 takes it away, above 0 adds it. */
  red?: number; green?: number; blue?: number;
};
export const NO_ADJUST: Adjust = { brightness: 0, contrast: 0, saturation: 0, warmth: 0, tint: 0, fade: 0, red: 0, green: 0, blue: 0 };
export const ADJUST_CONTROLS: { key: keyof Adjust; name: string }[] = [
  { key: 'brightness', name: 'Brightness' },
  { key: 'contrast', name: 'Contrast' },
  { key: 'saturation', name: 'Saturation' },
  { key: 'warmth', name: 'Warmth' },
  { key: 'tint', name: 'Tint' },
  { key: 'fade', name: 'Fade' },
  { key: 'red', name: 'Red' },
  { key: 'green', name: 'Green' },
  { key: 'blue', name: 'Blue' },
];

/** The matrix for the Adjust values, or null when all are 0. Applied after the filter. */
export function adjustMatrix(a: Adjust): ColorMatrix | null {
  // Projects saved before the newer controls have no value for them.
  const v = (k: keyof Adjust) => a[k] ?? 0;
  if (ADJUST_CONTROLS.every((c) => v(c.key) === 0)) return null;
  const b = v('brightness') * 1.5;
  const w = v('warmth') / 250;
  const t = v('tint') / 250;
  const f = v('fade');
  const lift = f * 1.2; // the blacks rise by this much, the whites stay
  const keep = 1 - lift / 255;
  return combine(
    saturation(1 + v('saturation') / 50),
    contrast(1 + v('contrast') / 100),
    tone([(1 + w) * (1 + t) * (1 + v('red') / 100), (1 - t) * (1 + v('green') / 100), (1 - w) * (1 + t) * (1 + v('blue') / 100)], [b, b, b]),
    tone([keep, keep, keep], [lift, lift, lift]),
  );
}
