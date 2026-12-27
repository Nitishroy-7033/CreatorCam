/**
 * Builds the page, puts the app next to it and pushes both to the gh-pages branch, which GitHub Pages shows.
 *   npm run publish:github -- path/to/app.apk          build and push
 *   npm run publish:github -- path/to/app.apk --dry    build only, into dist
 * The app file is never kept in the source branches.
 */
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, cpSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [apk, dry] = process.argv.slice(2);
if (!apk) throw new Error('Name the APK file to publish.');
const bytes = statSync(apk).size;
if (bytes > 99e6) throw new Error('GitHub takes files up to 100 MB. Build the APK for fewer processors.');
const env = { ...process.env, VITE_APK_SIZE: `${Math.round(bytes / 1e6)} MB` };
execFileSync('npm run build', { stdio: 'inherit', shell: true, env });
copyFileSync(apk, 'dist/CreatorCamera.apk');
writeFileSync('dist/.nojekyll', '');
if (dry) process.exit(0);

const git = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8' }).trim();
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
