import { Asset, getPermissionsAsync, requestPermissionsAsync } from 'expo-media-library';
import { useSyncExternalStore } from 'react';

import { dropClip, editCancel, editExport, editSaveSound } from '../../../modules/camera-looks/index';
import { RATIOS, type StudioProject } from './model/project';
import { toPlan } from './toPlan';

export type Quality = 720 | 1080 | 1440 | 2160;
export type Rate = 24 | 30 | 60;
/** `rate` is the most pictures a second; clips with fewer keep their own. `level` is the detail, 1 is normal. */
export type ExportChoice = { soundOnly: boolean; quality: Quality; rate: Rate; small: boolean; level: number; name: string };
type Job =
  | { state: 'idle' }
  | { state: 'busy'; project: string; percent: number; since: number }
  /** `asset` is the video in the gallery, or the address of the sound file. */
  | { state: 'done'; project: string; asset: string; soundOnly: boolean }
  | { state: 'failed'; project: string; message: string };

// Outside the screens: the video keeps being made while the user goes back to the camera.
let job: Job = { state: 'idle' };
const runs = new Set<() => void>();
const set = (next: Job) => {
  job = next;
  runs.forEach((run) => run());
};

export const useExportJob = () =>
  useSyncExternalStore(
    (run) => {
      runs.add(run);
      return () => runs.delete(run);
    },
    () => job,
  );

export const cancelExport = () => editCancel();
export const forgetExport = () => {
  if (job.state !== 'busy') set({ state: 'idle' });
};

/** Bits per second that keep the detail of phone videos. */
export function bitrateFor(p: StudioProject, { quality, rate, small, level }: Omit<ExportChoice, 'name' | 'soundOnly'>): number {
  const shape = RATIOS[p.ratio];
  const pixels = quality * quality * Math.max(shape, 1 / shape);
  return Math.round(pixels * { 24: 26, 30: 30, 60: 45 }[rate] * 0.2 * (small ? 0.6 : 1) * level);
}

export async function startExport(p: StudioProject, choice: ExportChoice) {
  if (job.state === 'busy') return;
  set({ state: 'busy', project: p.id, percent: 0, since: Date.now() });
  try {
    const { soundOnly, quality, rate, small } = choice;
    const name = choice.name.trim() || p.name;
    // Asked first: a finished video that cannot be saved would be lost work.
    const allowed = soundOnly || (await getPermissionsAsync(false, ['photo', 'video'])).granted || (await requestPermissionsAsync(false, ['photo', 'video'])).granted;
    if (!allowed) throw new Error('Allow gallery access, then export again. The video is saved there.');
    const uri = await editExport(toPlan(p), { short: quality, fps: rate, bitrate: bitrateFor(p, choice), small, soundOnly, name }, (percent) => {
      if (job.state === 'busy') set({ ...job, percent });
    });
    const asset = soundOnly ? await editSaveSound(uri, name) : (await Asset.create(uri)).id;
    dropClip(uri).catch(() => {}); // the phone has its own copy now
    set({ state: 'done', project: p.id, asset, soundOnly });
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    set(message.includes('Cancelled') ? { state: 'idle' } : { state: 'failed', project: p.id, message });
  }
}
