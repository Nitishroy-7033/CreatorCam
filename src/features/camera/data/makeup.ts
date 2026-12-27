import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState } from 'react';

export type MakeupColour = { name: string; hex: string };

export const LIP_COLOURS: MakeupColour[] = [
  { name: 'Red', hex: '#C8102E' },
  { name: 'Ruby', hex: '#9B111E' },
  { name: 'Strawberry', hex: '#E8364F' },
  { name: 'Brick', hex: '#A0412D' },
  { name: 'Rose', hex: '#D9607A' },
  { name: 'Pink', hex: '#F06C9B' },
  { name: 'Coral', hex: '#F26B4E' },
  { name: 'Peach', hex: '#EE8E78' },
  { name: 'Nude', hex: '#C08572' },
  { name: 'Berry', hex: '#8E2A55' },
  { name: 'Plum', hex: '#6E2343' },
  { name: 'Wine', hex: '#5E1224' },
];
/** In the order the native side counts them. */
export const LIP_FINISHES = ['Matte', 'Satin', 'Gloss'] as const;

export const BLUSH_COLOURS: MakeupColour[] = [
  { name: 'Peach', hex: '#F6A58B' },
  { name: 'Red', hex: '#E5514F' },
  { name: 'Flower', hex: '#F28CB1' },
  { name: 'Orange red', hex: '#F0703C' },
  { name: 'Apricot', hex: '#F4B183' },
  { name: 'Rose', hex: '#E27D95' },
];
/** In the order the native side counts them. */
export const BLUSH_STYLES = ['Round', 'Sweep', 'Sun-kissed'] as const;

export type MakeupValues = {
  /** The colour's name, or null for no lipstick. */
  lip: string | null;
  lipFinish: number;
  /** 0 to 100. */
  lipAmount: number;
  blush: string | null;
  blushStyle: number;
  blushAmount: number;
};
// Strength starts in the middle, so the first look is natural and not painted.
export const NO_MAKEUP: MakeupValues = { lip: null, lipFinish: 1, lipAmount: 60, blush: null, blushStyle: 0, blushAmount: 50 };

export const isMakeupOn = (v: MakeupValues) => (v.lip !== null && v.lipAmount > 0) || (v.blush !== null && v.blushAmount > 0);

function rgb(list: MakeupColour[], name: string | null): [number, number, number] | null {
  const hex = list.find((c) => c.name === name)?.hex;
  if (!hex) return null;
  return [parseInt(hex.slice(1, 3), 16) / 255, parseInt(hex.slice(3, 5), 16) / 255, parseInt(hex.slice(5, 7), 16) / 255];
}

/**
 * The makeup for the native side, or null when none is on: lip red, green, blue, amount, finish, then blush red,
 * green, blue, amount, style. Colours and amounts are 0 to 1.
 */
export function makeupList(v: MakeupValues): number[] | null {
  if (!isMakeupOn(v)) return null;
  const lip = rgb(LIP_COLOURS, v.lip);
  const blush = rgb(BLUSH_COLOURS, v.blush);
  return [
    ...(lip ?? [0, 0, 0]), lip ? v.lipAmount / 100 : 0, v.lipFinish,
    ...(blush ?? [0, 0, 0]), blush ? v.blushAmount / 100 : 0, v.blushStyle,
  ];
}

const STORAGE_KEY = 'makeup-v1';

/** The makeup that is on, kept between app starts. */
export function useMakeup() {
  const [values, setValues] = useState<MakeupValues>(NO_MAKEUP);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    AsyncStorage.getItem(STORAGE_KEY)
      .then((raw) => {
        if (raw) setValues({ ...NO_MAKEUP, ...(JSON.parse(raw) as Partial<MakeupValues>) });
      })
      .catch(() => {})
      .finally(() => setLoaded(true));
  }, []);

  useEffect(() => {
    if (!loaded) return; // do not overwrite what is stored with the empty start values
    AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(values)).catch(() => {});
  }, [values, loaded]);

  return {
    values,
    set: (change: Partial<MakeupValues>) => setValues((v) => ({ ...v, ...change })),
    reset: () => setValues(NO_MAKEUP),
  };
}

export type Makeup = ReturnType<typeof useMakeup>;
