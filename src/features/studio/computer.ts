import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';

import { computerAsk, computerCancel, computerCheck, computerSave, computerSend, editProbe, onHandoff } from '../../../modules/camera-looks/index';
import { adjustMatrix, filterMatrix } from '../camera/data/filters';
import { readLuts } from '../camera/data/useLuts';
import { readScript } from '../settings/CameraSettings';
import { isLut } from './looks';
import { computerName, type HandoffFile, makeHandoff, makeShot, readShootList, type ShootList, type Shot } from './model/handoff';
import { filesOf, type StudioProject } from './model/project';

const STORAGE_KEY = 'oneclick-link-v1';

const LIST_KEY = 'oneclick-links-list-v1';

/** The code of the computer that is used now (scanned or chosen last), or null. */
export const savedComputer = () => AsyncStorage.getItem(STORAGE_KEY).catch(() => null);

// Every computer that was linked, so the settings can show them, switch between them and remove them.
let computers: string[] = [];
const computerRuns = new Set<() => void>();
const setComputers = (next: string[]) => {
  computers = next;
  computerRuns.forEach((run) => run());
  void AsyncStorage.setItem(LIST_KEY, JSON.stringify(next)).catch(() => {});
};
// The list from the last start. The computer of the older single link comes in too.
void (async () => {
  try {
    const kept = JSON.parse((await AsyncStorage.getItem(LIST_KEY)) ?? '[]');
    const list = Array.isArray(kept) ? kept.filter((c): c is string => typeof c === 'string') : [];
    const last = await savedComputer();
    if (last && !list.includes(last)) list.push(last);
    if (list.length) setComputers(list);
  } catch {}
})();

/** The linked computers, as their codes. Show them with computerName. */
export const useComputers = () =>
  useSyncExternalStore(
    (run) => {
      computerRuns.add(run);
      return () => computerRuns.delete(run);
    },
    () => computers,
  );

/** Tries a scanned code and keeps it when the computer answers. Gives the name of the computer. */
export async function connectComputer(code: string): Promise<string> {
  await computerCheck(code);
  await AsyncStorage.setItem(STORAGE_KEY, code);
  // The same computer scanned again replaces its old code.
  const name = computerName(code);
  setComputers([...computers.filter((c) => computerName(c) !== name), code]);
  return name;
}

/** Makes this computer the one that gets the live picture and the projects. */
export async function chooseComputer(code: string) {
  await AsyncStorage.setItem(STORAGE_KEY, code);
}

/** Removes a linked computer. To link it again, scan its code again. */
export async function forgetComputer(code: string) {
  const rest = computers.filter((c) => c !== code);
  setComputers(rest);
  if ((await savedComputer()) === code) {
    const next = rest[rest.length - 1];
    if (next) await AsyncStorage.setItem(STORAGE_KEY, next);
    else await AsyncStorage.removeItem(STORAGE_KEY);
  }
}

export type HandoffJob =
  | { state: 'idle' }
  /** The user has to scan the code of OneClick first. */
  | { state: 'code' }
  | { state: 'busy'; name: string; percent: number }
  | { state: 'done'; name: string; computer: string | null }
  | { state: 'failed'; name: string; message: string };

// Outside the screens, so sending goes on while the user edits.
let job: HandoffJob = { state: 'idle' };
const runs = new Set<() => void>();
const set = (next: HandoffJob) => {
  job = next;
  runs.forEach((run) => run());
};
export const useHandoffJob = () =>
  useSyncExternalStore(
    (run) => {
      runs.add(run);
      return () => runs.delete(run);
    },
    () => job,
  );
export const cancelHandoff = () => computerCancel();
export const forgetHandoff = () => {
  if (job.state !== 'busy') set({ state: 'idle' });
};

/** Gives a project to OneClick: over Wi-Fi, or as a file in the downloads of the phone. */
export async function handOff(p: StudioProject, way: 'wifi' | 'file') {
  if (job.state === 'busy') return;
  set({ state: 'busy', name: p.name, percent: 0 });
  const listener = onHandoff(({ percent }) => {
    if (job.state === 'busy') set({ ...job, percent });
  });
  try {
    const code = way === 'wifi' ? await savedComputer() : null;
    if (way === 'wifi' && !code) return set({ state: 'code' });
    if (!p.clips.length) throw new Error('This project has no clips yet');
    const probes = (await Promise.all(
      filesOf(p).map((uri) =>
        editProbe(uri).catch(() => {
          throw new Error('A clip of this project is no longer on the phone');
        }),
      ),
    )) as HandoffFile[];
    const names = new Map((await readLuts()).map((l) => [l.path, l.name]));
    const { json, files, luts } = makeHandoff(p, probes, await readScript(), { matrixOf: filterMatrix, adjustOf: adjustMatrix, isLut, nameOf: (path) => names.get(path) ?? 'My look' });
    if (code) await computerSend(code, p.name, json, files, luts);
    else await computerSave(p.name, json, files, luts);
    set({ state: 'done', name: p.name, computer: code && computerName(code) });
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    set(message.includes('Cancelled') ? { state: 'idle' } : { state: 'failed', name: p.name, message });
  } finally {
    listener.remove();
  }
}

/** The shoot list of the project that is open in OneClick. */
export async function getShootList(): Promise<ShootList> {
  const code = await savedComputer();
  if (!code) throw new Error('On the computer, open OneClick and choose “Connect phone”. Then scan the code with the camera');
  const list = readShootList(await computerAsk(code, 'shots'));
  if (!list) throw new Error('OneClick did not answer. Open and update it on the computer');
  return list;
}

/** Sends a new clip to its place in OneClick. */
export async function sendShot(list: ShootList, shot: Shot, uri: string) {
  const code = await savedComputer();
  if (!code) throw new Error('The computer is not connected any more');
  const probe = (await editProbe(uri)) as HandoffFile;
  await computerSend(code, shot.text.slice(0, 60) || 'Shot', makeShot(list, shot, probe), [uri], []);
}
