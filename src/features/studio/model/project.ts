/** The studio's project and every change that can be made to it. Plain functions only: no screen code, no storage. */

export type Adjust = { brightness: number; contrast: number; saturation: number; warmth: number; tint?: number; fade?: number; red?: number; green?: number; blue?: number };
export type CanvasRatio = '9:16' | '16:9' | '1:1' | '4:5';
export type TransitionKind = 'black' | 'white' | 'slide' | 'zoom';

export type StudioClip = {
  id: string;
  uri: string;
  kind: 'video' | 'photo';
  /** Length of the whole file in seconds. A photo has none, so it can be made as long as MAX_PHOTO. */
  source: number;
  /** The used part of the file, in seconds. */
  start: number;
  end: number;
  speed: number; // 0.25 to 4
  volume: number; // 0 to 1
  /** Fills the canvas and cuts off what does not fit. Otherwise the whole picture shows, with bars. */
  fill: boolean;
  /** A built-in filter name or the path of an imported LUT, the same ids the camera uses. */
  look: string;
  lookAmount: number; // 0 to 1
  adjust: Adjust;
  /** How this clip follows the one before it. The first clip's is ignored. */
  transition: { kind: TransitionKind; seconds: number } | null;
  /** Width divided by height of the upright picture. Missing in projects from before video layers. */
  shape?: number;
};

/** A video or photo above the main video. It has its own time, place and size, and hides what is under it. */
export type StudioLayer = StudioClip & {
  at: number; // seconds on the timeline
  /** 0 is just above the main video. Two items on one layer never overlap in time. */
  layer: number;
  x: number; // middle of the picture on the canvas, 0 to 1
  y: number;
  /** 1 is as large as fits in the canvas. */
  scale: number;
  turn: number; // degrees, clockwise
  shape: number;
};

export type StudioText = {
  id: string;
  text: string;
  at: number; // seconds on the timeline
  length: number;
  x: number; // middle of the text on the canvas, 0 to 1
  y: number;
  scale: number;
  turn: number; // degrees, clockwise
  font: string;
  color: string;
  back: string | null;
  align: 'left' | 'center' | 'right';
};

export type StudioAudio = {
  id: string;
  uri: string;
  /** 'video' is the sound taken out of a clip. It plays from the file of that clip. */
  kind: 'music' | 'voice' | 'video';
  title: string;
  source: number;
  at: number; // seconds on the timeline
  start: number;
  end: number;
  volume: number; // 0 to 1
  fadeIn: number;
  fadeOut: number;
  /** Follows the clip it was taken from. Missing means 1. */
  speed?: number;
};

export type StudioProject = {
  id: string;
  name: string;
  created: number;
  changed: number;
  ratio: CanvasRatio;
  clips: StudioClip[];
  layers: StudioLayer[];
  texts: StudioText[];
  audio: StudioAudio[];
  /** The vlog folder this project was made from. */
  vlog?: string;
};

export const RATIOS: Record<CanvasRatio, number> = { '9:16': 9 / 16, '16:9': 16 / 9, '1:1': 1, '4:5': 4 / 5 };
/** The shortest piece that can be left of a clip, text or sound, in seconds on the timeline. */
export const SHORTEST = 0.2;
export const PHOTO_LENGTH = 3;
export const MAX_PHOTO = 60;
/** Each video at the same moment needs its own decoder of the phone, so there is a limit. */
export const MAX_LAYERS = 3;
export const NO_ADJUST: Adjust = { brightness: 0, contrast: 0, saturation: 0, warmth: 0 };

