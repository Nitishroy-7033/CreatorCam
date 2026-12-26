import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useRef, useState } from 'react';

import { dropClip, joinClips, keepClip } from '../../../modules/camera-looks/index';
import { usedInStudio } from '../studio/storage';

/** One take. `start` and `end` are the part to use, in seconds: whole clips today, ready for the full editor later. */
export type VlogClip = { uri: string; picture: string; seconds: number; start: number; end: number; look: string; front: boolean; /** When it was recorded (ms). Missing in clips from before it was kept. */ taken?: number };
/** A named group of clips, for example one trip. New clips go to the active folder. */
export type VlogFolder = { id: string; name: string; clips: VlogClip[]; created: number };
type Project = { folders: VlogFolder[]; active: string; trash: string[] };
type Removed = { clips: { clip: VlogClip; index: number }[]; folderId: string };

const STORAGE_KEY = 'vlog-v2';
const OLD_KEY = 'vlog-v1'; // one list of clips, before folders
const UNDO_TIME = 6000;

const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const newFolder = (name: string): VlogFolder => ({ id: newId(), name, clips: [], created: Date.now() });
const firstProject = (): Project => {
  const folder = newFolder('Vlog 1');
  return { folders: [folder], active: folder.id, trash: [] };
};
/** A name not used yet: "Vlog 2", "Vlog 3", … */
const freeName = (folders: VlogFolder[]) => {
  let n = folders.length + 1;
  while (folders.some((f) => f.name === `Vlog ${n}`)) n++;
  return `Vlog ${n}`;
};
const updateFolder = (p: Project, id: string, change: (f: VlogFolder) => VlogFolder): Project => ({
  ...p,
  folders: p.folders.map((f) => (f.id === id ? change(f) : f)),
});

// Outside the hook: the video keeps being made while the user looks at the gallery or the settings.
let making: number | null = null; // percent
let report: (percent: number | null) => void = () => {};
const setMaking = (percent: number | null) => {
  making = percent;
  report(percent);
};

/** Deletes the file of a clip, unless a studio project still uses it. */
const drop = async (uri: string) => {
  if (!(await usedInStudio(uri))) await dropClip(uri);
};

