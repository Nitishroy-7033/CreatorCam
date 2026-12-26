import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useRef, useState } from 'react';

import { dropClip, joinClips, keepClip } from '../../../modules/camera-looks/index';

/** One take. `start` and `end` are the part to use, in seconds: whole clips today, ready for the full editor later. */
export type VlogClip = { uri: string; picture: string; seconds: number; start: number; end: number; look: string; front: boolean };
/** What the first clip was recorded with. Later clips use the same, so they can be joined without losing quality. */
export type VlogFormat = { size: number; cut: number; ratio: string; hevc: boolean; /** Missing in vlogs from before it could be chosen: 30. */ fps?: number };
type Project = { clips: VlogClip[]; format: VlogFormat | null; trash: string[] };

const STORAGE_KEY = 'vlog-v1';
const UNDO_TIME = 6000;
const EMPTY: Project = { clips: [], format: null, trash: [] };

// Outside the hook: the video keeps being made while the user looks at the gallery or the settings.
let making: number | null = null; // percent
let report: (percent: number | null) => void = () => {};
const setMaking = (percent: number | null) => {
  making = percent;
  report(percent);
};

/** The vlog being made. It is saved after every change, so closing the app loses nothing. */
export function useVlog() {
  const [project, setProject] = useState<Project>(EMPTY);
  const [removed, setRemoved] = useState<{ clip: VlogClip; index: number } | null>(null); // can still be undone
  const [exporting, setExporting] = useState(making); // percent
  const loaded = useRef(false);
  const adding = useRef<Promise<unknown>>(Promise.resolve()); // clips still being stored, one after the other
  const latest = useRef(project);
  latest.current = project;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    report = setExporting;
    setExporting(making);
    AsyncStorage.getItem(STORAGE_KEY)
      .then((raw) => {
        if (!raw) return;
        const saved = { ...EMPTY, ...(JSON.parse(raw) as Partial<Project>) };
        saved.trash.forEach((uri) => dropClip(uri).catch(() => {})); // deleted just before the app was closed
        setProject({ ...saved, trash: [] });
      })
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
    uris.forEach((uri) => dropClip(uri).catch(() => {}));
    setProject((p) => ({ ...p, trash: p.trash.filter((uri) => !uris.includes(uri)) }));
  };

  return {
    clips: project.clips,
    format: project.clips.length ? project.format : null,
    removed,
    exporting,
    /** Stores a new clip. The camera does not have to wait for it. */
    add: (uri: string, format: VlogFormat, info: { look: string; front: boolean }) => {
      const store = async () => {
        const kept = await keepClip(uri);
        const clip: VlogClip = { ...kept, start: 0, end: kept.seconds, ...info };
        setProject((p) => ({ ...p, clips: [...p.clips, clip], format: p.clips.length ? p.format : format }));
      };
      const done = adding.current.then(store);
      adding.current = done.catch(() => {});
      return done;
    },
    move: (from: number, to: number) =>
      setProject((p) => {
        const clips = [...p.clips];
        clips.splice(to, 0, ...clips.splice(from, 1));
        return { ...p, clips };
      }),
    remove: (index: number) => {
      const clip = project.clips[index];
      if (!clip || making !== null) return; // the clips are being read
      if (timer.current) clearTimeout(timer.current);
      if (removed) empty([removed.clip.uri]);
      setProject((p) => ({ ...p, clips: p.clips.filter((c) => c.uri !== clip.uri), trash: [...p.trash, clip.uri] }));
      setRemoved({ clip, index });
      timer.current = setTimeout(() => {
        setRemoved(null);
        empty([clip.uri]);
      }, UNDO_TIME);
    },
    undo: () => {
      if (!removed) return;
      if (timer.current) clearTimeout(timer.current);
      setProject((p) => {
        const clips = [...p.clips];
        clips.splice(removed.index, 0, removed.clip);
        return { ...p, clips, trash: p.trash.filter((uri) => uri !== removed.clip.uri) };
      });
      setRemoved(null);
    },
    /** Deletes every clip and starts again. */
    clear: () => {
      if (making !== null) return;
      if (timer.current) clearTimeout(timer.current);
      [...project.clips.map((c) => c.uri), ...project.trash].forEach((uri) => dropClip(uri).catch(() => {}));
      setRemoved(null);
      setProject(EMPTY);
    },
    /** Joins the clips in order into one new video and gives its address. */
    make: async () => {
      if (making !== null) throw new Error('The video is already being made');
      setMaking(0);
      try {
        await adding.current;
        await new Promise((next) => setTimeout(next, 50)); // the last clip is in the list after the next render
        return await joinClips(latest.current.clips.map((c) => c.uri), setMaking);
      } finally {
        setMaking(null);
      }
    },
  };
}

export type Vlog = ReturnType<typeof useVlog>;
