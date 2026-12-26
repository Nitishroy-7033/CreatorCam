import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { showToast } from '../../components/Toast';
import { type History, redo, startHistory, step, type StudioProject, undo } from './model/project';
import { saveProject } from './storage';

/** The open project with undo and redo. Every change is saved shortly after it is made, and at once when the app is left. */
export function useEditor(first: StudioProject) {
  const [history, setHistory] = useState<History>(() => startHistory(first));
  const latest = useRef(history);
  const saved = useRef(first);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const save = useCallback(async () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const now = latest.current.now;
    if (now === saved.current) return;
    try {
      await saveProject(now);
      saved.current = now;
    } catch {
      showToast('error', 'Project not saved', 'The phone may be out of space.');
    }
  }, []);

  const put = useCallback(
    (next: History) => {
      if (next === latest.current) return;
      latest.current = next;
      setHistory(next);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => void save(), 400);
    },
    [save],
  );

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => state !== 'active' && void save());
    return () => {
      sub.remove();
      void save();
    };
  }, [save]);

  return {
    project: history.now,
    /** The newest project, also inside handlers that were made earlier. */
    current: () => latest.current.now,
    canUndo: history.past.length > 0,
    canRedo: history.future.length > 0,
    /** Changes with the same group directly after each other are undone together. */
    change: useCallback((make: (p: StudioProject) => StudioProject, group?: string) => put(step(latest.current, make(latest.current.now), group ?? null)), [put]),
    /** Ends a group: the next change is a new step, also when it has the same group. */
    settle: useCallback(() => {
      latest.current = { ...latest.current, group: null };
    }, []),
    undo: useCallback(() => put(undo(latest.current)), [put]),
    redo: useCallback(() => put(redo(latest.current)), [put]),
    save,
  };
}