/** The vlog folders and their clips. They are saved after every change, so closing the app loses nothing. */
export function useVlog() {
  const [project, setProject] = useState<Project>(firstProject);
  const [removed, setRemoved] = useState<Removed | null>(null); // can still be undone
  const [exporting, setExporting] = useState(making); // percent
  const loaded = useRef(false);
  const adding = useRef<Promise<unknown>>(Promise.resolve()); // clips still being stored, one after the other
  const latest = useRef(project);
  latest.current = project;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    report = setExporting;
    setExporting(making);
    (async () => {
      const raw = await AsyncStorage.getItem(STORAGE_KEY);
      let saved: Project | null = raw ? (JSON.parse(raw) as Project) : null;
      if (!saved) {
        // Clips from before folders move into the first folder.
        const old = await AsyncStorage.getItem(OLD_KEY);
        if (old) {
          const o = JSON.parse(old) as { clips?: VlogClip[]; trash?: string[] };
          const first = firstProject();
          first.folders[0].clips = o.clips ?? [];
          first.trash = o.trash ?? [];
          saved = first;
        }
      }
      if (!saved?.folders?.length) return;
      saved.trash?.forEach((uri) => drop(uri).catch(() => {})); // deleted just before the app was closed
      const active = saved.folders.some((f) => f.id === saved.active) ? saved.active : saved.folders[0].id;
      setProject({ folders: saved.folders, active, trash: [] });
      AsyncStorage.removeItem(OLD_KEY).catch(() => {});
    })()
      .catch(() => {})
      .finally(() => {
        loaded.current = true;
      });
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  useEffect(() => {
    if (loaded.current) AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(project)).catch(() => {});
  }, [project]);

  /** Deletes for good what was removed and can no longer be undone. */
  const empty = (uris: string[]) => {
    uris.forEach((uri) => drop(uri).catch(() => {}));
    setProject((p) => ({ ...p, trash: p.trash.filter((uri) => !uris.includes(uri)) }));
  };
  const finishUndo = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };

  const activeFolder = project.folders.find((f) => f.id === project.active) ?? project.folders[0];

  return {
    folders: project.folders,
    activeFolder,
    removed,
    exporting,
    /** New clips go to this folder. */
    setActive: (id: string) => setProject((p) => (p.folders.some((f) => f.id === id) ? { ...p, active: id } : p)),
    /** Makes a new empty folder and records into it. Gives its id. */
    createFolder: (name?: string) => {
      const folder = newFolder(name?.trim() || freeName(latest.current.folders));
      setProject((p) => ({ ...p, folders: [...p.folders, folder], active: folder.id }));
      return folder.id;
    },
    renameFolder: (id: string, name: string) => {
      const clean = name.trim();
      if (clean) setProject((p) => updateFolder(p, id, (f) => ({ ...f, name: clean })));
    },
    /** Deletes a folder and its clips for good. There is always at least one folder. */
    deleteFolder: (id: string) => {
      if (making !== null) return;
      const folder = latest.current.folders.find((f) => f.id === id);
      if (!folder) return;
      if (removed?.folderId === id) {
        finishUndo();
        setRemoved(null);
      }
      folder.clips.forEach((c) => drop(c.uri).catch(() => {}));
      setProject((p) => {
        const left = p.folders.filter((f) => f.id !== id);
        if (!left.length) return firstProject();
        return { ...p, folders: left, active: p.active === id ? left[left.length - 1].id : p.active };
      });
    },
    /** Stores a new clip in the active folder. The camera does not have to wait for it. */
    add: (uri: string, info: { look: string; front: boolean }) => {
      const folderId = latest.current.active;
      const store = async () => {
        const kept = await keepClip(uri);
        const clip: VlogClip = { ...kept, start: 0, end: kept.seconds, ...info, taken: Date.now() };
        // The folder may have been deleted meanwhile: the clip then goes to the active one.
        setProject((p) => updateFolder(p, p.folders.some((f) => f.id === folderId) ? folderId : p.active, (f) => ({ ...f, clips: [...f.clips, clip] })));
      };
      const done = adding.current.then(store);
      adding.current = done.catch(() => {});
      return done;
    },
    /** Moves one clip to another place in its folder. */
    move: (folderId: string, from: number, to: number) =>
      setProject((p) =>
        updateFolder(p, folderId, (f) => {
          const clips = [...f.clips];
          if (to < 0 || to >= clips.length) return f;
          clips.splice(to, 0, ...clips.splice(from, 1));
          return { ...f, clips };
        }),
      ),
    /** Moves clips to the end of another folder. */
    moveTo: (uris: string[], toId: string) =>
      setProject((p) => {
        const moving = p.folders.flatMap((f) => (f.id === toId ? [] : f.clips.filter((c) => uris.includes(c.uri))));
        return {
          ...p,
          folders: p.folders.map((f) => (f.id === toId ? { ...f, clips: [...f.clips, ...moving] } : { ...f, clips: f.clips.filter((c) => !uris.includes(c.uri)) })),
        };
      }),
    /** Removes clips from a folder. They can be brought back with undo for a few seconds. */
    remove: (folderId: string, uris: string[]) => {
      if (making !== null) return;
      const folder = latest.current.folders.find((f) => f.id === folderId);
      const gone = folder ? folder.clips.map((clip, index) => ({ clip, index })).filter(({ clip }) => uris.includes(clip.uri)) : [];
      if (!gone.length) return;
      finishUndo();
      if (removed) empty(removed.clips.map((r) => r.clip.uri));
      setProject((p) => ({
        ...updateFolder(p, folderId, (f) => ({ ...f, clips: f.clips.filter((c) => !uris.includes(c.uri)) })),
        trash: [...p.trash, ...uris],
      }));
      setRemoved({ clips: gone, folderId });
      timer.current = setTimeout(() => {
        setRemoved(null);
        empty(gone.map((g) => g.clip.uri));
      }, UNDO_TIME);
    },
    undo: () => {
      if (!removed) return;
      finishUndo();
      const back = removed.clips.map((r) => r.clip.uri);
      setProject((p) => {
        const folderId = p.folders.some((f) => f.id === removed.folderId) ? removed.folderId : p.active;
        return {
          ...updateFolder(p, folderId, (f) => {
            const clips = [...f.clips];
            removed.clips.forEach(({ clip, index }) => clips.splice(Math.min(index, clips.length), 0, clip));
            return { ...f, clips };
          }),
          trash: p.trash.filter((uri) => !back.includes(uri)),
        };
      });
      setRemoved(null);
    },
    /** Joins a folder's clips in order into one new video and gives its address. Not shown yet: clips of mixed sizes need re-encoding first. */
    make: async (folderId: string) => {
      if (making !== null) throw new Error('The video is already being made');
      setMaking(0);
      try {
        await adding.current;
        await new Promise((next) => setTimeout(next, 50)); // the last clip is in the list after the next render
        const folder = latest.current.folders.find((f) => f.id === folderId);
        return await joinClips(folder?.clips.map((c) => c.uri) ?? [], setMaking);
      } finally {
        setMaking(null);
      }
    },
  };
}

export type Vlog = ReturnType<typeof useVlog>;
