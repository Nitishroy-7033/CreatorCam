import { FRAME_HEIGHT } from './constants';

/** Where the picture sits on screen. Full fills it; other ratios keep their exact shape, centred in the free space. */
export function previewFrame(ratioKey: string, screen: { width: number; height: number }, top: number, bottom: number) {
  if (ratioKey === 'Full') return { top: 0, height: screen.height };
  const height = screen.width * FRAME_HEIGHT[ratioKey];
  return { top: top + Math.max(0, (screen.height - top - bottom - height) / 2), height };
}

/**
 * Where a picture `tall` times as high as it is wide sits so that it covers the whole box, centred.
 * Parts past the box's edges are not seen but are still in the picture.
 */
export function coverRect(tall: number, box: { width: number; height: number }) {
  const width = Math.max(box.width, box.height / tall);
  const height = width * tall;
  return { left: (box.width - width) / 2, top: (box.height - height) / 2, width, height };
}

/** '1/100' and '1s' to seconds; null for Auto. */
export function shutterSeconds(value: string): number | null {
  if (value === 'Auto') return null;
  const [top, bottom] = value.replace('s', '').split('/');
  return Number(top) / Number(bottom ?? 1);
}

/** The option after `current`, going back to the first one at the end. */
export const nextOf = <T,>(options: T[], current: T): T => options[(options.indexOf(current) + 1) % options.length];

/** The readable part of an error. Errors from native code start with which call failed, which helps nobody here. */
export const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e)).split('Caused by:').pop()!.replace(/^\s*[\w.$]+Exception:/, '').trim();
