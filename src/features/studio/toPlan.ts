import { clipMatrix, isLut } from './looks';
import { audioSpeed, RATIOS, type StudioClip, type StudioProject } from './model/project';

const clipPlan = (c: StudioClip) => ({
  uri: c.uri,
  photo: c.kind === 'photo',
  start: c.start,
  end: c.end,
  speed: c.speed,
  volume: c.volume,
  fill: c.fill,
  matrix: clipMatrix(c),
  lut: isLut(c.look) ? c.look : null,
  lutAmount: c.lookAmount,
  change: c.transition?.kind ?? null,
  changeSeconds: c.transition?.seconds ?? 0,
});

/** The project as the native preview and export read it (EditPlan.kt). */
export function toPlan(p: Pick<StudioProject, 'ratio' | 'clips' | 'layers' | 'audio' | 'texts'>): string {
  return JSON.stringify({
    shape: RATIOS[p.ratio],
    clips: p.clips.map(clipPlan),
    // The lowest first: the later ones are drawn on top.
    layers: [...p.layers].sort((a, b) => a.layer - b.layer).map((l) => ({ ...clipPlan(l), id: l.id, layer: l.layer, at: l.at, x: l.x, y: l.y, scale: l.scale, turn: l.turn, shape: l.shape })),
    texts: p.texts.map((t) => ({ text: t.text, at: t.at, length: t.length, x: t.x, y: t.y, scale: t.scale, turn: t.turn, font: t.font, color: t.color, back: t.back, align: t.align })),
    sounds: p.audio.map((a) => ({ uri: a.uri, at: a.at, start: a.start, end: a.end, volume: a.volume, fadeIn: a.fadeIn, fadeOut: a.fadeOut, speed: audioSpeed(a) })),
  });
}
