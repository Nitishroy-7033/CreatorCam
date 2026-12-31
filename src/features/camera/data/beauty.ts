import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState } from 'react';
import type { ColorMatrix } from './filters';

/** Every beauty control. Values run from 0 (off) to 100. */
export type BeautyKey = 'smooth' | 'tone' | 'brighten' | ShapeKey;
/** The face shape controls, in the order the native side reads them. */
export const SHAPE_KEYS = ['slim', 'vFace', 'chin', 'eyes', 'nose'] as const;
export type ShapeKey = (typeof SHAPE_KEYS)[number];
export type BeautyValues = Record<BeautyKey, number>;
export type BeautyPreset = { name: string; values: BeautyValues; builtIn?: boolean };

export const NO_BEAUTY: BeautyValues = { smooth: 0, tone: 0, brighten: 0, slim: 0, vFace: 0, chin: 0, eyes: 0, nose: 0 };

export const BEAUTY_CONTROLS: { key: BeautyKey; name: string }[] = [
  { key: 'smooth', name: 'Smooth' },
  { key: 'tone', name: 'Skin Tone' },
  { key: 'brighten', name: 'Brighten' },
  { key: 'slim', name: 'Slim Face' },
  { key: 'vFace', name: 'V Face' },
  { key: 'chin', name: 'Chin' },
  { key: 'eyes', name: 'Enlarge Eyes' },
  { key: 'nose', name: 'Nose' },
];

const ZERO_SHAPE = { slim: 0, vFace: 0, chin: 0, eyes: 0, nose: 0 };

export const BUILT_IN_PRESETS: BeautyPreset[] = [
  { name: 'Natural', values: { ...ZERO_SHAPE, smooth: 30, tone: 15, brighten: 10 }, builtIn: true },
  { name: 'Soft', values: { ...ZERO_SHAPE, smooth: 50, tone: 20, brighten: 15, slim: 25, eyes: 20 }, builtIn: true },
  { name: 'Glam', values: { ...ZERO_SHAPE, smooth: 65, tone: 35, brighten: 25, slim: 45, vFace: 40, eyes: 40, nose: 30 }, builtIn: true },
  { name: 'Slim', values: { ...ZERO_SHAPE, smooth: 20, tone: 0, brighten: 0, slim: 70, vFace: 60, chin: 35 }, builtIn: true },
];

/** The controls that show: all of them, or the two colour ones where the live picture can show nothing else. */
export const beautyControls = (full: boolean) => (full ? BEAUTY_CONTROLS : BEAUTY_CONTROLS.filter((c) => c.key === 'tone' || c.key === 'brighten'));

/** With `full` false only the two colour controls count: a smoothing set in a video mode does nothing on such a photo. */
export const isBeautyOn = (v: BeautyValues, full = true) => beautyControls(full).some((c) => v[c.key] > 0);

/** The face shape amounts for the native side (0 to 1 each), or null when none is on. */
export function shapeAmounts(v: BeautyValues): number[] | null {
  const list = SHAPE_KEYS.map((k) => v[k] / 100);
  return list.some((n) => n > 0) ? list : null;
}

/**
 * Skin tone and brightness as one colour matrix, so they reach saved photos and videos the same way filters do.
 * Tone warms the picture with a little rose; brighten lifts it, more in the darks than the highlights.
 */
export function beautyMatrix(v: BeautyValues): ColorMatrix | null {
  if (v.tone === 0 && v.brighten === 0) return null;
  const t = v.tone / 100;
  const b = v.brighten / 100;
  const gain = 1 + 0.08 * b;
  const lift = 14 * b;
  return [
    gain * (1 + 0.06 * t), 0, 0, 0, lift + 4 * t,
    0, gain * (1 + 0.01 * t), 0, 0, lift,
    0, 0, gain * (1 - 0.03 * t), 0, lift,
    0, 0, 0, 1, 0,
  ];
}

const STORAGE_KEY = 'beauty-v1';
type Stored = { values: BeautyValues; presets: BeautyPreset[] };

/** The current beauty values and the user's own presets, kept between app starts. */
export function useBeauty() {
  const [values, setValues] = useState<BeautyValues>(NO_BEAUTY);
  const [saved, setSaved] = useState<BeautyPreset[]>([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    AsyncStorage.getItem(STORAGE_KEY)
      .then((raw) => {
        if (!raw) return;
        const data = JSON.parse(raw) as Partial<Stored>;
        if (data.values) setValues({ ...NO_BEAUTY, ...data.values });
        if (Array.isArray(data.presets)) setSaved(data.presets);
      })
      .catch(() => {})
      .finally(() => setLoaded(true));
  }, []);

  useEffect(() => {
    if (!loaded) return; // do not overwrite what is stored with the empty start values
    const data: Stored = { values, presets: saved };
    AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(data)).catch(() => {});
  }, [values, saved, loaded]);

  return {
    values,
    presets: [...BUILT_IN_PRESETS, ...saved],
    set: (key: BeautyKey, value: number) => setValues((v) => ({ ...v, [key]: Math.round(Math.min(100, Math.max(0, value))) })),
    apply: (preset: BeautyPreset) => setValues({ ...NO_BEAUTY, ...preset.values }),
    reset: () => setValues(NO_BEAUTY),
    /** Saves the current values under a name; the same name replaces the old one. */
    savePreset: (name: string) =>
      setSaved((list) => [...list.filter((p) => p.name !== name), { name, values }]),
    deletePreset: (name: string) => setSaved((list) => list.filter((p) => p.name !== name)),
  };
}

export type Beauty = ReturnType<typeof useBeauty>;
