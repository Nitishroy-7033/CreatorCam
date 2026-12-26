import { useEffect, useRef, useState } from 'react';

import { obsPause, obsQuality, obsReport, obsStart, obsState, type ObsState, obsStop, watchObs } from '../../../modules/camera-looks/index';
import { useCameraSettings } from '../settings/CameraSettings';
import { phoneVideo } from '../settings/useMicrophones';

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
  /** The page asks for the state again. */
  hello?: boolean;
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
let settingsPart: Record<string, unknown> = {};
let cameraHandler: ((c: StreamCommand) => void) | null = null;
let sendTimer: ReturnType<typeof setTimeout> | null = null;
let streaming = false;

// Live or paused. Each stream starts paused; the laptop (or the phone's stream screen) turns it live.
let onAir = false;
const onAirWatchers = new Set<(v: boolean) => void>();

export function setOnAir(next: boolean) {
  const v = next && streaming;
  try {
    obsPause(!v);
  } catch {}
  if (v === onAir) return;
  onAir = v;
  onAirWatchers.forEach((w) => w(v));
  settingsPart = { ...settingsPart, onAir: v };
  sendSoon();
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
      obsReport(JSON.stringify({ state: { ...settingsPart, camera } }));
    } catch {}
  }, 120);
}

/** The camera screen's part of the report. */
export function reportCamera(next: CameraReport | null) {
  camera = next;
  sendSoon();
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
    if (!on) setOnAir(false);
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
          if (typeof c.onAir === 'boolean') setOnAir(c.onAir);
          if (c.hello) sendSoon();
          cameraHandler?.(c);
        },
      );
    } catch {
      return;
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Quality and frame rate change at once; sound needs a new connection (the pages reconnect by themselves).
  useEffect(() => {
    if (!on) return;
    const [long, short] = streamSize(s.streamQuality);
    if (long !== obs.width || short !== obs.height || s.streamFps !== obs.fps) obsQuality(long, short, s.streamFps);
  }, [s.streamQuality, s.streamFps]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (on && s.streamSound !== obs.sound) startStream(s);
  }, [s.streamSound]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    settingsPart = {
      quality: s.streamQuality,
      fps: s.streamFps,
      sound: s.streamSound,
      mirror: s.mirrorFront,
      fpsChoices: [30, ...(canSixty() ? [60] : [])],
      onAir,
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