let count = 0;
export const newId = () => `${Date.now().toString(36)}${(count++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const clamp = (v: number, low: number, high: number) => Math.max(low, Math.min(Math.max(low, high), v));

export function newProject(name: string, ratio: CanvasRatio = '9:16'): StudioProject {
  const now = Date.now();
  return { id: newId(), name, created: now, changed: now, ratio, clips: [], layers: [], texts: [], audio: [] };
}

/** The canvas that suits a picture of this size best. */
export function ratioFor(width: number, height: number): CanvasRatio {
  if (!width || !height) return '9:16';
  const shape = Math.log(width / height);
  return (Object.keys(RATIOS) as CanvasRatio[]).reduce((best, key) =>
    Math.abs(Math.log(RATIOS[key]) - shape) < Math.abs(Math.log(RATIOS[best]) - shape) ? key : best,
  );
}

export function newClip(from: { uri: string; kind: 'video' | 'photo'; seconds: number; start?: number; end?: number; look?: string; width?: number; height?: number }): StudioClip {
  const photo = from.kind === 'photo';
  const end = photo ? PHOTO_LENGTH : from.end && from.end > (from.start ?? 0) ? Math.min(from.end, from.seconds) : from.seconds;
  return {
    id: newId(),
    uri: from.uri,
    kind: from.kind,
    source: photo ? MAX_PHOTO : from.seconds,
    start: photo ? 0 : (from.start ?? 0),
    end,
    speed: 1,
    volume: 1,
    fill: false,
    look: from.look ?? 'Original',
    lookAmount: 1,
    adjust: NO_ADJUST,
    transition: null,
    shape: from.width && from.height ? from.width / from.height : undefined,
  };
}

/** How long a clip plays on the timeline. */
export const clipLength = (c: StudioClip) => (c.end - c.start) / c.speed;
export const audioSpeed = (a: StudioAudio) => a.speed ?? 1;
export const audioLength = (a: StudioAudio) => (a.end - a.start) / audioSpeed(a);
export const totalLength = (p: StudioProject) => p.clips.reduce((sum, c) => sum + clipLength(c), 0);

/** Where each clip starts on the timeline. */
export function clipStarts(p: StudioProject): number[] {
  let at = 0;
  return p.clips.map((c) => {
    const start = at;
    at += clipLength(c);
    return start;
  });
}

/** The clip shown at this time. At a cut it is the later clip; at the very end the last one. -1 with no clips. */
export function clipIndexAt(p: StudioProject, time: number): number {
  const starts = clipStarts(p);
  for (let i = starts.length - 1; i >= 0; i--) if (time >= starts[i] - 1e-6) return i;
  return starts.length ? 0 : -1;
}

export function addClips(p: StudioProject, clips: StudioClip[], at = p.clips.length): StudioProject {
  return { ...p, clips: [...p.clips.slice(0, at), ...clips, ...p.clips.slice(at)] };
}

export function updateClip(p: StudioProject, id: string, change: Partial<StudioClip>): StudioProject {
  return { ...p, clips: p.clips.map((c) => (c.id === id ? { ...c, ...change } : c)) };
}

/** Sets the used part of a clip. Values outside the file, or too close together, are corrected. */
export function trimClip(p: StudioProject, id: string, start: number, end: number): StudioProject {
  const clip = p.clips.find((c) => c.id === id);
  if (!clip) return p;
  const least = Math.min(SHORTEST * clip.speed, clip.source);
  // The side that moved gives way; the other one stays where it was.
  const from = start !== clip.start ? clamp(start, 0, clip.end - least) : clip.start;
  const to = end !== clip.end ? clamp(end, from + least, clip.source) : clip.end;
  return updateClip(p, id, { start: from, end: to });
}

/** Cuts the clip under this time in two. Null when the cut would leave a piece that is too short. */
export function splitAt(p: StudioProject, time: number): StudioProject | null {
  const i = clipIndexAt(p, time);
  if (i < 0) return null;
  const clip = p.clips[i];
  const into = time - clipStarts(p)[i];
  if (into < SHORTEST - 1e-6 || clipLength(clip) - into < SHORTEST - 1e-6) return null;
  const cut = clip.start + into * clip.speed;
  const second: StudioClip = { ...clip, id: newId(), start: cut, transition: null };
  return { ...p, clips: [...p.clips.slice(0, i), { ...clip, end: cut }, second, ...p.clips.slice(i + 1)] };
}

export function moveClip(p: StudioProject, id: string, to: number): StudioProject {
  const from = p.clips.findIndex((c) => c.id === id);
  if (from < 0) return p;
  const clips = p.clips.filter((c) => c.id !== id);
  const place = clamp(to, 0, clips.length);
  if (place === from) return p;
  clips.splice(place, 0, p.clips[from]);
  return { ...p, clips };
}

export function updateText(p: StudioProject, id: string, change: Partial<StudioText>): StudioProject {
  return { ...p, texts: p.texts.map((t) => (t.id === id ? { ...t, ...change } : t)) };
}

export function updateAudio(p: StudioProject, id: string, change: Partial<StudioAudio>): StudioProject {
  return { ...p, audio: p.audio.map((a) => (a.id === id ? { ...a, ...change } : a)) };
}

/** Puts a new or changed item on its layer, or on another one when that place is taken. Null when every layer is full there. */
export function putLayer(p: StudioProject, item: StudioLayer): StudioProject | null {
  const others = p.layers.filter((l) => l.id !== item.id);
  const free = (n: number) => others.every((l) => l.layer !== n || l.at >= item.at + clipLength(item) - 1e-6 || l.at + clipLength(l) <= item.at + 1e-6);
  const layer = [item.layer, ...Array(MAX_LAYERS).keys()].find((n) => n < MAX_LAYERS && free(n));
  if (layer === undefined) return null;
  const put = { ...item, layer };
  return { ...p, layers: others.length === p.layers.length ? [...p.layers, put] : p.layers.map((l) => (l.id === item.id ? put : l)) };
}

/** A change that finds no free layer is not made. */
export function updateLayer(p: StudioProject, id: string, change: Partial<StudioLayer>): StudioProject {
  const item = p.layers.find((l) => l.id === id);
  return (item && putLayer(p, { ...item, ...change })) ?? p;
}

/** The clip as an item for a video layer, a bit smaller so that the main video shows around it. */
export const asLayer = (clip: StudioClip, at: number, shape: number): StudioLayer => ({ ...clip, id: newId(), at, layer: 0, x: 0.5, y: 0.5, scale: 0.5, turn: 0, shape, fill: false, transition: null });

/** Moves a clip of the main video to a layer, at the same time. Null when it is the only clip, or no layer is free. */
export function liftClip(p: StudioProject, id: string, shape: number): [StudioProject, string] | null {
  const i = p.clips.findIndex((c) => c.id === id);
  if (i < 0 || p.clips.length < 2) return null;
  const item = asLayer(p.clips[i], clipStarts(p)[i], shape);
  const next = putLayer({ ...p, clips: p.clips.filter((c) => c.id !== id) }, item);
  return next && [next, item.id];
}

/** Moves an item of a layer into the main video, behind the clip that plays at its start. */
export function lowerLayer(p: StudioProject, id: string): [StudioProject, string] | null {
  const item = p.layers.find((l) => l.id === id);
  if (!item) return null;
  const { at, layer: _layer, x: _x, y: _y, scale: _scale, turn: _turn, ...clip } = item;
  const lowered: StudioClip = { ...clip, id: newId() };
  return [addClips({ ...p, layers: p.layers.filter((l) => l.id !== id) }, [lowered], clipIndexAt(p, at) + 1), lowered.id];
}

/** Puts the sound of a clip on its own row and mutes the clip. */
export function takeSound(p: StudioProject, id: string, title: string): [StudioProject, string] | null {
  const i = p.clips.findIndex((c) => c.id === id);
  const layer = p.layers.find((l) => l.id === id);
  const from = layer ?? p.clips[i];
  if (!from || from.kind !== 'video') return null;
  const audio: StudioAudio = {
    id: newId(), uri: from.uri, kind: 'video', title, source: from.source, at: layer ? layer.at : clipStarts(p)[i],
    start: from.start, end: from.end, volume: from.volume || 1, fadeIn: 0, fadeOut: 0, speed: from.speed,
  };
  const muted = layer ? updateLayer(p, id, { volume: 0 }) : updateClip(p, id, { volume: 0 });
  return [{ ...muted, audio: [...muted.audio, audio] }, audio.id];
}

/**
 * Puts a clip and another item where their sounds match. `offset` says how many seconds later a sound is in the
 * other item's file than in the clip's own file. A clip on a layer moves. A clip of the main video stays, because the
 * clips there follow each other without gaps: then the sound moves.
 */
export function syncTo(p: StudioProject, id: string, otherId: string, offset: number): { project: StudioProject } | { problem: 'speed' | 'full' | 'outside' } {
  const i = p.clips.findIndex((c) => c.id === id);
  const layer = p.layers.find((l) => l.id === id);
  const other = p.audio.find((a) => a.id === otherId);
  const clip = layer ?? p.clips[i];
  if (!clip) return { problem: 'outside' };
  if (layer) {
    const k = p.clips.findIndex((c) => c.id === otherId);
    const with_ = other ? { ...other, speed: audioSpeed(other) } : k >= 0 ? { ...p.clips[k], at: clipStarts(p)[k] } : null;
    if (!with_) return { problem: 'outside' };
    if (Math.abs(with_.speed - layer.speed) > 1e-3) return { problem: 'speed' };
    let at = with_.at + (layer.start + offset - with_.start) / layer.speed;
    let start = layer.start;
    // What would be before the start of the video is cut off.
    if (at < 0) [at, start] = [0, start - at * layer.speed];
    if (layer.end - start < SHORTEST * layer.speed || at > totalLength(p) - SHORTEST) return { problem: 'outside' };
    const project = putLayer(p, { ...layer, at, start });
    return project ? { project } : { problem: 'full' };
  }
  if (!other) return { problem: 'outside' };
  if (Math.abs(audioSpeed(other) - clip.speed) > 1e-3) return { problem: 'speed' };
  const clipAt = clipStarts(p)[i];
  const place = (start: number) => clipAt + (start - offset - clip.start) / clip.speed;
  let { start, end } = other;
  // The used part of the sound may be another part than the clip needs. Then the right part is used.
  if (place(start) > clipAt + clipLength(clip) - SHORTEST || place(end) < clipAt + SHORTEST) {
    start = clamp(clip.start + offset, 0, other.source);
    end = clamp(clip.end + offset, 0, other.source);
  }
  let at = place(start);
  if (at < 0) [at, start] = [0, start - at * clip.speed];
  if (end - start < SHORTEST * clip.speed) return { problem: 'outside' };
  return { project: updateAudio(p, otherId, { at, start, end }) };
}

/** Clips in the order they were filmed. Those without a date stay in front, in their own order. */
export const byTime = <T extends { taken?: number }>(clips: T[]): T[] => [...clips].sort((a, b) => (a.taken ?? 0) - (b.taken ?? 0));

/** Every file that a project uses. */
export const filesOf = (p: StudioProject) => [...new Set([...p.clips, ...p.layers, ...p.audio].map((x) => x.uri))];

/** Removes a clip, layer, text or sound. */
export function removeItem(p: StudioProject, id: string): StudioProject {
  return { ...p, clips: p.clips.filter((c) => c.id !== id), layers: p.layers.filter((l) => l.id !== id), texts: p.texts.filter((t) => t.id !== id), audio: p.audio.filter((a) => a.id !== id) };
}

/** Puts a copy of a clip, layer, text or sound behind the original. Gives the new project and the id of the copy. */
export function duplicateItem(p: StudioProject, id: string): [StudioProject, string] {
  const copy = newId();
  const clip = p.clips.findIndex((c) => c.id === id);
  if (clip >= 0) return [addClips(p, [{ ...p.clips[clip], id: copy }], clip + 1), copy];
  const layer = p.layers.find((l) => l.id === id);
  if (layer) {
    const next = putLayer(p, { ...layer, id: copy, at: layer.at + clipLength(layer) });
    return next ? [next, copy] : [p, id];
  }
  const text = p.texts.find((t) => t.id === id);
  if (text) return [{ ...p, texts: [...p.texts, { ...text, id: copy, at: text.at + text.length }] }, copy];
  const audio = p.audio.find((a) => a.id === id);
  if (audio) return [{ ...p, audio: [...p.audio, { ...audio, id: copy, at: audio.at + audioLength(audio) }] }, copy];
  return [p, id];
}

/** Puts items that overlap in time on separate rows, so every one can be seen and touched. */
export function rows<T>(items: T[], startOf: (item: T) => number, endOf: (item: T) => number): T[][] {
  const out: T[][] = [];
  for (const item of [...items].sort((a, b) => startOf(a) - startOf(b))) {
    const row = out.find((r) => endOf(r[r.length - 1]) <= startOf(item) + 1e-6);
    if (row) row.push(item);
    else out.push([item]);
  }
  return out;
}

export type History = { past: StudioProject[]; now: StudioProject; future: StudioProject[]; group: string | null };
const MOST_STEPS = 50;

export const startHistory = (now: StudioProject): History => ({ past: [], now, future: [], group: null });

/**
 * Adds a step. Steps with the same `group` directly after each other count as one,
 * so a slider drag is undone in one go.
 */
export function step(h: History, next: StudioProject, group: string | null = null): History {
  if (next === h.now) return h;
  const now = { ...next, changed: Date.now() };
  if (group && group === h.group) return { ...h, now, future: [] };
  return { past: [...h.past, h.now].slice(-MOST_STEPS), now, future: [], group };
}

export function undo(h: History): History {
  if (!h.past.length) return h;
  return { past: h.past.slice(0, -1), now: h.past[h.past.length - 1], future: [h.now, ...h.future], group: null };
}

export function redo(h: History): History {
  if (!h.future.length) return h;
  return { past: [...h.past, h.now], now: h.future[0], future: h.future.slice(1), group: null };
}
