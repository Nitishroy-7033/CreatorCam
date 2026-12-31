import { requireNativeModule, requireNativeView } from 'expo';
import type { ComponentType, Ref } from 'react';
import type { ViewProps } from 'react-native';

/** 20 numbers: rows R, G, B, A of a 4x5 colour matrix. The last column is an offset from 0 to 255. */
export type ColorMatrix = number[];

export type VideoAbilities = {
  /** Pictures per second the back camera can hold, highest first. */
  fps: number[];
  /** The phone can take noise out of the sound. */
  clean: boolean;
  /** The phone has a gyroscope, which stabilization needs. */
  steady: boolean;
  /** Bits per second the phone maker uses, by the short side of the picture ("720", "1080", "1440", "2160"). */
  rates: Record<string, number>;
};

/** A file the video editor can use. A photo has 0 seconds. */
export type EditFile = { uri: string; kind: 'video' | 'photo' | 'audio'; name: string; seconds: number; width: number; height: number };
/** Small pictures of a video, one every `step` seconds. An empty text is a picture that could not be read. */
export type EditFrames = { step: number; pictures: string[] };

/** `short` is the short side in pixels, `fps` the most pictures a second, `small` uses HEVC in place of H.264. */
export type EditOptions = { short: number; fps: number; bitrate: number; small: boolean; soundOnly: boolean; name: string };

