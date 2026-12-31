import { useEffect, useRef, useState } from 'react';

import { obsComputer, obsPause, obsQuality, obsReport, obsSay, obsStart, obsState, type ObsState, obsStop, watchObs } from '../../../modules/camera-looks/index';
import { useCameraSettings } from '../settings/CameraSettings';
import { phoneVideo } from '../settings/useMicrophones';
import { sendOriginals } from './originals';

/**
 * Stream to Laptop / OBS, the JS side. Laptop pages send commands over the stream's control lane; this file sends them
 * to whoever handles them (settings here, the camera screen for the picture), and sends the phone's state back so the
 * laptop panel always matches the phone.
 */

export const OFF: ObsState = { state: 'off', link: '', code: '', message: '', width: 1280, height: 720, fps: 30, sound: false, viewers: 0 };

export function streamSize(quality: string): [number, number] {
  return quality === '1080p' ? [1920, 1080] : [1280, 720];
}

/** A command from the laptop panel. Every field is optional; one command usually has one. */
export type StreamCommand = {
  filter?: string;
  beauty?: { key: string; value: number };
  beautyReset?: boolean;
  facing?: 'front' | 'back';
  zoom?: number;
  ev?: number;
  wb?: string;
  focusLock?: boolean;
  mirror?: boolean;
  quality?: string;
  fps?: number;
  sound?: boolean;
  /** Live (true) or paused (false). Live locks the phone on the stream screen. */
  onAir?: boolean;
  /** OneClick only shows the picture: it flows, but the phone stays free. */
  preview?: boolean;
  /** The page asks for the state again. */
  hello?: boolean;
  /** OneClick lets this camera go. */
  bye?: boolean;
  /** OneClick starts or ends its recording. This phone records the same in full quality. */
  record?: { on: boolean; take: string; project?: string };
};

/** What the camera screen tells the laptop; null while the camera screen is closed. */
export type CameraReport = {
  filter: string;
  filters: { value: string; label: string }[];
  beauty: Record<string, number>;
  beautyControls: { key: string; name: string }[];
  facing: 'front' | 'back';
  zoom: number;
  maxZoom: number;
  ev: number;
  wb: string;
  wbChoices: string[];
  focusLocked: boolean;
};

let camera: CameraReport | null = null;
let records = false; // whether this phone can record itself while it is live
let settingsPart: Record<string, unknown> = {};
let cameraHandler: ((c: StreamCommand) => void) | null = null;
let sendTimer: ReturnType<typeof setTimeout> | null = null;
let streaming = false;

// Live or paused. Each stream starts paused; the laptop (or the phone's stream screen) turns it live.
let onAir = false;
// OneClick shows the picture before its recording starts. The picture flows, the phone is not locked.
let preview = false;
// Paused on the phone while OneClick wanted it live. Both apps can resume it.
let held = false;
const onAirWatchers = new Set<(v: boolean) => void>();
const heldWatchers = new Set<(v: boolean) => void>();
const previewWatchers = new Set<(v: boolean) => void>();

function applyPause() {
  try {
    obsPause(!(onAir || preview));
  } catch {}
}

function setHeld(v: boolean) {
  if (v === held) return;
  held = v;
  heldWatchers.forEach((w) => w(v));
}

export function setOnAir(next: boolean) {
  const v = next && streaming;
  if (v) setHeld(false);
  applyPause();
  if (v === onAir) return;
  onAir = v;
  applyPause();
  onAirWatchers.forEach((w) => w(v));
  settingsPart = { ...settingsPart, onAir: v, held };
  sendSoon();
}

/** OneClick wants only the picture, without the lock. */
export function setPreview(next: boolean) {
  const changed = next !== preview;
  preview = next;
  applyPause();
  if (changed) previewWatchers.forEach((w) => w(next));
}

/** True while OneClick shows the picture of this phone, from the start of the connection until the stream ends. */
export function usePreview() {
  const [v, setV] = useState(preview);
  useEffect(() => {
    setV(preview);
    previewWatchers.add(setV);
    return () => {
      previewWatchers.delete(setV);
    };
  }, []);
  return v;
}

/** Pause on the phone: it is free again, and OneClick sees that it can resume it. */
export function pauseHere() {
  const wasLive = onAir;
  setOnAir(false);
  if (wasLive) {
    setHeld(true);
    settingsPart = { ...settingsPart, onAir: false, held: true };
    sendSoon();
  }
}

/** Resume on the phone after a pause on the phone. */
export function resumeHere() {
  setOnAir(true);
}

/** True while the phone was paused here and OneClick still records or streams. */
export function useHeld() {
  const [v, setV] = useState(held);
  useEffect(() => {
    setV(held);
    heldWatchers.add(setV);
    return () => {
      heldWatchers.delete(setV);
    };
  }, []);
  return v;
}

/** True while the stream is live: the phone stays on the stream screen. */
export function useOnAir() {
  const [v, setV] = useState(onAir);
  useEffect(() => {
    setV(onAir);
    onAirWatchers.add(setV);
    return () => {
      onAirWatchers.delete(setV);
    };
  }, []);
  return v;
}

