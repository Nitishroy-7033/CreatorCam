import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';

import { DEFAULT_MODES, type ModeLayout } from '../camera/data/modes';
import { phone } from './phone';
import { fitSettings, videoRates, videoSizes } from './phoneFit';
import { phoneVideo } from './useMicrophones';

export type Shot = { uri: string; type: 'photo' | 'video'; takenAt: number };

export const PHOTO_QUALITIES = ['High', 'Standard', 'Low'];
/** JPEG opens everywhere; HEIC files are smaller. */
export const PHOTO_FORMATS = ['JPEG', 'HEIC'];
/** What the volume buttons do on the camera screen. */
export const VOLUME_ACTIONS = ['Shutter', 'Zoom', 'Normal Volume'];
export const VIDEO_RESOLUTIONS = ['4K', '1440p', '1080p', '720p'];
/** How videos are packed. H.265 looks better at the same size; H.264 opens on every old computer. */
export const VIDEO_FORMATS = ['H.265', 'H.264'];
/** How much data a second of video gets, next to what the phone maker uses. */
export const VIDEO_QUALITY: Record<string, number> = { High: 1.3, Standard: 1, 'Space Saver': 0.55 };
/** How much louder or softer than the microphone gives it. */
export const MIC_VOLUME: Record<string, number> = { Low: 0.5, Normal: 1, High: 2 };
/** A video ends by itself after this many seconds. 0 means never. */
export const STOP_AFTER: Record<string, number> = { Off: 0, '15s': 15, '30s': 30, '60s': 60, '3 min': 180, '10 min': 600 };
/** Teleprompter text sizes, in points. */
export const PROMPTER_SIZES: Record<string, number> = { Small: 22, Medium: 30, Large: 40 };
/** Colours focus peaking can paint sharp edges in. */
export const PEAK_COLORS = [
  { name: 'Red', hex: '#FF3B30' },
  { name: 'Green', hex: '#4CD964' },
  { name: 'White', hex: '#FFFFFF' },
];
export const peakHex = (name: string) => PEAK_COLORS.find((c) => c.name === name)?.hex ?? PEAK_COLORS[0].hex;
/** A fixed video bitrate in Mbps, or Auto to use Video Quality. */
export const VIDEO_BITRATES = ['Auto', '10', '20', '35', '50', '80', '100'];
export const STABILIZATION = ['Standard', 'Cinematic', 'Off'];
export const GRID_STYLES = ['Off', '3x3', '4x4', 'Golden'];
/** How every value slider looks: a dial ruler bent into an arc, or a straight ruler. */
export const SLIDER_STYLES = ['Curve', 'Flat'];
export const TIMER_OPTIONS = ['Off', '3s', '5s', '10s'];
export const START_MODES = ['Photo', 'Video', 'Portrait', 'Night', 'Pro'];
export const RATIO_NAMES = ['4:3', '16:9', '1:1', 'Full'];
/**
 * How the camera screen is laid out. Classic: the picture in its exact shape, centred between the top row and the
 * controls. Full View: the picture fills everything from the top of the screen down to the controls, zoomed in to fit,
 * with the top row floating on it. The saved photo is the same in both.
 */
export const CAMERA_LAYOUTS = ['Classic', 'Full View'];
/** How the focus mark looks where the screen is tapped. */
export const FOCUS_SHAPES = ['Circle', 'Square', 'Corners', 'Dot'];
export const FOCUS_COLORS = [
  { name: 'Yellow', hex: '#FFD60A' },
  { name: 'White', hex: '#FFFFFF' },
  { name: 'Green', hex: '#4CD964' },
  { name: 'Blue', hex: '#64B5FF' },
  { name: 'Orange', hex: '#FF9F0A' },
  { name: 'Pink', hex: '#FF7AB6' },
];
export const FOCUS_COLOR_NAMES = FOCUS_COLORS.map((c) => c.name);
export const focusHex = (name: string) => FOCUS_COLORS.find((c) => c.name === name)?.hex ?? FOCUS_COLORS[0].hex;

/** What each of the four top-row buttons can be. The arrow between them (quick settings) is fixed. */
export const TOP_BUTTONS = ['Flash', 'HDR', 'Resolution', 'Ratio', 'Timer', 'Filters', 'Beauty', 'Grid', 'Settings'];
/** The four places in the top row, in the order they are stored in `topButtons`. */
export const TOP_SLOTS = ['Left 1', 'Left 2', 'Right 1', 'Right 2'];

/** Puts `name` in a place. If another place already has it, the two swap, so no button shows twice. */
export function placeTopButton(buttons: string[], slot: number, name: string): string[] {
  return buttons.map((b, i) => (i === slot ? name : b === name ? buttons[slot] : b));
}