type NativeModule = {
  maxZoom(front: boolean): number;
  applyToPhoto(uri: string, matrix: ColorMatrix, quality: number): Promise<string>;
  applyToVideo(uri: string, matrix: ColorMatrix | null, smooth: number, shape: number[] | null, lut: string | null, lutAmount: number, fx: number[] | null): Promise<string>;
  lutPhoto(uri: string, lut: string, amount: number, matrix: ColorMatrix | null, quality: number): Promise<string>;
  importLut(): Promise<{ path: string; name: string } | null>;
  deleteLut(path: string): Promise<void>;
  pickBackdrop(): Promise<string | null>;
  keepClip(uri: string): Promise<{ uri: string; picture: string; seconds: number }>;
  dropClip(uri: string): Promise<void>;
  joinClips(uris: string[]): Promise<string>;
  cancelJoin(): void;
  editPick(kind: 'media' | 'audio'): Promise<{ files: EditFile[]; failed: number }>;
  editProbe(uri: string): Promise<EditFile>;
  editFrames(uri: string): Promise<EditFrames>;
  editCover(uri: string, seconds: number): Promise<string>;
  editWave(uri: string): Promise<number[]>;
  editVoiceStart(): Promise<void>;
  editVoiceStop(use: boolean): Promise<string | null>;
  editVoiceLevel(): number;
  editFonts(): string[];
  editCancel(): void;
  editOpen(id: string, share: boolean): Promise<void>;
  galleryList(): Promise<GalleryItem[]>;
  galleryThumb(uri: string, changed: number): Promise<string>;
  galleryPart(uri: string, part: number[], most: number): Promise<string>;
  gallerySwap(uri: string, old: string, next: string): Promise<boolean>;
  copyPlace(from: string, to: string): Promise<void>;
  improvePhoto(uri: string, quality: number): Promise<string>;
  galleryDelete(uris: string[]): Promise<number>;
  galleryDetails(uri: string): Promise<Record<string, string>>;
  galleryShare(uris: string[], video: boolean): Promise<void>;
  galleryOfPhone(): Promise<boolean>;
  photoPreview(uri: string, recipe: string, side: number): Promise<string>;
  photoSave(uri: string, recipe: string, replace: boolean, quality: number): Promise<string>;
  photoForget(): void;
  editExport(plan: string, options: EditOptions): Promise<string>;
  editSync(a: string, b: string): Promise<{ offset: number; score: number }>;
  editSaveSound(uri: string, name: string): Promise<string>;
  computerCheck(link: string): Promise<string>;
  computerAsk(link: string, what: string): Promise<string>;
  computerSend(link: string, title: string, json: string, files: string[], luts: string[]): Promise<void>;
  computerSave(title: string, json: string, files: string[], luts: string[]): Promise<string>;
  computerLuts(link: string, have: string[]): Promise<{ id: string; name: string; path: string }[]>;
  computerCancel(): void;
  appVersion(): { name: string; code: number };
  updateAllowed(): boolean;
  updateAllow(): Promise<void>;
  updateDownload(url: string, name: string, size: number, sha: string, wifiOnly: boolean): Promise<string>;
  updateQuiet(): boolean;
  updateLater(path: string): void;
  updateClean(): Promise<void>;
  updateInstall(path: string): Promise<void>;
  updateCancel(): void;
  shapePhoto(uri: string, shape: number[], quality: number): Promise<string>;
  makeupPhoto(uri: string, makeup: number[], quality: number): Promise<string>;
  smoothPhoto(uri: string, strength: number, quality: number): Promise<string>;
  fxPhoto(uri: string, fx: number[], quality: number): Promise<string>;
  cropPhoto(uri: string, shape: number, quality: number): Promise<string>;
  photoSizes(front: boolean): string[];
  copyText(text: string): void;
  tick(): void;
  screenLight(level: number): void;
  developPortrait(uri: string, quality: number, blur: number): Promise<Developed>;
  developDocument(uri: string, quality: number): Promise<Developed>;
  slowDown(uri: string, factor: number, matrix: ColorMatrix | null): Promise<string>;
  microphones(): string[];
  catchVolumeKeys(on: boolean): Promise<void>;
  freeSpace(): number;
  micLevel(): number;
  micLevels(): { probe: number; probeKey: string; remote: number };
  muteMic(on: boolean): void;
  probeMic(on: boolean): void;
  micSource(): string;
  remoteMicStart(name: string, stereo: boolean, copy: boolean): void;
  remoteMicStop(): void;
  remoteMicState(): RemoteMicState;
  remoteMicQr(text: string): string;
  obsStart(long: number, short: number, fps: number, held: number, sound: boolean): void;
  obsQuality(long: number, short: number, fps: number): void;
  obsReport(json: string): void;
  obsStop(): void;
  obsState(): ObsState;
  obsTurned(degrees: number): void;
  obsNewCode(): void;
  obsComputer(long: number, short: number, fps: number, held: number, link: string, mic: string, soundOnly: boolean): void;
  obsSay(json: string, keep: boolean): void;
  obsPause(on: boolean): void;
  watchPlace(on: boolean): Promise<void>;
  tagPlace(uri: string, video: boolean): Promise<boolean>;
  stampPhoto(uri: string, text: string, quality: number): Promise<string>;
  stampVideo(uri: string, text: string): Promise<string>;
  canHeic(): boolean;
  toHeic(uri: string, quality: number): Promise<string>;
  addListener(event: 'onVolumeKey', listener: (e: { up: boolean; held: boolean }) => void): { remove(): void };
  addListener(event: 'onTilt', listener: (e: { degrees: number | null }) => void): { remove(): void };
  addListener(event: 'onRemoteMic', listener: (e: RemoteMicState) => void): { remove(): void };
  addListener(event: 'onObs', listener: (e: ObsState | { command: string }) => void): { remove(): void };
  videoAbilities(): VideoAbilities;
  phoneSupport(): Record<string, unknown>;
  addListener(event: 'onMicrophones', listener: (e: { list: string[] }) => void): { remove(): void };
  addListener(event: 'onSlowMotion' | 'onJoin' | 'onEditExport' | 'onHandoff' | 'onUpdate', listener: (e: { percent: number }) => void): { remove(): void };
  addListener(event: 'onUpdateInstall', listener: (e: UpdateInstall) => void): { remove(): void };
};

export type LookViewRef = {
  /** Glides the camera inside to a zoom level (2 for 2x). More seconds is slower and softer. */
  zoomTo(level: number, seconds: number): Promise<void>;
  /**
   * Focuses on a place, given as shares (0 to 1) of the width and height, and sets brightness and white from it.
   * With `lock`, all three stay as they are until the next focusAt.
   */
  focusAt(x: number, y: number, lock: boolean): Promise<void>;
  /** Brighter or darker than automatic, from -1 to 1. */
  setBrightness(amount: number): Promise<void>;
  /** Ends a lock: focus follows the picture again and brightness goes back to automatic. */
  resetFocus(): Promise<void>;
  /** "Auto" or a light such as "5500K". It stays across modes and cameras. */
  setWhite(name: string): Promise<void>;
};