function sendSoon() {
  if (!streaming) return;
  if (sendTimer) clearTimeout(sendTimer);
  sendTimer = setTimeout(() => {
    sendTimer = null;
    try {
      obsReport(JSON.stringify({ state: { ...settingsPart, camera, records: records && !!camera } }));
    } catch {}
  }, 120);
}

/** The camera screen's part of the report. */
export function reportCamera(next: CameraReport | null) {
  camera = next;
  sendSoon();
}

/** Tells OneClick whether this phone can keep its own recording. */
export function reportRecords(can: boolean) {
  records = can;
  sendSoon();
}

/** Tells OneClick what the own recording does. `at`: its first picture, by the clock of this phone. `lost`: there is none. */
export function tellRecording(now: { take: string; on: boolean; at?: number; lost?: boolean }) {
  try {
    obsSay(JSON.stringify({ recording: now }), now.on);
  } catch {}
}

/** The camera screen takes the picture commands while it is open. */
export function setCameraHandler(handler: ((c: StreamCommand) => void) | null) {
  cameraHandler = handler;
}

/** The stream's state, kept up to date. */
export function useObs(): ObsState {
  const [state, setState] = useState<ObsState>(OFF);
  useEffect(() => {
    try {
      setState(obsState());
      return watchObs(setState);
    } catch {
      return; // an app built before this existed
    }
  }, []);
  return state;
}

export function startStream(s: { streamQuality: string; streamFps: number; streamSound: boolean }) {
  const [long, short] = streamSize(s.streamQuality);
  obsStart(long, short, s.streamFps, 0, s.streamSound);
}

/** Shows this camera live in OneClick on the connected computer. Always with sound, because it puts several phones in step by it. */
export function startToComputer(s: { streamQuality: string; streamFps: number; microphone: string; streamMicOnly: boolean }, code: string) {
  const [long, short] = streamSize(s.streamQuality);
  obsComputer(long, short, s.streamFps, 0, code, s.microphone, s.streamMicOnly);
}

export { obsStop as stopStream };

/**
 * Always mounted (App): applies the settings commands, follows quality and sound changes while streaming, and reports
 * the settings part of the state.
 */
export function useStreamSync() {
  const s = useCameraSettings();
  const obs = useObs();
  const on = obs.state !== 'off' && obs.state !== 'error';
  streaming = on;
  // A stopped stream is never live; a new one starts paused.
  useEffect(() => {
    if (!on) {
      setOnAir(false);
      setPreview(false);
      setHeld(false);
    }
  }, [on]);

  // Commands from the laptop.
  const latest = useRef(s);
  latest.current = s;
  useEffect(() => {
    try {
      return watchObs(
        () => {},
        (json) => {
          let c: StreamCommand;
          try {
            c = JSON.parse(json);
          } catch {
            return;
          }
          const set = latest.current.set;
          if (c.quality === '720p' || c.quality === '1080p') set('streamQuality', c.quality);
          if (c.fps === 30 || c.fps === 60) set('streamFps', c.fps);
          if (typeof c.sound === 'boolean') set('streamSound', c.sound);
          if (typeof c.mirror === 'boolean') set('mirrorFront', c.mirror);
          if (typeof c.preview === 'boolean') setPreview(c.preview);
          // OneClick ends its recording: nothing is paused any more.
          if (c.onAir === false) setHeld(false);
          if (typeof c.onAir === 'boolean') setOnAir(c.onAir);
          if (c.hello) sendSoon();
          if (c.bye) return obsStop();
          // No camera screen is open, so there is nobody who could record.
          if (c.record?.on && !cameraHandler) tellRecording({ take: c.record.take, on: false, lost: true });
          cameraHandler?.(c);
        },
      );
    } catch {
      return;
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Recordings that OneClick does not have yet go there as soon as it can be reached.
  useEffect(() => {
    void sendOriginals();
  }, [obs.computer, obs.state === 'live']); // eslint-disable-line react-hooks/exhaustive-deps

  // Quality and frame rate change at once; sound needs a new connection (the pages reconnect by themselves).
  useEffect(() => {
    if (!on) return;
    const [long, short] = streamSize(s.streamQuality);
    if (long !== obs.width || short !== obs.height || s.streamFps !== obs.fps) obsQuality(long, short, s.streamFps);
  }, [s.streamQuality, s.streamFps]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (on && !obs.computer && s.streamSound !== obs.sound) startStream(s);
  }, [s.streamSound]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    settingsPart = {
      quality: s.streamQuality,
      fps: s.streamFps,
      sound: s.streamSound,
      mirror: s.mirrorFront,
      fpsChoices: [30, ...(canSixty() ? [60] : [])],
      onAir,
      held,
    };
    sendSoon();
  }, [s.streamQuality, s.streamFps, s.streamSound, s.mirrorFront, on]);
}

function canSixty() {
  try {
    return phoneVideo().fps.includes(60);
  } catch {
    return false;
  }
}

export function StreamSync() {
  useStreamSync();
  return null;
}
