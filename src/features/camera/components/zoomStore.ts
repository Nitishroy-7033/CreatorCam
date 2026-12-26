/**
 * The chosen zoom level, kept outside React state on purpose: a pinch changes it many times a second,
 * and redrawing the whole camera page each time is what made zooming jerky.
 */
export type ZoomStore = {
  get: () => number;
  /** `byFinger` is true while a finger drags or pinches, so the lens follows closely instead of gliding slowly. */
  set: (level: number, byFinger?: boolean) => void;
  subscribe: (listener: () => void) => () => void;
};

export function createZoomStore(moveLens: (level: number, byFinger: boolean) => void): ZoomStore {
  let level = 1;
  const listeners = new Set<() => void>();
  return {
    get: () => level,
    set: (next, byFinger = false) => {
      if (next === level) return;
      level = next;
      moveLens(next, byFinger);
      listeners.forEach((l) => l());
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
