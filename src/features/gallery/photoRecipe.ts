import { type Adjust, adjustMatrix, type ColorMatrix, combine, NO_ADJUST } from '../camera/data/filters';
import type { StudioText } from '../studio/model/project';
import { isLut, matrixFor } from '../studio/looks';

export type Light = { highlights: number; shadows: number; sharpness: number; vignette: number; grain: number };
export const NO_LIGHT: Light = { highlights: 0, shadows: 0, sharpness: 0, vignette: 0, grain: 0 };
export const LIGHT_CONTROLS: { key: keyof Light; name: string; min: number }[] = [
  { key: 'highlights', name: 'Highlights', min: -50 },
  { key: 'shadows', name: 'Shadows', min: -50 },
  { key: 'sharpness', name: 'Sharpness', min: -50 },
  { key: 'vignette', name: 'Vignette', min: -50 },
  { key: 'grain', name: 'Grain', min: 0 },
];

export type Stroke = { color: string; size: number; points: number[] };
/** [x, y, width, height], 0 to 1, of the turned and straightened picture. */
export type Crop = [number, number, number, number];

/** Everything the photo editor changes. The photo itself is never touched until it is saved. */
export type PhotoRecipe = {
  look: string;
  lookAmount: number;
  adjust: Adjust;
  tint: number; // -50 green to 50 magenta
  light: Light;
  turn: 0 | 90 | 180 | 270;
  flip: boolean;
  straighten: number; // degrees, -15 to 15
  crop: Crop | null;
  texts: StudioText[];
  strokes: Stroke[];
};

export const NEW_RECIPE: PhotoRecipe = {
  look: 'Original', lookAmount: 1, adjust: NO_ADJUST, tint: 0, light: NO_LIGHT, turn: 0, flip: false, straighten: 0, crop: null, texts: [], strokes: [],
};

export function colourMatrix(r: Pick<PhotoRecipe, 'look' | 'lookAmount' | 'adjust' | 'tint'>): ColorMatrix | null {
  const base = matrixFor(r.look, r.lookAmount, r.adjust);
  if (!r.tint) return base;
  const g = 1 - r.tint / 250;
  const tint = [1, 0, 0, 0, 0, 0, g, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0];
  return base ? combine(base, tint) : tint;
}

/**
 * The JSON that PhotoEdit.kt reads. `parts` leaves things out: the preview draws texts and drawing itself, and the
 * crop page shows the whole picture.
 */
export function recipeJson(r: PhotoRecipe, parts: { crop?: boolean; marks?: boolean } = {}): string {
  const { crop = true, marks = true } = parts;
  return JSON.stringify({
    matrix: colourMatrix(r),
    lut: isLut(r.look) ? r.look : null,
    lutAmount: r.lookAmount,
    turn: r.turn,
    flip: r.flip,
    straighten: r.straighten,
    crop: crop ? r.crop : null,
    ...r.light,
    texts: marks ? r.texts.map((t) => ({ text: t.text, x: t.x, y: t.y, scale: t.scale, turn: t.turn, font: t.font, color: t.color, back: t.back, align: t.align })) : [],
    strokes: marks ? r.strokes : [],
  });
}

export const isUntouched = (r: PhotoRecipe) => JSON.stringify(r) === JSON.stringify(NEW_RECIPE);

/** Width over height of the turned picture, before the crop. */
export function turnedShape(width: number, height: number, turn: number) {
  return turn % 180 ? height / width : width / height;
}

/** Width over height of the finished picture. */
export function finalShape(width: number, height: number, r: Pick<PhotoRecipe, 'turn' | 'crop'>) {
  const s = turnedShape(width, height, r.turn);
  return r.crop ? (s * r.crop[2]) / r.crop[3] : s;
}

/** The biggest box of this shape (width over height of the picture) in the middle of the turned picture. */
export function cropFor(shape: number | null, pictureShape: number): Crop | null {
  if (shape === null) return null;
  // In 0-1 units, a box of w × h has the shape (w * pictureShape) / h.
  const w = Math.min(1, shape / pictureShape);
  const h = Math.min(1, pictureShape / shape);
  return [(1 - w) / 2, (1 - h) / 2, w, h];
}

/** The size of a box of shape `shape` that fits in w × h. */
export function fit(shape: number, w: number, h: number) {
  return shape > w / h ? { width: w, height: w / shape } : { width: h * shape, height: h };
}

export { NO_ADJUST };