const native = requireNativeModule<NativeModule>('CameraLooks');

let working = 0;
/** The phone still works on something for this app, such as an export, or a page to pick files is open. */
export const isWorking = () => working > 0;

/**
 * A native function of this module. An app built before the function existed would otherwise crash on start,
 * so a missing one turns into a clear error only when it is used.
 */
function bind<K extends keyof NativeModule>(name: K): NativeModule[K] {
  const fn = native[name] as unknown as ((...args: unknown[]) => unknown) | undefined;
  if (typeof fn === 'function') {
    return ((...args: unknown[]) => {
      const answer = fn.apply(native, args);
      if (answer instanceof Promise) {
        working++;
        const end = () => void working--;
        answer.then(end, end);
      }
      return answer;
    }) as unknown as NativeModule[K];
  }
  return (() => {
    throw new Error('This camera feature needs the newest app build. Reinstall the app.');
  }) as unknown as NativeModule[K];
}

/** Shows its children (live camera or images) through a colour matrix. */
export const LookView: ComponentType<ViewProps & {
  matrix?: ColorMatrix | null;
  /** Skin smoothing, 0 (off) to 1. Android 13 and newer. */
  smooth?: number;
  /** An imported colour table (see importLut) used before the matrix, and how much of it, 0 to 1. Android 13 and newer. */
  lut?: string | null;
  lutAmount?: number;
  /** Face shape amounts, each 0 to 1: slim face, V face, chin, eyes, nose. Android 13 and newer. */
  shape?: number[] | null;
  /** Lipstick and blush, see `makeupList`. Android 13 and newer. */
  makeup?: number[] | null;
  /** The 12 amounts of an effect, see fxList in effects.ts. Android 13 and newer. */
  fx?: number[] | null;
  /** Before and after: left of this share of the width (0 to 1) the picture shows with no look. 0 is off. Android 13 and newer. */
  compare?: number;
  ref?: Ref<LookViewRef> }> = requireNativeView('CameraLooks');

/** The strongest zoom the back or front camera has, for example 15 for 15x. */
export const maxZoom = bind('maxZoom');
/** Screen brightness for this app, 0 to 1; -1 gives it back to the phone. */
const rawScreenLight = bind('screenLight');
export function screenLight(level: number) {
  try {
    rawScreenLight(level);
  } catch {
    // an older app build has no brightness control; the ring still shows
  }
}
/** Saves a filtered copy of a photo and returns its address. Quality is 0 to 100. */
export const applyToPhoto = bind('applyToPhoto');
/** Saves a copy of a video with a colour matrix, face shape and skin smoothing (0 to 1). Takes a while for long clips. */
/** Saves a reshaped copy of a photo (see LookView's shape). With no face found, gives back the same address. */
export const shapePhoto = bind('shapePhoto');
/** Saves a copy of a photo with lipstick and blush on (see `makeupList`). With no face found, gives back the same address. */
export const makeupPhoto = bind('makeupPhoto');
/** Saves a copy of a photo with smoothed skin and returns its address. Strength is 0 to 1. */
export const smoothPhoto = bind('smoothPhoto');
/** Saves a copy of a photo with an effect (12 amounts, 0 to 1, in the order of Fx.kt) and returns its address. */
export const fxPhoto = bind('fxPhoto');
/** Saves the centre part of a photo with this shape (width divided by height) and returns its address. */
export const cropPhoto = bind('cropPhoto');
export const applyToVideo = bind('applyToVideo');

