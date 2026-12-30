/**
 * Puts the app on the Releases page of GitHub, then builds the website and pushes it to the gh-pages branch, which
 * GitHub Pages shows. It needs the GitHub command-line tool, signed in once with `gh auth login`.
 *   npm run publish:github -- path/to/app.apk          build and push
 *   npm run publish:github -- path/to/app.apk --dry    build only, into dist
 * Next to the page goes version.json, which the app reads to find its updates.
 * The app file is never kept in the source branches.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, cpSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';

import { notesOf } from './notes.mjs';

const REPO = 'Nitishroy-7033/CreatorCam';
const SITE = 'https://nitishroy-7033.github.io/CreatorCam/';
/** Our release key. Phones refuse an update with any other key, so nothing else may be published. This number is not a secret. */
const OUR_KEY = 'c4114c0cbf783d628480f40ff389c9f07d6f383092c50255009cb03637da40e2';

const [apk, dry] = process.argv.slice(2);
if (!apk) throw new Error('Name the APK file to publish.');
const bytes = statSync(apk).size;

// What is in the file counts, not what app.json says.
const sdk = process.env.ANDROID_HOME ?? 'E:/dev/android-sdk';
const java = join(process.env.JAVA_HOME ?? 'E:/dev/jdk-17', 'bin', 'java');
const tools = join(sdk, 'build-tools', readdirSync(join(sdk, 'build-tools')).sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).at(-1));
const [, id, code, version] = execFileSync(join(tools, 'aapt'), ['dump', 'badging', apk], { encoding: 'utf8', maxBuffer: 1e8 }).match(/^package: name='([^']*)' versionCode='(\d+)' versionName='([^']*)'/) ?? [];
if (id !== 'com.creatorcamera.app') throw new Error('This file is not Creator Camera.');
const key = execFileSync(java, ['-jar', join(tools, 'lib', 'apksigner.jar'), 'verify', '--print-certs', apk], { encoding: 'utf8' }).match(/^V3\S* Signer: certificate SHA-256 digest: ([0-9a-f]{64})/m)?.[1];
if (key !== OUR_KEY) throw new Error('This APK does not have our release key. Build it with npm run release.');
const notes = notesOf(readFileSync('../release-notes.md', 'utf8'), version);
if (!notes.length) throw new Error(`Write what is new under "## ${version}" in release-notes.md.`);
const live = await fetch(`${SITE}version.json?t=${Date.now()}`);
if (!live.ok && live.status !== 404) throw new Error(`The page answered ${live.status}, so the published version is not known. Try again.`);
if (live.ok && (await live.json()).code >= Number(code)) throw new Error('This version or a newer one is already published. Raise version and versionCode in app.json.');

const tag = `v${version}`;
const name = `CreatorCamera-${version}.apk`;
const address = `https://github.com/${REPO}/releases/download/${tag}/${name}`;
const env = { ...process.env, VITE_APK_SIZE: `${Math.round(bytes / 1e6)} MB`, VITE_APK_URL: address, VITE_APK_VERSION: version };
execFileSync('npm run build', { stdio: 'inherit', shell: true, env });
const sha256 = createHash('sha256').update(readFileSync(apk)).digest('hex');
writeFileSync('dist/version.json', JSON.stringify({ version, code: Number(code), url: address, size: bytes, sha256, notes }, null, 2));
writeFileSync('dist/.nojekyll', '');
if (dry) process.exit(0);

const git = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8' }).trim();

// The release names the commit it was made from, so that commit has to be on GitHub.
if (git('.', 'status', '--porcelain')) throw new Error('Commit your changes first, so the release names the right code.');
const commit = git('.', 'rev-parse', 'HEAD');
if (!git('.', 'branch', '-r', '--contains', commit)) throw new Error('Push this branch first, so GitHub has the code of the release.');
const installed = join(process.env.ProgramFiles ?? '', 'GitHub CLI', 'gh.exe');
const gh = (...a) => execFileSync(existsSync(installed) ? installed : 'gh', [...a, '--repo', REPO], { encoding: 'utf8' }).trim();
// A second try after a lost connection finds the release of the first one.
const made = JSON.parse(gh('release', 'list', '--json', 'tagName')).some((r) => r.tagName === tag);
if (basename(apk) !== name) throw new Error(`The file has to be called ${name}.`);
if (made) gh('release', 'upload', tag, apk, '--clobber');
else gh('release', 'create', tag, apk, '--target', commit, '--title', `Creator Camera ${version}`, '--notes', notes.map((n) => `- ${n}`).join('\n'));
const published = await fetch(address);
if (!published.ok || createHash('sha256').update(Buffer.from(await published.arrayBuffer())).digest('hex') !== sha256) throw new Error('The file on the Releases page is not right. The website was not changed.');
console.log(`Released ${tag}.`);

const url = git('.', 'remote', 'get-url', 'origin');
const work = mkdtempSync(join(tmpdir(), 'pages-'));
const exists = git('.', 'ls-remote', '--heads', 'origin', 'gh-pages');
if (exists) git('.', 'clone', '-q', '--depth', '1', '--branch', 'gh-pages', url, work);
else { git(work, 'init', '-q', '-b', 'gh-pages'); git(work, 'remote', 'add', 'origin', url); }
for (const k of ['user.name', 'user.email']) git(work, 'config', k, git('.', 'config', k));
if (exists) git(work, 'rm', '-rq', '--ignore-unmatch', '.');
cpSync('dist', work, { recursive: true });
git(work, 'add', '-A');
git(work, 'commit', '-qm', 'Publish the Creator Camera page');
git(work, 'push', '-q', 'origin', 'gh-pages');
rmSync(work, { recursive: true, force: true });
console.log('Pushed to gh-pages.');
