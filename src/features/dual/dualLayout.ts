// SPDX-License-Identifier: MIT

/** The Dual Video layouts, in the order the bar shows them. */
export const DUAL_LAYOUTS = ['Top & Bottom', 'Side by Side', 'Front Small', 'Back Small', 'Circle'] as const;
export type DualLayoutName = (typeof DUAL_LAYOUTS)[number];

export const DUAL_SHAPES = ['Box', 'Rounded', 'Circle'] as const;
export type DualShape = (typeof DUAL_SHAPES)[number];

export type DualChoice = {
  layout: string;
  /** Puts the other camera in the box (or on top, or on the left). */
  swap: boolean;
  frontShape: string;
  backShape: string;
  /** How round the rounded corners are, 0 to 100. */
  corners: number;
};

/** Middle x, middle y, width, height (shares of the picture, y going down), then roundness: a share of half the shorter side. */
type Area = [number, number, number, number, number];

/** The picture is 9:16 upright, so a share of the width is this much of the height. */
const ACROSS = 9 / 16;

/**
 * Where each camera goes. `box` holds the camera named by `boxFront` (front or back); `back` is the area for the other.
 * The native side gets `swap` when the box camera is not the one the camera was opened with.
 */
export function placeDual(choice: DualChoice): { box: Area; back: Area; boxFront: boolean } {
  const round = Math.max(0, Math.min(100, choice.corners)) / 100;
  const layout = (DUAL_LAYOUTS as readonly string[]).includes(choice.layout) ? choice.layout : 'Front Small';
  // Which camera sits in the box, before the swap button.
  const firstFront = layout !== 'Back Small';
  const boxFront = choice.swap ? !firstFront : firstFront;
  const boxShape = boxFront ? choice.frontShape : choice.backShape;
  const otherShape = boxFront ? choice.backShape : choice.frontShape;
  const roundOf = (shape: string) => (shape === 'Box' ? 0 : shape === 'Circle' ? 1 : round);

  if (layout === 'Top & Bottom' || layout === 'Side by Side') {
    // Rounded halves get a thin gap between them, so the curves show.
    const r1 = Math.min(roundOf(boxShape), 0.6);
    const r2 = Math.min(roundOf(otherShape), 0.6);
    const gap = r1 > 0 || r2 > 0 ? 0.02 : 0;
    if (layout === 'Top & Bottom') {
      const g = gap * ACROSS;
      const h = 0.5 - 1.5 * g;
      return {
        box: [0.5, g + h / 2, 1 - 2 * gap, h, r1],
        back: [0.5, 1 - g - h / 2, 1 - 2 * gap, h, r2],
        boxFront,
      };
    }
    const g = gap * ACROSS;
    const w = 0.5 - 1.5 * gap;
    return {
      box: [gap + w / 2, 0.5, w, 1 - 2 * g, r1],
      back: [1 - gap - w / 2, 0.5, w, 1 - 2 * g, r2],
      boxFront,
    };
  }

  // A small camera in the top left corner over the other one.
  const margin = 0.04;
  const circle = layout === 'Circle' || boxShape === 'Circle';
  const width = 0.34;
  const height = circle ? width * ACROSS : width * (4 / 3) * ACROSS;
  return {
    box: [margin + width / 2, 0.07 + height / 2, width, height, circle ? 1 : roundOf(boxShape)],
    back: [0.5, 0.5, 1, 1, 0],
    boxFront,
  };
}
