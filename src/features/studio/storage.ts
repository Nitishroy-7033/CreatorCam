import AsyncStorage from '@react-native-async-storage/async-storage';

import { dropClip } from '../../../modules/camera-looks/index';
import type { VlogFolder } from '../vlog/useVlog';
import { filesOf, type StudioProject } from './model/project';

// One entry per project: saving one never touches the others, and a damaged one does not take the rest with it.
const PREFIX = 'studio-v1:';
const VLOG_KEY = 'vlog-v2'; // written by useVlog. The studio only reads it.

/** All projects, the last changed one first. */
export async function loadProjects(): Promise<StudioProject[]> {
  const keys = (await AsyncStorage.getAllKeys()).filter((k) => k.startsWith(PREFIX));
  const entries = await AsyncStorage.multiGet(keys);
  const projects: StudioProject[] = [];
  for (const [, raw] of entries) {
    try {
      const p = raw ? (JSON.parse(raw) as StudioProject) : null;
      if (p?.id && Array.isArray(p.clips) && Array.isArray(p.texts) && Array.isArray(p.audio)) projects.push({ ...p, layers: p.layers ?? [] }); // older projects have no layers
    } catch {
      // A damaged entry is left where it is and not shown.
    }
  }
  return projects.sort((a, b) => b.changed - a.changed);
}

export const saveProject = (p: StudioProject) => AsyncStorage.setItem(PREFIX + p.id, JSON.stringify(p));
/** Whether a project uses this file. The vlog keeps the file of a deleted clip as long as one does. */
export const usedInStudio = async (uri: string) => (await loadProjects()).some((p) => filesOf(p).includes(uri));

/** Deletes a project, and the app's own files that nothing else uses. Files of the phone's gallery are never touched. */
export async function deleteProject(id: string) {
  const all = await loadProjects();
  const gone = all.find((p) => p.id === id);
  await AsyncStorage.removeItem(PREFIX + id);
  const vlog = (await AsyncStorage.getItem(VLOG_KEY)) ?? '';
  const used = new Set(all.filter((p) => p.id !== id).flatMap(filesOf));
  for (const uri of gone ? filesOf(gone) : []) {
    if (!used.has(uri) && !vlog.includes(uri)) await dropClip(uri).catch(() => {});
  }
}

/** The vlog folders that have clips. */
export async function loadVlogFolders(): Promise<VlogFolder[]> {
  try {
    const raw = await AsyncStorage.getItem(VLOG_KEY);
    const folders = raw ? (JSON.parse(raw) as { folders?: VlogFolder[] }).folders : null;
    return (folders ?? []).filter((f) => f.clips.length > 0);
  } catch {
    return [];
  }
}