export type StudioEvent =
  | { kind: 'ready'; raw: boolean; stockBokeh?: boolean; wide?: number }
  /** A hint stays on the picture until an empty one comes. A notice shows for a moment. */
  | { kind: 'error' | 'hint' | 'notice'; message: string }
  /** 0 to 1, while a night photo collects its frames. */
  | { kind: 'progress'; value: number }
  /** Seconds the finished time lapse will last. */
  | { kind: 'length'; value: number }
  /** The first picture of a clip, in milliseconds of the clock that OneClick compares. */
  | { kind: 'begun'; at: number }
  | { kind: 'code'; text: string }
  /** The camera is ready for the next photo; the last one is still being finished. */
  | { kind: 'free' }
  /** The phone did not give the full photo size it lists, so photoSizes() no longer has it. */
  | { kind: 'sizes' }
  /** 64 counts of how many points have each brightness, dark to bright. Sent while the histogram is on. */
  | { kind: 'histogram'; bins: number[] }
  /** It ended by itself, for example because the panorama is as wide as it can be. Call stop(). */
  | { kind: 'full' };

/** Null means automatic. Shutter is in seconds and ev in stops. */
/** Helpers drawn only on the screen in video modes. `peak` is a colour like "#FF3B30". */
export type ToolValues = { zebra: boolean; peaking: boolean; peak: string; histogram: boolean };

export type ProValues = { iso: number | null; shutter: number | null; ev: number; white: string };

export type StudioRef = {
  /** Takes a photo. Pro with RAW gives two files: the photo and the negative. */
  take(): Promise<string[]>;
  start(): Promise<void>;
  /** Ends what start() began and gives the finished file. */
  stop(): Promise<string>;
  /** Video only: holds the clip, or goes on with it. */
  pause(on: boolean): Promise<void>;
  /** Image Background only: the middle and width of the camera shape, as shares of the whole 16:9 picture. */
  placeBox(x: number, y: number, width: number): Promise<void>;
  /** Dual Video: the box and the area behind it, each [middle x, middle y, width, height, roundness]. `swap` puts the other camera in the box. */
  setDual(box: number[], back: number[], swap: boolean): Promise<void>;
};

/** The modes with `liveLook` only. The colours, smoothing and face shape are recorded straight into the file. */
export type VideoValues = {
  /** The short side of the picture: 720, 1080, 1440 or 2160. */
  size: number;
  /** Bits per second, or 0 to use `quality`. */
  bitrate?: number;
  /** 'Off', 'Standard' or 'Cinematic'. Not for Dual Video. */
  stabilize: string;
  /** Save the front camera the way the screen shows it. */
  mirrorFront: boolean;
  matrix: ColorMatrix | null;
  smooth: number;
  shape: number[] | null;
  /** Lipstick and blush, see `makeupList`. */
  makeup?: number[] | null;
  fx: number[] | null;
  lut: string | null;
  lutAmount: number;
  /** Width divided by height of the saved picture: the middle of the 16:9 picture, cut to this shape. */
  cut: number;
  /** H.265 when true, H.264 when not. */
  hevc: boolean;
  /** 1 is the phone maker's own amount of data per second. */
  quality: number;
  /** Image Background: the shape of the camera and the address of the picture behind it. */
  box: 'circle' | 'box' | 'square' | null;
  back: string | null;
  /** Pictures per second. */
  fps: number;
  /** One of the keys from microphones(), or "auto". */
  mic: string;
  /** 1 leaves the sound as loud as it is. */
  gain: number;
  /** Take noise out of the sound. */
  clean: boolean;
  stereo: boolean;
  /** The clip ends by itself after this many seconds, not counting pauses. 0 means never. */
  limit: number;
  /** Keep the screen on while recording. */
  awake: boolean;
  /** Go on recording when the screen is locked. */
  background: boolean;
};

