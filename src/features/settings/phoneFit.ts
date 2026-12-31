/** What the phone can do, from PhoneSupport.kt. The app shows nothing else. */
export type Phone = {
  /** A tablet can have only one of the two cameras. */
  back: boolean;
  front: boolean;
  /** Short sides of the videos each camera gives and the phone can pack into a file, largest first: 2160, 1440, 1080, 720. */
  videoBack: number[];
  videoFront: number[];
  /** Short sides of the videos the phone can pack into a file, whatever the camera. For the editor. */
  encode: number[];
  /** The highest bitrate that an encoder of the phone takes, in Mbit/s. */
  maxRate: number;
  /** It can make H.265 videos. */
  hevc: boolean;
  /** It can make HEIC photos. */
  heic: boolean;
  /** The back and the front camera can run at the same time. */
  dual: boolean;
  /** Shutter speed and ISO of the camera can be set by hand. */
  manualBack: boolean;
  manualFront: boolean;
  /** The back camera can focus up close. */
  macro: boolean;
  /** The camera has a light. */
  flashBack: boolean;
  flashFront: boolean;
  /** Skin smoothing, face shape, makeup, effects and .cube looks can be seen live on photos. Android 13 and newer. */
  liveLooks: boolean;
  /** The gallery of the app can list its photos and videos. Android 10 and newer. */
  gallery: boolean;
  /** Sound and project files can be saved outside of the app. Android 10 and newer. */
  saveFiles: boolean;
};

const ALL_SIZES = [2160, 1440, 1080, 720];

/** When the phone cannot be asked, everything shows: a choice that fails is better than one that is gone by mistake. */
export const FULL_PHONE: Phone = {
  back: true,
  front: true,
  videoBack: ALL_SIZES,
  videoFront: ALL_SIZES,
  encode: ALL_SIZES,
  maxRate: 1000,
  hevc: true,
  heic: true,
  dual: true,
  manualBack: true,
  manualFront: true,
  macro: true,
  flashBack: true,
  flashFront: true,
  liveLooks: true,
  gallery: true,
  saveFiles: true,
};

/** True when `value` is an answer of the same kind as `full`: yes or no, a number above 0, or a list of numbers that is not empty. */
function fits(full: unknown, value: unknown) {
  if (Array.isArray(full)) return Array.isArray(value) && value.length > 0 && value.every((v) => typeof v === 'number');
  if (typeof full === 'number') return typeof value === 'number' && Number.isFinite(value) && value > 0;
  return typeof value === 'boolean';
}

/** The answer of the phone, with FULL_PHONE for everything it did not say or said in the wrong form. */
export function readPhone(said: unknown): Phone {
  const answer = (said && typeof said === 'object' ? said : {}) as Record<string, unknown>;
  const phone: Record<string, unknown> = { ...FULL_PHONE };
  for (const [key, full] of Object.entries(FULL_PHONE)) if (fits(full, answer[key])) phone[key] = answer[key];
  return phone as Phone;
}

/** Modes that not every phone can run, and what each one needs. The others work everywhere. */
const NEEDS: Record<string, (phone: Phone) => boolean> = {
  'Dual Video': (p) => p.dual && p.back && p.front,
  'Light Trails': (p) => p.manualBack,
  Macro: (p) => p.macro,
};
export const modeWorks = (name: string, phone: Phone) => NEEDS[name]?.(phone) ?? true;

/** Pro without ISO and shutter speed on a camera that cannot set them. Brightness and white work everywhere. */
export const proKeys = (keys: readonly string[], manual: boolean) => keys.filter((k) => manual || (k !== 'ISO' && k !== 'S'));

/** The short side of a video size: 2160 for '4K', 1440 for '1440p'. */
export const sideOf = (resolution: string) => (resolution === '4K' ? 2160 : parseInt(resolution, 10));

/**
 * The sizes of `all` that the phone can record, in the order of `all`. With `front` given: for that camera.
 * Without it: for the camera that can do more. Never empty.
 */
export function videoSizes(all: readonly string[], phone: Phone, front?: boolean): string[] {
  const can = front === undefined ? [...phone.videoBack, ...phone.videoFront] : front ? phone.videoFront : phone.videoBack;
  const kept = all.filter((r) => can.includes(sideOf(r)));
  return kept.length ? kept : all.slice(-1);
}

/** The bitrates of `all` that the phone can record. `all` holds 'Auto' and numbers in Mbit/s. */
export const videoRates = (all: readonly string[], phone: Phone) => all.filter((r) => r === 'Auto' || Number(r) <= phone.maxRate);

/**
 * The size the editor uses for a ready-made choice that asks for `wanted`: the largest size the phone can pack into
 * a file that is not above it. So "Best quality" is 1440p on a phone that stops there, and it never goes away.
 */
export const exportSize = (wanted: number, phone: Phone) => Math.max(...phone.encode.filter((s) => s <= wanted), Math.min(...phone.encode));

type Fitted = {
  videoResolution: string;
  videoFps: number;
  streamFps: number;
  videoBitrate: string;
  videoFormat: string;
  photoFormat: string;
  startMode: string;
  lastMode: string;
};

/**
 * Swaps every choice the phone cannot do for the best one it can.
 * `sizes`: every video size, largest first. `fps`: the speeds the phone has. `rates`: every bitrate, smallest first.
 */
export function fitSettings<T extends Fitted>(s: T, phone: Phone, sizes: readonly string[], fps: readonly number[], rates: readonly string[]): T {
  const can = videoSizes(sizes, phone);
  const mode = (name: string) => (modeWorks(name, phone) ? name : 'Photo');
  const speed = (wanted: number) => (fps.includes(wanted) ? wanted : 30);
  const tooMuch = s.videoBitrate !== 'Auto' && Number(s.videoBitrate) > phone.maxRate;
  return {
    ...s,
    // The largest size that is not above the choice, so somebody who saves space keeps small files.
    videoResolution: can.find((r) => sideOf(r) <= sideOf(s.videoResolution)) ?? can[can.length - 1],
    videoFps: speed(s.videoFps),
    streamFps: speed(s.streamFps),
    // The highest one the phone has. With none, the phone works it out from Video Quality.
    videoBitrate: tooMuch ? (videoRates(rates, phone).filter((r) => r !== 'Auto').pop() ?? 'Auto') : s.videoBitrate,
    videoFormat: s.videoFormat === 'H.265' && !phone.hevc ? 'H.264' : s.videoFormat,
    photoFormat: s.photoFormat === 'HEIC' && !phone.heic ? 'JPEG' : s.photoFormat,
    startMode: mode(s.startMode),
    lastMode: mode(s.lastMode),
  };
}

/** The widest zoom the camera says it has: 1, or less with an ultra-wide lens. An answer that makes no sense counts as 1. */
export function wideOf(said: unknown): number {
  if (typeof said !== 'number' || !Number.isFinite(said) || said < 0.3 || said >= 0.95) return 1;
  return Math.round(said * 100) / 100;
}
