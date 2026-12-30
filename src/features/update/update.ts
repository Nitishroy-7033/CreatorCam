import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

import {
  appVersion,
  isWorking,
  onUpdate,
  onUpdateInstall,
  updateAllow,
  updateAllowed,
  updateCancel,
  updateClean,
  updateDownload,
  updateInstall,
  updateLater,
  updateQuiet,
} from '../../../modules/camera-looks';
import { showToast } from '../../components/Toast';
import { isDue, readRelease, type Release } from './model/release';

const PAGE = 'https://nitishroy-7033.github.io/CreatorCam/version.json';
const CHECKED_KEY = 'update-checked-v1';
/** The version that is being downloaded or waits to be installed. */
const RELEASE_KEY = 'update-release-v1';

/** `quiet` means that the user did not ask, so no window shows. */
export type UpdateJob =
  | { state: 'idle' }
  | { state: 'checking' }
  /** The installed version is the newest one. */
  | { state: 'newest' }
  | { state: 'found'; release: Release }
  /** The user has to let this app install apps first. */
  | { state: 'allow'; release: Release }
  | { state: 'busy'; release: Release; percent: number; quiet: boolean }
  /** Downloaded. It installs by itself when the app is not in use, or when the user says so. */
  | { state: 'ready'; release: Release; file: string; quiet: boolean }
  | { state: 'installing'; release: Release; file: string }
  | { state: 'failed'; message: string; release?: Release };

// Outside the screens, so a download goes on while the user does something else.
let job: UpdateJob = { state: 'idle' };
const runs = new Set<() => void>();
const set = (next: UpdateJob) => {
  job = next;
  runs.forEach((run) => run());
};
/** The job at this moment; it can change while a function waits. */
const now = () => job;
export const useUpdateJob = () =>
  useSyncExternalStore(
    (run) => {
      runs.add(run);
      return () => runs.delete(run);
    },
    () => job,
  );

/** The version of the installed app, or null in a build from before this existed. */
export function installedVersion() {
  try {
    return appVersion();
  } catch {
    return null;
  }
}

async function newestRelease(): Promise<Release> {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), 15_000);
  let answer: Response;
  let text: string;
  try {
    answer = await fetch(`${PAGE}?t=${Date.now()}`, { signal: stop.signal, cache: 'no-store' });
    text = await answer.text();
  } catch {
    throw new Error('Could not look for updates. Check the internet connection and try again');
  } finally {
    clearTimeout(timer);
  }
  const release = answer.ok ? readRelease(text) : null;
  if (!release) throw new Error('The update information could not be read. Try again later');
  return release;
}

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Looks for a new version because the user asked, and always says what it found. */
export async function checkForUpdate() {
  // It is already on its way without a window: show that.
  if (job.state === 'busy' || job.state === 'ready') return set({ ...job, quiet: false });
  if (job.state !== 'idle') return;
  const installed = installedVersion();
  if (!installed) return set({ state: 'failed', message: 'This app build cannot update itself. Install the newest one from the website' });
  set({ state: 'checking' });
  try {
    const release = await newestRelease();
    void AsyncStorage.setItem(CHECKED_KEY, String(Date.now())).catch(() => {});
    if (now().state === 'checking') set(release.code > installed.code ? { state: 'found', release } : { state: 'newest' });
  } catch (e) {
    if (now().state === 'checking') set({ state: 'failed', message: messageOf(e) });
  }
}

/**
 * Runs once when the app opens. It ends an update that was installed, looks for a new version once a day, and downloads
 * it without a word when the phone can also install it that way. Otherwise the user is asked.
 */
export async function updateOnStart() {
  const installed = installedVersion();
  if (__DEV__ || !installed) return;
  try {
    let release = readRelease((await AsyncStorage.getItem(RELEASE_KEY)) ?? '');
    if (release && release.code <= installed.code) {
      await AsyncStorage.removeItem(RELEASE_KEY);
      await updateClean();
      showToast('success', `Updated to version ${installed.name}`);
      release = null;
    }
    const due = isDue(Number(await AsyncStorage.getItem(CHECKED_KEY)), Date.now());
    if (due) {
      const newest = await newestRelease();
      await AsyncStorage.setItem(CHECKED_KEY, String(Date.now()));
      release = newest.code > installed.code ? newest : null;
    }
    if (!release || now().state !== 'idle') return;
    if (updateQuiet()) await download(release, true);
    else if (due) set({ state: 'found', release });
  } catch {
    // No internet, for example. The next start tries again.
  }
}

/** The user wants the new version. */
export async function startUpdate() {
  const release = 'release' in job ? job.release : undefined;
  if (!release || job.state === 'busy' || job.state === 'installing') return;
  // Asked before the download: some phones close the app when the user allows it.
  if (!updateAllowed()) return set({ state: 'allow', release });
  await download(release, false);
}

async function download(release: Release, quiet: boolean) {
  set({ state: 'busy', release, percent: 0, quiet });
  const progress = onUpdate(({ percent }) => {
    if (job.state === 'busy' && percent !== job.percent) set({ ...job, percent });
  });
  const hidden = () => {
    const j = now();
    return j.state === 'busy' && j.quiet;
  };
  try {
    await AsyncStorage.setItem(RELEASE_KEY, JSON.stringify(release));
    // Without being asked, the app does not use the mobile data of the user.
    const file = await updateDownload(release.url, release.version, release.size, release.sha256, quiet);
    // A phone that has to ask needs a window, also when the user closed the one of the download.
    set({ state: 'ready', release, file, quiet: hidden() && updateQuiet() });
  } catch (e) {
    const message = messageOf(e);
    if (message.includes('Cancelled')) {
      await AsyncStorage.removeItem(RELEASE_KEY).catch(() => {});
      set({ state: 'idle' });
    } else set(hidden() ? { state: 'idle' } : { state: 'failed', message, release });
  } finally {
    progress.remove();
  }
}

/** Installs the downloaded version now. Android closes the app for it. */
export async function installUpdate() {
  if (job.state !== 'ready') return;
  const { release, file } = job;
  set({ state: 'installing', release, file });
  const answer = onUpdateInstall((e) => {
    answer.remove();
    if (now().state === 'installing') set(e.state === 'stopped' ? { state: 'ready', release, file, quiet: false } : { state: 'failed', message: e.message, release });
  });
  try {
    await updateInstall(file);
  } catch (e) {
    answer.remove();
    set({ state: 'failed', message: messageOf(e), release });
  }
}

// When the user leaves the app, a downloaded version may install. Not while something is still being made or picked.
AppState.addEventListener('change', (state) => {
  if (state === 'background' && job.state === 'ready' && !isWorking()) updateLater(job.file);
});

/** Opens the page of the phone where the user allows installs, and goes on when they come back. */
export async function allowUpdates() {
  const back = AppState.addEventListener('change', (state) => {
    if (state !== 'active') return;
    back.remove();
    if (job.state === 'allow' && updateAllowed()) void startUpdate();
  });
  try {
    await updateAllow();
  } catch {
    back.remove();
    set({ state: 'failed', message: 'Open the settings of the phone and allow Creator Camera to install apps', release: 'release' in job ? job.release : undefined });
  }
}

export const stopUpdate = () => updateCancel();
/** Closes the window. A download goes on, and a downloaded version still installs when the app is not in use. */
export const closeUpdate = () => {
  if (job.state === 'busy' || job.state === 'ready') set({ ...job, quiet: true });
  else set({ state: 'idle' });
};