export type Settings = {
  /** The four top-row buttons: two on the left, then two on the right. */
  topButtons: string[];
  /** Which modes are on the camera and which are in More. Read it through cleanModes. */
  modes: ModeLayout;
  /** One of CAMERA_LAYOUTS. */
  cameraLayout: string;
  // Photo
  /** Wanted size, e.g. '12MP'. The camera uses the closest size it supports; see matchPhotoSize. */
  photoResolution: string;
  photoQuality: string;
  /** One of PHOTO_FORMATS. */
  photoFormat: string;
  /** The ratio photo modes start with, one of RATIO_NAMES. */
  photoRatio: string;
  /** Off until the user turns it on: it makes a photo take longer. An older setting that did nothing had another name. */
  mergeHdr: boolean;
  /** Each photo is made better in the background, after it was saved. */
  improvePhotos: boolean;
  shutterSound: boolean;
  shutterFlash: boolean;
  // Video
  /** One of VIDEO_RESOLUTIONS. */
  videoResolution: string;
  /** Pictures per second. */
  videoFps: number;
  /** One of VIDEO_FORMATS. */
  videoFormat: string;
  /** One of the keys of VIDEO_QUALITY. */
  videoQuality: string;
  /** The ratio video modes start with, one of RATIO_NAMES. */
  videoRatio: string;
  stabilization: string;
  recordAudio: boolean;
  /** A key as useMicrophones gives them, or AUTO_MIC. */
  microphone: string;
  /** One of the keys of MIC_VOLUME. */
  micVolume: string;
  noiseReduction: boolean;
  stereoSound: boolean;
  /** One of the keys of STOP_AFTER. */
  stopAfter: string;
  keepAwake: boolean;
  /** Videos go on when the screen is locked. */
  backgroundRecording: boolean;
  /** One of VIDEO_BITRATES. Not Auto: this many Mbps, and Video Quality is not used. */
  videoBitrate: string;
  // Teleprompter
  /** Shows the script over the camera in video modes. */
  prompterOn: boolean;
  prompterScript: string;
  /** 1 (slow) to 10 (fast). */
  prompterSpeed: number;
  /** One of the keys of PROMPTER_SIZES. */
  prompterSize: string;
  /** Flips the text, for a mirror (beam splitter) rig. */
  prompterMirror: boolean;
  /** Off: scrolls by itself while recording. On: only moves when you drag it. */
  prompterManual: boolean;
  // Pro video tools: shown on the screen only, never saved into the file
  zebra: boolean;
  peaking: boolean;
  /** One of the names in PEAK_COLORS. */
  peakColor: string;
  histogram: boolean;
  mirrorFront: boolean;
  /** Stream to Laptop / OBS: picture height, frames a second, and whether the phone mic is sent too. */
  streamQuality: string;
  streamFps: number;
  streamSound: boolean;
  /** In OneClick this phone is only a microphone. */
  streamMicOnly: boolean;
  // Capture helpers
  gridStyle: string;
  levelLine: boolean;
  /** One of SLIDER_STYLES. */
  sliderStyle: string;
  /** One of VOLUME_ACTIONS. */
  volumeButtons: string;
  /** Curve of each preview corner, 0 (square) to 100 (40 pt): top left, top right, bottom left, bottom right. */
  previewCorners: [number, number, number, number];
  tapToShoot: boolean;
  defaultTimer: string;
  autofocus: boolean;
  focusShape: string;
  focusColor: string;
  // Dual Video
  /** One of DUAL_LAYOUTS. */
  dualLayout: string;
  dualSwap: boolean;
  /** One of DUAL_SHAPES, for each camera. */
  dualFrontShape: string;
  dualBackShape: string;
  /** How round the rounded shape is, 0 to 100. */
  dualCorners: number;
  /** Which Dual Video buttons show on the camera screen. */
  dualShowLayouts: boolean;
  dualShowShape: boolean;
  // Creator tools
  watermark: boolean;
  watermarkText: string;
  /** How the watermark looks: Mark (logo only), Mark + Text, Text, Signature. */
  watermarkStyle: string;
  startMode: string;
  defaultFilter: string;
  // Storage + app
  saveToGallery: boolean;
  /** Off until the user turns it on: everyone who gets the file can see the place. An older setting that did nothing had another name. */
  saveLocation: boolean;
  rememberLastMode: boolean;
  haptics: boolean;
  /** Last mode used; only read when rememberLastMode is on. */
  lastMode: string;
};