export type StudioProps = ViewProps & {
  mode: string;
  /** Portrait background blur, 0 to 1. */
  blur?: number;
  front: boolean;
  torch: boolean;
  /** Flash by itself when it is dark. */
  flashAuto: boolean;
  /** Width divided by height of the saved picture. */
  shape: number;
  /** Such as 4080x3060; empty for the largest. */
  photoSize?: string;
  quality: number;
  raw: boolean;
  /** Photo mode: mix three photos of different brightness into one. */
  hdr: boolean;
  pro: ProValues;
  recordSound: boolean;
  clickSound: boolean;
  /** Time lapse: how many times faster than real life. */
  speed: number;
  video?: VideoValues;
  /** The watermark that goes into the video while it is recorded, or null for none. */
  stamp?: string | null;
  tools?: ToolValues;
  /** Before and after in the liveLook modes, as on LookView. Only on the screen, never in the file. */
  compare?: number;
  onStudio: (event: { nativeEvent: StudioEvent }) => void;
  ref?: Ref<StudioRef>;
};

type Developed = { uri: string; found: boolean };

/** The live camera for the modes the normal camera view cannot do. */
export const StudioView: ComponentType<StudioProps> = requireNativeView('CameraLooks', 'Studio');

/** Plays one saved clip, fitted inside the view. */
export const ClipPlayer: ComponentType<ViewProps & { uri: string; playing: boolean; onEnd: (e: { nativeEvent: { failed?: boolean } }) => void }> =
  requireNativeView('CameraLooks', 'ClipPlayer');

/** Saves a copy of a photo with an imported colour table and then a matrix. Amount is 0 to 1, quality 0 to 100. */
export const lutPhoto = bind('lutPhoto');
/** Lets the user pick a .cube file and keeps it in the app. Null when nothing was picked. */
export const importLut = bind('importLut');
export const deleteLut = bind('deleteLut');
/** Lets the user pick a picture and keeps a copy in the app. Null when nothing was picked. */
export const pickBackdrop = bind('pickBackdrop');
/** Moves a new clip to a place that Android never clears, and makes its small picture. */
export const keepClip = bind('keepClip');
export const dropClip = bind('dropClip');
/** Stops a running join. Its promise then fails with "Cancelled" and no file is left. */
export function cancelJoin() {
  native.cancelJoin();
}
/** Joins clips in this order into one new video. */
export async function joinClips(uris: string[], onPercent: (percent: number) => void) {
  const listener = native.addListener('onJoin', (e) => onPercent(e.percent));
  try {
    return await native.joinClips(uris);
  } finally {
    listener.remove();
  }
}

/** The connected microphones as keys: "phone", "wired", "usb:Name", "bluetooth:Name" or "remote" (another phone, while connected). */
export const microphones = bind('microphones');
export const videoAbilities = bind('videoAbilities');
/** What the phone can do, as PhoneSupport.kt says it. Read it through phone() in the settings. */
export const phoneSupport = bind('phoneSupport');
/** Calls `changed` each time a microphone is plugged in or removed. Returns how to stop. */
export function watchMicrophones(changed: (list: string[]) => void) {
  const listener = native.addListener('onMicrophones', (e) => changed(e.list));
  return () => listener.remove();
}

