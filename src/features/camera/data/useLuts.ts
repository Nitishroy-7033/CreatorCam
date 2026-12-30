import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useRef, useState } from 'react';

import { computerLuts, deleteLut, importLut } from '../../../../modules/camera-looks/index';
import { effectMatrix, effectSmooth, fxList } from './effects';
import { type ColorMatrix, FILTER_NAMES, filterMatrix } from './filters';

/** A colour look the user brought in from a .cube file. `path` is its place inside the app and also its id. */
export type SavedLut = { path: string; name: string; /** Its id in OneClick, when it came from there. */ from?: string };
type Stored = { luts: SavedLut[]; amounts: Record<string, number> };

const STORAGE_KEY = 'camera-luts-v1';
const IDENTITY: ColorMatrix = [1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0];

/** The user's own looks, for code outside of a screen. */
export async function readLuts(): Promise<SavedLut[]> {
  try {
    const data = JSON.parse((await AsyncStorage.getItem(STORAGE_KEY)) ?? '{}') as Partial<Stored>;
    return Array.isArray(data.luts) ? data.luts : [];
  } catch {
    return [];
  }
}

/** The user's own looks, and how strong every look is (0 to 100, for built-in filters too). Kept on the phone. */
export function useLuts() {
  const [luts, setLuts] = useState<SavedLut[]>([]);
  const [amounts, setAmounts] = useState<Record<string, number>>({});
  const loaded = useRef(false);
  const written = useRef<SavedLut[] | null>(null);

  useEffect(() => {
    AsyncStorage.getItem(STORAGE_KEY)
      .then((raw) => {
        if (!raw) return;
        const data = JSON.parse(raw) as Partial<Stored>;
        if (Array.isArray(data.luts)) setLuts(data.luts);
        if (data.amounts) setAmounts(data.amounts);
      })
      .catch(() => {})
      .finally(() => {
        loaded.current = true;
      });
  }, []);

  useEffect(() => {
    if (!loaded.current) return;
    const write = () => AsyncStorage.setItem(STORAGE_KEY, JSON.stringify({ luts, amounts })).catch(() => {});
    // A short wait, so dragging the slider does not write on every step. The list itself is written at once.
    const soon = written.current === luts;
    written.current = luts;
    if (!soon) {
      write();
      return;
    }
    const t = setTimeout(write, 300);
    return () => clearTimeout(t);
  }, [luts, amounts]);

  const amountOf = (key: string) => amounts[key] ?? 100;
  return {
    luts,
    find: (key: string) => luts.find((l) => l.path === key) ?? null,
    /** What to call a look on screen. */
    nameOf: (key: string) => luts.find((l) => l.path === key)?.name ?? key,
    amountOf,
    amounts,
    setAmounts,
    setAmount: (key: string, value: number) => setAmounts((all) => ({ ...all, [key]: Math.max(0, Math.min(100, value)) })),
    /** The colour matrix of a built-in filter at its strength, or null. */
    matrixOf: (key: string): ColorMatrix | null => {
      const matrix = filterMatrix(key) ?? effectMatrix(key);
      const t = amountOf(key) / 100;
      return matrix && t > 0 ? matrix.map((v, i) => IDENTITY[i] + (v - IDENTITY[i]) * t) : null;
    },
    /** What an effect draws on top of its colours, at its strength, or null. */
    fxOf: (key: string) => fxList(key, amountOf(key) / 100),
    /** How much an effect softens skin, 0 to 1. */
    smoothOf: (key: string) => effectSmooth(key, amountOf(key) / 100),
    /** Lets the user pick a .cube file. Gives the new look, or null when nothing was picked. */
    add: async (): Promise<SavedLut | null> => {
      const picked = await importLut();
      if (!picked) return null;
      setLuts((all) => {
        let name = picked.name;
        for (let n = 2; all.some((l) => l.name === name); n++) name = `${picked.name} ${n}`;
        return [...all, { path: picked.path, name }];
      });
      return picked;
    },
    /** Gets the LUTs of OneClick on the connected computer. Gives how many are new. */
    addFromComputer: async (code: string): Promise<number> => {
      const found = await computerLuts(code, luts.flatMap((l) => l.from ?? []));
      // A look that this phone gave to OneClick comes back with its own name.
      const own = new Set([...FILTER_NAMES, ...luts.map((l) => l.name)]);
      const fresh = found.filter((l) => !own.has(l.name));
      for (const l of found) if (own.has(l.name)) deleteLut(l.path).catch(() => {});
      setLuts((all) => [...all, ...fresh.map((l) => ({ path: l.path, name: l.name, from: l.id }))]);
      return fresh.length;
    },
    rename: (path: string, name: string) => setLuts((all) => all.map((l) => (l.path === path ? { ...l, name } : l))),
    remove: (path: string) => {
      setLuts((all) => all.filter((l) => l.path !== path));
      deleteLut(path).catch(() => {});
    },
  };
}

export type Luts = ReturnType<typeof useLuts>;
