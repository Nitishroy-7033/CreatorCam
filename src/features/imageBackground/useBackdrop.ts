import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useRef, useState } from 'react';

export type BoxKind = 'circle' | 'box' | 'square';
/** The middle of the shape and its width, as shares of the whole 16:9 picture. */
export type Place = { x: number; y: number; width: number };
export type Backdrop = { kind: BoxKind; picture: string | null; place: Place };

const STORAGE_KEY = 'image-background-v1';
export const boxTall = (kind: BoxKind) => (kind === 'box' ? 4 / 3 : 1);

/** The picture behind the camera, and the shape, place and size of the camera on it. Kept on the phone. */
export function useBackdrop() {
  const [value, setValue] = useState<Backdrop>({ kind: 'circle', picture: null, place: { x: 0.5, y: 0.55, width: 0.6 } });
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    AsyncStorage.getItem(STORAGE_KEY)
      .then((raw) => {
        if (raw) setValue((v) => ({ ...v, ...(JSON.parse(raw) as Partial<Backdrop>) }));
      })
      .catch(() => {})
      .finally(() => setLoaded(true));
  }, []);

  useEffect(() => {
    if (loaded) AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(value)).catch(() => {});
  }, [value, loaded]);

  const place = useRef(value.place);
  place.current = value.place;
  return { ...value, placeRef: place, set: (change: Partial<Backdrop>) => setValue((v) => ({ ...v, ...change })) };
}