/** While on, the volume buttons call watchVolumeKeys and leave the volume alone. */
export const catchVolumeKeys = bind('catchVolumeKeys');
/** `held` is true for the repeats of a button that is kept down. Returns how to stop. */
export function watchVolumeKeys(pressed: (up: boolean, held: boolean) => void) {
  const listener = native.addListener('onVolumeKey', (e) => pressed(e.up, e.held));
  return () => listener.remove();
}
/** Degrees the phone is turned clockwise from upright, or null while it lies flat. Returns how to stop. */
export function watchTilt(turned: (degrees: number | null) => void) {
  const listener = native.addListener('onTilt', (e) => turned(e.degrees));
  return () => listener.remove();
}
/** Bytes that photos and videos can still use. */
export const freeSpace = bind('freeSpace');
/** How loud the microphone is in the clip being recorded (live-look modes), 0 to 1. */
export const micLevel = bind('micLevel');
/** Silences the sound of the clip being recorded (live-look modes) until called with false. */
export const muteMic = bind('muteMic');
/** Normal video modes: listens to the microphone only to measure it, for the meter. Call with false to stop. */
export const probeMic = bind('probeMic');
/** One level per source, 0 to 1: the meter's microphone (`probeKey` says which) and the other phone. Needs probeMic(true). */
export const micLevels = bind('micLevels');
/** Another phone used as the microphone, through a web page on that phone. */
export type RemoteMicState = {
  /** off, starting, waiting (for the other phone), connected, lost, rejoining (the remembered phone) or error */
  state: 'off' | 'starting' | 'waiting' | 'connected' | 'lost' | 'rejoining' | 'error';
  /** The 6-digit code the other phone types, empty until there is one. */
  code: string;
  /** The page that phone opens; the QR code holds it. */
  link: string;
  /** The other phone's name, such as "iPhone". */
  device: string;
  channels: 'mono' | 'stereo';
  /** Why it stopped, for state error and lost. */
  message: string;
  /** Wi-Fi round trip in ms, 0 while unknown. */
  rtt: number;
  /** The page is in the background, so its microphone may have stopped. */
  hidden: boolean;
  muted: boolean;
  /** How loud it is right now, 0 to 1. */
  level: number;
  /** The other phone also records a full-quality copy that replaces the live sound after each clip. */
  copy: boolean;
  /** The phone this camera remembers and waits for after a drop; empty when none. */
  remembered?: string;
};
/** Makes a code and waits for the other phone. `name` is shown on its page. */
export const remoteMicStart = bind('remoteMicStart');
/** Disconnects the other phone. */
export const remoteMicStop = bind('remoteMicStop');
export const remoteMicState = bind('remoteMicState');
/** A QR code picture (data: URI) for a link. */
export const remoteMicQr = bind('remoteMicQr');
/** Calls `changed` on every change of the other phone's connection. Returns how to stop. */
export function watchRemoteMic(changed: (state: RemoteMicState) => void) {
  const listener = native.addListener('onRemoteMic', changed);
  return () => listener.remove();
}
/** The microphone being recorded with, said for people, such as "Phone mic" or "USB · Rode Wireless GO". */
export const micSource = bind('micSource');
/** Looks where the phone is, for tagPlace. Needs the location permission. */
export const watchPlace = bind('watchPlace');
/** Writes where the phone is into a finished photo or video. False when the phone does not know it yet. */
export const tagPlace = bind('tagPlace');
/** Saves a copy of a photo or video with the watermark text at the bottom left. */
export const stampPhoto = bind('stampPhoto');
export const stampVideo = bind('stampVideo');
export const canHeic = bind('canHeic');
/** Saves a finished JPEG again as HEIC and gives the new file. The JPEG stays. */
export const toHeic = bind('toHeic');

/** Every photo size of the back or front camera, as "4080x3060". */
export const nativePhotoSizes = bind('photoSizes');
export const copyText = bind('copyText');
/** A light buzz and soft click, like a dial notch. */
let buzz = false;
/** Turns the dial-notch buzz on or off for the whole app. Follows the Vibration Feedback setting; off until set. */
export function setVibration(on: boolean) {
  buzz = on;
}
/** A dial notch: a light buzz and a soft click. Does nothing while vibration is off. */
export function tick() {
  if (buzz) native.tick();
}
/** Blurs what is behind a person. `found` is false when there is nobody, and the photo stays as it was. */
export const developPortrait = bind('developPortrait');
/** Cuts out a page, straightens and cleans it. `found` is false when there is no page to see. */
export const developDocument = bind('developDocument');
/** Plays a clip 2, 4 or 8 times slower, drawing the missing pictures in between. */
export async function slowDown(uri: string, factor: number, matrix: ColorMatrix | null, onPercent: (percent: number) => void) {
  const listener = native.addListener('onSlowMotion', (e) => onPercent(e.percent));
  try {
    return await native.slowDown(uri, factor, matrix);
  } finally {
    listener.remove();
  }
}

