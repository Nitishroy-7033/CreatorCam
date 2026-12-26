import { useEffect, useState } from 'react';

import { microphones, videoAbilities, type VideoAbilities, watchMicrophones } from '../../../modules/camera-looks/index';

/** Lets the phone decide. */
export const AUTO_MIC = 'auto';

/** "usb:Rode Wireless GO" becomes a name and what kind it is. */
export function micInfo(key: string): { kind: string; label: string; hint: string } {
  const at = key.indexOf(':');
  const kind = at < 0 ? key : key.slice(0, at);
  const name = at < 0 ? '' : key.slice(at + 1).trim();
  if (kind === AUTO_MIC) return { kind, label: 'Automatic', hint: 'The phone decides' };
  if (kind === 'phone') return { kind, label: 'Phone', hint: 'Built in' };
  if (kind === 'wired') return { kind, label: 'Wired headset', hint: 'Plugged in' };
  if (kind === 'usb') return { kind, label: name || 'USB microphone', hint: 'USB' };
  if (kind === 'remote') return { kind, label: name || 'Other phone', hint: 'Wireless · Wi‑Fi' };
  return { kind, label: name || 'Bluetooth headset', hint: 'Bluetooth: call quality, less clear' };
}

/** The microphones connected right now. Changes when one is plugged in or removed. */
export function useMicrophones() {
  const [list, setList] = useState<string[]>([]);
  useEffect(() => {
    try {
      setList(microphones());
      return watchMicrophones(setList);
    } catch {
      return; // an app built before this existed
    }
  }, []);
  return list;
}

let abilities: VideoAbilities | null = null;

/** What the video settings can offer on this phone. It never changes, so it is asked for once. */
export function phoneVideo(): VideoAbilities {
  try {
    abilities ??= videoAbilities();
    return abilities;
  } catch {
    return { fps: [30], clean: false, steady: false, rates: {} }; // an app built before this existed
  }
}
