import type { Adjust, StudioProject } from './project';

/**
 * A project as OneClick on the computer reads it (src/model/fromCamera.ts there). The project itself goes as it is:
 * OneClick knows how to turn it into its own. When this shape changes, raise `format`.
 */
export type HandoffFile = { uri: string; name: string; kind: 'video' | 'photo' | 'audio'; seconds: number; width: number; height: number };
export type HandoffLook = { name: string; matrix?: number[] | null; file?: number };

const ENDING = { video: 'mp4', photo: 'jpg', audio: 'm4a' };

/** `files` and `luts` are the addresses that go along, in the order of the package. */
export function makeHandoff(
  project: StudioProject,
  probes: HandoffFile[],
  script: string,
  looks: { matrixOf: (look: string) => number[] | null; adjustOf: (a: Adjust) => number[] | null; isLut: (look: string) => boolean; nameOf: (look: string) => string },
): { json: string; files: string[]; luts: string[] } {
  const luts: string[] = [];
  const used: Record<string, HandoffLook> = {};
  const adjusts: Record<string, number[]> = {};
  for (const c of [...project.clips, ...project.layers]) {
    if (!used[c.look]) used[c.look] = looks.isLut(c.look) ? { name: looks.nameOf(c.look), file: luts.push(c.look) - 1 } : { name: c.look, matrix: looks.matrixOf(c.look) };
    const adjust = looks.adjustOf(c.adjust);
    if (adjust) adjusts[c.id] = adjust;
  }
  const files = probes.map((f) => ({ uri: f.uri, name: `${f.name}.${ENDING[f.kind]}`, kind: f.kind, seconds: f.seconds, width: f.width, height: f.height }));
  return { json: JSON.stringify({ format: 1, app: 'creatorcam', project, files, looks: used, adjusts, script: script.trim() || undefined }), files: files.map((f) => f.uri), luts };
}

/** A shot that OneClick still needs. `seconds`: how long it has to be, when it fills an empty space. */
export type Shot = { id: string; text: string; seconds?: number };
export type ShootList = { project: { id: string; name: string }; shots: Shot[] };

/** Reads the answer of OneClick. Null when it does not know shoot lists. */
export function readShootList(json: string): ShootList | null {
  const v = JSON.parse(json) as Partial<ShootList> | null;
  if (!v?.project?.id || !Array.isArray(v.shots)) return null;
  return { project: v.project, shots: v.shots.filter((s) => s && typeof s.id === 'string').map((s) => ({ id: s.id, text: String(s.text ?? ''), seconds: s.seconds })) };
}

/** One new clip for a shot, as OneClick reads it. */
export function makeShot(list: ShootList, shot: Shot, probe: HandoffFile): string {
  const file = { uri: probe.uri, name: `${shotName(shot)}.${ENDING[probe.kind]}`, kind: probe.kind, seconds: probe.seconds, width: probe.width, height: probe.height };
  return JSON.stringify({ format: 1, app: 'creatorcam', shot: { id: shot.id, project: list.project.id }, files: [file] });
}
/**
 * A recording that this phone made while it was live in OneClick. There it takes the place of the live picture.
 * `after`: seconds after the first file of the same recording. `more`: another file follows, because this one was full.
 */
export type Take = { id: string; project: string; device: string; after: number; more: boolean };
export function makeTake(take: Take, name: string, probe: HandoffFile): string {
  const file = { uri: probe.uri, name: `${name}.${ENDING[probe.kind]}`, kind: probe.kind, seconds: probe.seconds, width: probe.width, height: probe.height };
  return JSON.stringify({ format: 1, app: 'creatorcam', take, files: [file] });
}
/** Short enough for the name of a file. */
const shotName = (shot: Shot) => shot.text.replace(/[\\/:*?"<>|\s]+/g, ' ').trim().slice(0, 40).trim() || 'Shot';

const CODE = 'creatorcamera://oneclick?';
export const isComputerCode = (text: string) => text.startsWith(CODE);
/** The name of the computer in a code of OneClick. */
export function computerName(code: string): string {
  const name = /[?&]n=([^&]*)/.exec(code)?.[1] ?? '';
  try {
    return decodeURIComponent(name) || 'your computer';
  } catch {
    return 'your computer';
  }
}