/** The camera picture sent live to laptops, shown in OBS as a Browser Source. */
export type ObsState = {
  /** off, starting, waiting (for a laptop), live or error */
  state: 'off' | 'starting' | 'waiting' | 'live' | 'error';
  /** The page to add in OBS as a Browser Source. It stays the same between streams. */
  link: string;
  /** The same pairing as a short code to type on the laptop: K7QM-4XPA. */
  code: string;
  message: string;
  width: number;
  height: number;
  fps: number;
  sound: boolean;
  /** Laptop pages watching now. */
  viewers: number;
  /** It goes to OneClick on a computer, not to a page. Missing in an app built before that existed. */
  computer?: boolean;
  /** The name OneClick knows this phone by. It never changes. */
  id?: string;
};
/** Starts the stream. `long` and `short` are the picture size, `held` how the phone is turned (0, 90, 180, 270). */
export const obsStart = bind('obsStart');
/** Starts the stream to OneClick on the computer with this code, with sound. */
export const obsComputer = bind('obsComputer');
/** A message for OneClick about the recording on this phone. `keep`: also for a connection that is made later. */
export const obsSay = bind('obsSay');
export const obsStop = bind('obsStop');
export const obsState = bind('obsState');
/** New size or frame rate, without dropping the laptops. */
export const obsQuality = bind('obsQuality');
/** The camera's state as JSON, for the laptop control panel. */
export const obsReport = bind('obsReport');
/** Tells the stream the phone was turned, so the laptop picture turns with it. */
export const obsTurned = bind('obsTurned');
export const obsNewCode = bind('obsNewCode');
export const obsPause = bind('obsPause');
/** Calls `changed` on every change of the stream, and `command` with each laptop command (JSON). Returns how to stop. */
export function watchObs(changed: (state: ObsState) => void, command?: (json: string) => void) {
  const listener = native.addListener('onObs', (e) => {
    if ('command' in e) command?.(e.command);
    else changed(e);
  });
  return () => listener.remove();
}

export type EditPlayerRef = { seek(seconds: number): Promise<void> };
/** The live preview of a video editor project. `plan` is the text made by toPlan() in the studio. */
export const EditPlayer: ComponentType<ViewProps & {
  plan: string;
  playing: boolean;
  onTick: (e: { nativeEvent: { time: number } }) => void;
  onEnded: () => void;
  onFail: (e: { nativeEvent: { clip: number; sound?: number; layer?: string; message: string } }) => void;
  ref?: Ref<EditPlayerRef>;
}> = requireNativeView('CameraLooks', 'EditPlayer');

/** Lets the user pick videos and photos, or one sound. `failed` counts files that cannot be used. */
export const editPick = bind('editPick');
export const editProbe = bind('editProbe');
export const editFrames = bind('editFrames');
/** The address of one sharp picture of a video. */
export const editCover = bind('editCover');
/** The loudness of a file, 10 values a second, each 0 to 1. */
export const editWave = bind('editWave');
/** Compares the sounds of two files. A moment is `offset` seconds later in b than in a. A `score` under about 7 is no real match. */
export const editSync = bind('editSync');
/** Puts a finished sound file into the phone's Music folder and gives its address. */
export const editSaveSound = bind('editSaveSound');
/** Tries the code of OneClick and gives the name of that computer. */
export const computerCheck = bind('computerCheck');
/** Asks OneClick for something and gives the answer as JSON. */
export const computerAsk = bind('computerAsk');
export const computerSend = bind('computerSend');
/** Writes the package of a project to Download/Creator Camera and gives its address. */
export const computerSave = bind('computerSave');
/** Copies the LUTs of OneClick to the phone, without those in `have`. */
export const computerLuts = bind('computerLuts');
export const computerCancel = bind('computerCancel');
/** How much of a project has gone to the computer, in percent. */
export const onHandoff = (listener: (e: { percent: number }) => void) => native.addListener('onHandoff', listener);

