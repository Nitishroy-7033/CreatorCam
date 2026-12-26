import { isLut } from '../studio/looks';

export type OneClip = {
  uri: string;
  width: number;
  height: number;
  start: number;
  end: number;
  speed?: number;
  volume?: number;
  look?: string;
  lookAmount?: number;
  matrix?: number[] | null;
};

/** A plan (EditPlan.kt) with just one video, shown whole: the gallery plays and edits a video with the studio's player. */
export function onePlan(c: OneClip): string {
  return JSON.stringify({
    shape: c.width && c.height ? c.width / c.height : 9 / 16,
    clips: [
      {
        uri: c.uri,
        photo: false,
        start: c.start,
        end: c.end,
        speed: c.speed ?? 1,
        volume: c.volume ?? 1,
        fill: false,
        matrix: c.matrix ?? null,
        lut: c.look && isLut(c.look) ? c.look : null,
        lutAmount: c.lookAmount ?? 1,
        change: null,
        changeSeconds: 0,
      },
    ],
    layers: [],
    texts: [],
    sounds: [],
  });
}