export const DEFAULTS: Settings = {
  topButtons: ['Flash', 'Resolution', 'Ratio', 'Settings'],
  modes: DEFAULT_MODES,
  cameraLayout: 'Classic',
  photoResolution: 'Max',
  photoQuality: 'High',
  photoFormat: 'JPEG',
  photoRatio: '4:3',
  mergeHdr: false,
  improvePhotos: true,
  shutterSound: true,
  shutterFlash: true,
  videoResolution: '4K',
  videoFps: 30,
  videoFormat: 'H.265',
  videoQuality: 'High',
  videoRatio: '16:9',
  stabilization: 'Standard',
  recordAudio: true,
  microphone: 'auto',
  micVolume: 'Normal',
  noiseReduction: false,
  stereoSound: true,
  stopAfter: 'Off',
  keepAwake: true,
  backgroundRecording: false,
  videoBitrate: 'Auto',
  prompterOn: false,
  prompterScript: '',
  prompterSpeed: 4,
  prompterSize: 'Medium',
  prompterMirror: false,
  prompterManual: false,
  zebra: false,
  peaking: false,
  peakColor: 'Red',
  histogram: false,
  mirrorFront: true,
  streamQuality: '720p',
  streamFps: 30,
  streamSound: false,
  streamMicOnly: false,
  gridStyle: '3x3',
  levelLine: false,
  sliderStyle: 'Curve',
  volumeButtons: 'Shutter',
  previewCorners: [0, 0, 0, 0],
  tapToShoot: false,
  defaultTimer: 'Off',
  autofocus: true,
  focusShape: 'Circle',
  focusColor: 'Yellow',
  dualLayout: 'Front Small',
  dualSwap: false,
  dualFrontShape: 'Rounded',
  dualBackShape: 'Rounded',
  dualCorners: 40,
  dualShowLayouts: true,
  dualShowShape: true,
  watermark: false,
  watermarkText: 'Shot on Creator Camera',
  watermarkStyle: 'Mark + Text',
  startMode: 'Photo',
  defaultFilter: 'Original',
  saveToGallery: true,
  saveLocation: false,
  rememberLastMode: true,
  haptics: false,
  lastMode: 'Photo',
};

const STORAGE_KEY = 'camera-settings-v1';

/** The text of the teleprompter, for code outside of a screen. */
export async function readScript(): Promise<string> {
  try {
    const { prompterScript } = JSON.parse((await AsyncStorage.getItem(STORAGE_KEY)) ?? '{}') as { prompterScript?: string };
    return prompterScript ?? '';
  } catch {
    return '';
  }
}

/** The video sizes this phone can record, largest first. With `front` given: for that camera only. */
export const phoneVideoSizes = (front?: boolean) => videoSizes(VIDEO_RESOLUTIONS, phone(), front);
/** The bitrates this phone can record. Auto is always one of them. */
export const phoneVideoRates = () => videoRates(VIDEO_BITRATES, phone());
/** Every choice this phone cannot do becomes the best one it can. */
const fit = (s: Settings) => fitSettings(s, phone(), VIDEO_RESOLUTIONS, phoneVideo().fps, VIDEO_BITRATES);

/**
 * Saved settings on top of the defaults, so settings added in later versions get a value. Then fitted to the phone:
 * the settings may come from a backup of a phone that can do more.
 */
function readSaved(raw: string): Settings {
  // Photos and videos once shared one ratio, called defaultRatio. Both start from that choice.
  const { defaultRatio, ...saved } = JSON.parse(raw) as Partial<Settings> & { defaultRatio?: string };
  const old = defaultRatio ? { photoRatio: defaultRatio, videoRatio: defaultRatio } : {};
  const all = { ...DEFAULTS, ...old, ...saved };
  // The size once carried the speed with it, as in "4K 30fps".
  // Stabilization once had an "Auto" that did the same as Standard.
  const stabilization = STABILIZATION.includes(all.stabilization) ? all.stabilization : DEFAULTS.stabilization;
  return fit({ ...all, stabilization, videoResolution: all.videoResolution.split(' ')[0] });
}

type Value = Settings & {
  /** False until saved settings are read, so the camera does not start with the wrong defaults. */
  loaded: boolean;
  set: <K extends keyof Settings>(key: K, value: Settings[K]) => void;
  reset: () => void;
};

const Ctx = createContext<Value | null>(null);

/** Saved camera settings shared by the camera and the Settings page. Session data is in CameraSession. */
export function CameraSettingsProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState(() => fit(DEFAULTS));
  const [loaded, setLoaded] = useState(false);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    AsyncStorage.getItem(STORAGE_KEY)
      .then((raw) => {
        if (raw) setSettings(readSaved(raw));
      })
      .catch(() => {}) // unreadable storage: keep defaults
      .finally(() => setLoaded(true));
  }, []);

  useEffect(() => {
    if (!loaded) return;
    // Short delay so typing the watermark text does not write on every key press.
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(settings)).catch(() => {});
    }, 300);
  }, [settings, loaded]);

  // Stable across renders, and a no-op when the value is unchanged. Without this, an effect that calls
  // `set` re-renders forever and no other screen can open.
  const set = useCallback(<K extends keyof Settings>(key: K, v: Settings[K]) => {
    setSettings((s) => (s[key] === v ? s : { ...s, [key]: v }));
  }, []);

  const value = useMemo<Value>(
    () => ({
      ...settings,
      loaded,
      set,
      reset: () => setSettings(fit(DEFAULTS)),
    }),
    [settings, loaded, set],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useCameraSettings() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useCameraSettings must be used inside CameraSettingsProvider');
  return v;
}