/** The user closed the install screen of Android, or Android said no. After a success the app restarts, so that is never told. */
export type UpdateInstall = { state: 'stopped' | 'failed'; message: string };
/** The version of the installed app. `code` goes up with every release. */
export const appVersion = bind('appVersion');
/** The user lets this app install apps. Android asks for this once. */
export const updateAllowed = bind('updateAllowed');
/** Opens the page of the phone where the user can allow it. */
export const updateAllow = bind('updateAllow');
/** Downloads and checks a new version, and gives its file. It goes on when the app is closed; ask again to join it. Fails with "Cancelled" after updateCancel(). */
export const updateDownload = bind('updateDownload');
/** Hands a downloaded version to Android, which asks the user to confirm. */
export const updateInstall = bind('updateInstall');
/** The phone can install an update without asking. */
export const updateQuiet = bind('updateQuiet');
/** Call it when the app leaves the screen: installs a downloaded version after some minutes, unless the user comes back. */
export const updateLater = bind('updateLater');
/** Removes the files of an update that is over. */
export const updateClean = bind('updateClean');
export const updateCancel = bind('updateCancel');
export const onUpdate = (listener: (e: { percent: number }) => void) => native.addListener('onUpdate', listener);
export const onUpdateInstall = (listener: (e: UpdateInstall) => void) => native.addListener('onUpdateInstall', listener);
export const editVoiceStart = bind('editVoiceStart');
/** Ends the voice recording and gives its file, or null when it was too short or is not wanted. */
export const editVoiceStop = bind('editVoiceStop');
export const editVoiceLevel = bind('editVoiceLevel');
/** Makes the editor's fonts known as "studio-<family>" and gives the families that this phone has. */
export const editFonts = bind('editFonts');
/** Stops a running export. Its promise then fails with "Cancelled" and no file is left. */
export const editCancel = bind('editCancel');
/** Opens or shares a video of the gallery, or any file by its content address. */
export const editOpen = bind('editOpen');

/** A photo or video this app put in the phone's gallery. `changed` is in seconds; `takenAt` in milliseconds. */
export type GalleryItem = {
  id: string; uri: string; type: 'photo' | 'video'; name: string; takenAt: number; changed: number;
  width: number; height: number; bytes: number; mime: string; folder: string | null; seconds: number;
};
export const galleryList = bind('galleryList');
/** A small picture of an item, as a file address. */
export const galleryThumb: (uri: string, changed: number) => Promise<string> = bind('galleryThumb');
/** Deletes for good; gives how many could not be deleted. */
/** One part of a photo in full detail, as a file of its own. `part` is left, top, width and height as shares of the upright photo. */
/** Saves a copy of a photo with less grain and clearer detail, in the same colours, and returns its address. */
export const improvePhoto: (uri: string, quality: number) => Promise<string> = bind('improvePhoto');
/** Gives the photo file `to` the place that the photo file `from` has, if any. */
export const copyPlace: (from: string, to: string) => Promise<void> = bind('copyPlace');
/** Puts the file `next` in the place of a gallery photo that was saved from the file `old`. False when it was edited or deleted since. */
export const gallerySwap: (uri: string, old: string, next: string) => Promise<boolean> = bind('gallerySwap');
export const galleryPart: (uri: string, part: number[], most: number) => Promise<string> = bind('galleryPart');
export const galleryDelete: (uris: string[]) => Promise<number> = bind('galleryDelete');
export const galleryDetails: (uri: string) => Promise<Record<string, string>> = bind('galleryDetails');
export const galleryShare: (uris: string[], video: boolean) => Promise<void> = bind('galleryShare');
/** Opens the gallery app of the phone. For Android 9 and older, where the gallery of this app cannot run. False when no app opened. */
export const galleryOfPhone: () => Promise<boolean> = bind('galleryOfPhone');
/** The edited photo, small, as a file address. `recipe` is the JSON of PhotoRecipe (photoRecipe.ts). */
export const photoPreview: (uri: string, recipe: string, side: number) => Promise<string> = bind('photoPreview');
/** Saves the edited photo as a copy, or over the old one, and gives its address. */
export const photoSave: (uri: string, recipe: string, replace: boolean, quality: number) => Promise<string> = bind('photoSave');
export const photoForget: () => void = bind('photoForget');
/** Makes the video, or only its sound, and gives the file. */
export async function editExport(plan: string, options: EditOptions, onPercent: (percent: number) => void) {
  const listener = native.addListener('onEditExport', (e) => onPercent(e.percent));
  try {
    return await bind('editExport')(plan, options);
  } finally {
    listener.remove();
  }
}
