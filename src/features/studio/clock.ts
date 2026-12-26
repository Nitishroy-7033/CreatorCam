import { useSyncExternalStore } from 'react';

/** The time on the timeline. Kept outside React state, so playing redraws only the parts that show the time. */
export type Clock = { get(): number; set(time: number): void; subscribe(run: () => void): () => void };

export function createClock(): Clock {
  let time = 0;
  const runs = new Set<() => void>();
  return {
    get: () => time,
    set: (t) => {
      if (t === time) return;
      time = t;
      runs.forEach((run) => run());
    },
    subscribe: (run) => {
      runs.add(run);
      return () => runs.delete(run);
    },
  };
}

/** Redraws only when the picked value changes. `pick` must give a plain value, not a new object. */
export function useClock<T extends string | number | boolean>(clock: Clock, pick: (time: number) => T): T {
  return useSyncExternalStore(clock.subscribe, () => pick(clock.get()));
}

export function formatTime(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds + 0.001));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}
