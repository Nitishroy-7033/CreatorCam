import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useMemo, useState } from 'react';

import { galleryList, type GalleryItem } from '../../../modules/camera-looks/index';

export type { GalleryItem };
export type Filter = 'all' | 'photo' | 'video' | 'favourite';

const FAVOURITES_KEY = 'gallery-favourites-v1';

/** The items of the gallery, newest first, and the ones marked as favourite. Favourites are kept by the app, not the phone. */
export function useGallery() {
  const [items, setItems] = useState<GalleryItem[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [favourites, setFavourites] = useState<Set<string>>(new Set());

  const reload = useCallback(async () => {
    try {
      setItems(await galleryList());
      setFailed(null);
    } catch (e) {
      setFailed(e instanceof Error ? e.message : String(e));
      setItems((old) => old ?? []);
    }
  }, []);

  useEffect(() => {
    void reload();
    AsyncStorage.getItem(FAVOURITES_KEY).then(
      (raw) => setFavourites(new Set(raw ? (JSON.parse(raw) as string[]) : [])),
      () => {},
    );
  }, [reload]);

  const toggleFavourite = useCallback((ids: string[], on?: boolean) => {
    setFavourites((old) => {
      const next = new Set(old);
      const turnOn = on ?? !ids.every((id) => old.has(id));
      ids.forEach((id) => (turnOn ? next.add(id) : next.delete(id)));
      void AsyncStorage.setItem(FAVOURITES_KEY, JSON.stringify([...next]));
      return next;
    });
  }, []);

  return { items, failed, favourites, reload, toggleFavourite };
}

export function filterItems(items: GalleryItem[], filter: Filter, favourites: Set<string>): GalleryItem[] {
  if (filter === 'all') return items;
  if (filter === 'favourite') return items.filter((i) => favourites.has(i.id));
  return items.filter((i) => i.type === filter);
}

/** "Today", "Yesterday", "Mon 21 Dec" or "21 Dec 2025" for older years. */
export function dayName(time: number, now = Date.now()): string {
  const day = (t: number) => new Date(t).toDateString();
  if (day(time) === day(now)) return 'Today';
  if (day(time) === day(now - 86_400_000)) return 'Yesterday';
  const d = new Date(time);
  const sameYear = d.getFullYear() === new Date(now).getFullYear();
  return d.toLocaleDateString(undefined, sameYear ? { weekday: 'short', day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: 'numeric' });
}

/** Rows of `columns` items under a heading for every day. */
export function useRows(items: GalleryItem[], columns: number) {
  return useMemo(() => {
    const rows: ({ kind: 'day'; key: string; name: string; count: number } | { kind: 'row'; key: string; items: GalleryItem[] })[] = [];
    let i = 0;
    while (i < items.length) {
      const name = dayName(items[i].takenAt);
      let end = i;
      while (end < items.length && dayName(items[end].takenAt) === name) end++;
      rows.push({ kind: 'day', key: `d-${items[i].id}`, name, count: end - i });
      for (let k = i; k < end; k += columns) rows.push({ kind: 'row', key: `r-${items[k].id}`, items: items.slice(k, Math.min(end, k + columns)) });
      i = end;
    }
    return rows;
  }, [items, columns]);
}

export function formatBytes(bytes: number): string {
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(2)} GB`;
  if (bytes >= 1e6) return `${(bytes / 1e6).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1e3))} KB`;
}

export function formatLength(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const h = Math.floor(s / 3600);
  const mm = String(Math.floor((s % 3600) / 60)).padStart(h ? 2 : 1, '0');
  return `${h ? `${h}:` : ''}${mm}:${String(s % 60).padStart(2, '0')}`;
}
