import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';

import { computerSend, editProbe, obsState } from '../../../modules/camera-looks/index';
import { savedComputer } from '../studio/computer';
import { type HandoffFile, makeTake, type Take } from '../studio/model/handoff';

/**
 * The recordings this phone made while it was live in OneClick. They go there over the Wi-Fi by themselves, one after the
 * other, and wait here until the computer has them: also when the app is closed in between. They stay on the phone.
 */
type Original = { uri: string; name: string; take: Take };

const STORAGE_KEY = 'oneclick-originals-v1';
const AGAIN_MS = 20_000;

let list: Original[] | null = null; // null until it is read
let sending = false;
let recording = false;
let timer: ReturnType<typeof setTimeout> | null = null;
const watchers = new Set<() => void>();

async function read(): Promise<Original[]> {
  if (list) return list;
  const saved = await AsyncStorage.getItem(STORAGE_KEY).catch(() => null);
  let old: Original[] = [];
  try {
    old = saved ? JSON.parse(saved) : [];
  } catch {}
  return (list ??= old);
}

async function change(next: (all: Original[]) => Original[]) {
  list = next(await read());
  watchers.forEach((w) => w());
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(list)).catch(() => {});
}

/** How many recordings still have to go to OneClick. */
export const useOriginals = () =>
  useSyncExternalStore(
    (run) => {
      watchers.add(run);
      return () => watchers.delete(run);
    },
    () => list?.length ?? 0,
  );

export async function keepOriginal(uri: string, take: Omit<Take, 'device'>) {
  const name = `${obsState().id ? 'Phone' : 'Camera'} ${new Date().toTimeString().slice(0, 5).replace(':', '-')}`;
  await change((all) => [...all, { uri, name, take: { ...take, device: obsState().id ?? '' } }]);
  void sendOriginals();
}

/** Nothing is sent while a clip is recorded: the live picture needs the Wi-Fi, and the camera needs the phone. */
export function holdOriginals(on: boolean) {
  recording = on;
  if (!on) void sendOriginals();
}

export async function sendOriginals(): Promise<void> {
  if (sending || recording) return;
  sending = true;
  if (timer) clearTimeout(timer);
  timer = null;
  try {
    while (!recording) {
      const next = (await read())[0];
      if (!next) return;
      const code = await savedComputer();
      if (!code) break;
      const probe = await editProbe(next.uri).catch(() => null);
      // A clip that was deleted on the phone cannot be sent any more. OneClick keeps the live picture.
      if (probe) await computerSend(code, next.name, makeTake(next.take, next.name, probe as HandoffFile), [next.uri], []);
      await change((all) => all.filter((o) => o !== next));
    }
  } catch {
    // The computer is off or OneClick is closed. It is tried again.
  } finally {
    sending = false;
  }
  if (list?.length) timer = setTimeout(() => void sendOriginals(), AGAIN_MS);
}
