/**
 * The only place where the studio uses code from the camera: the list of looks and the colour matrices.
 * Both must be the same, so a look in the studio is the look of the camera.
 */
export { ADJUST_CONTROLS, FILTER_NAMES } from '../camera/data/filters';
export { useLuts } from '../camera/data/useLuts';
import { adjustMatrix, type ColorMatrix, combine, filterMatrix } from '../camera/data/filters';
import type { Adjust, StudioClip } from './model/project';

export const isLut = (look: string) => look.endsWith('.lut');

/** The look and the Adjust values as one matrix, or null when nothing changes. An imported LUT is sent apart, by its path. */
export function matrixFor(look: string, amount: number, adjust: Adjust): ColorMatrix | null {
  const full = isLut(look) ? null : filterMatrix(look);
  const identity = (i: number) => (i % 6 === 0 ? 1 : 0);
  const steps = [full && amount > 0 ? full.map((v, i) => identity(i) + (v - identity(i)) * amount) : null, adjustMatrix(adjust)].filter((m) => m !== null);
  return steps.length ? combine(...steps) : null;
}

export const clipMatrix = (c: StudioClip) => matrixFor(c.look, c.lookAmount, c.adjust);
