// Gives this build its version. .github/workflows/release.yml runs it before every release: node scripts/next-version.mjs
// The version is one patch above the newest version tag. A higher version in app.json wins, so a larger step is set there by hand.
// It writes app.json and release-notes.md for this build only. Nothing is committed. It prints VERSION and CODE.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { notesOf } from '../website/tools/notes.mjs';

const parts = (v) => /^v?(\d+)\.(\d+)\.(\d+)$/.exec(v)?.slice(1).map(Number);
const compare = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
const newest = (tags) => tags.map((t) => parts(t.trim())).filter(Boolean).sort(compare).at(-1);

/** `own`: the version in app.json. `here`: the tags of this commit. `all`: every tag. */
export function nextVersion({ own, here = [], all = [] }) {
  // This commit has a version already, for example when a run is started again.
  const mine = newest(here);
  if (mine) return mine.join('.');
  const now = parts(own);
  if (!now) throw new Error(`${own} in app.json is not a version, as 1.2.3`);
  const last = newest(all);
  if (!last || compare(now, last) > 0) return now.join('.');
  return `${last[0]}.${last[1]}.${last[2] + 1}`;
}

/** Android installs an update only when this number is higher. 1.1.5 gives 1001005, and the versions by hand ended at 6. */
export function codeOf(version) {
  const [major, minor, patch] = parts(version);
  if (minor > 999 || patch > 999) throw new Error(`${version} is too high for the version code. Raise the number before it in app.json.`);
  return major * 1_000_000 + minor * 1000 + patch;
}

/** What users read about this version: the new features and fixes among the commits, newest first. */
export function notesFrom(subjects) {
  const lines = subjects.map((s) => /^(?:feat|fix|perf)(?:\((?!website)[^)]*\))?!?: *(.+)$/.exec(s.trim())?.[1]).filter(Boolean);
  const notes = [...new Set(lines)].slice(0, 8).map((l) => l[0].toUpperCase() + l.slice(1));
  return notes.length ? notes : ['Small improvements'];
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).split('\n').filter(Boolean);
  const file = (name) => new URL(`../${name}`, import.meta.url);
  const app = JSON.parse(readFileSync(file('app.json'), 'utf8'));
  const here = git('tag', '--points-at', 'HEAD');
  const version = nextVersion({ own: app.expo.version, here, all: git('tag') });
  app.expo.version = version;
  app.expo.android.versionCode = codeOf(version);
  writeFileSync(file('app.json'), `${JSON.stringify(app, null, 2)}\n`);

  // Lines that were written by hand under "## <version>" stay as they are.
  const text = readFileSync(file('release-notes.md'), 'utf8');
  if (!notesOf(text, version).length) {
    const before = newest(git('tag', '--merged', 'HEAD').filter((t) => !here.includes(t)));
    const subjects = git('log', '--no-merges', '--format=%s', before ? `v${before.join('.')}..HEAD` : 'HEAD');
    writeFileSync(file('release-notes.md'), `${text.trimEnd()}\n\n## ${version}\n${notesFrom(subjects).map((l) => `- ${l}\n`).join('')}`);
  }
  console.log(`VERSION=${version}\nCODE=${codeOf(version)}`);
}
