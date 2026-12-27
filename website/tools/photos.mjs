/**
 * Downloads the page's photos from Unsplash, already cropped, into public/photos.
 *   npm run photos
 * Every photo is under the Unsplash License: free to use, also in business. Credits are in public/photos/CREDITS.txt.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const list = JSON.parse(await readFile(new URL('./photos.json', import.meta.url)));
await mkdir('public/photos', { recursive: true });
await Promise.all(list.flatMap((p) => p.sizes.map(async ([suffix, w, h]) => {
  const u = new URL(p.raw);
  if (u.hostname !== 'images.unsplash.com') throw new Error(`Unexpected host ${u.hostname}`);
  for (const [k, v] of Object.entries({ w, h, fit: 'crop', crop: p.crop ?? 'entropy', fm: 'webp', q: p.q ?? 52 })) u.searchParams.set(k, v);
  const r = await fetch(u);
  if (!r.ok || !r.headers.get('content-type')?.startsWith('image/')) throw new Error(`${p.name}: ${r.status}`);
  const data = Buffer.from(await r.arrayBuffer());
  await writeFile(`public/photos/${p.name}${suffix}.webp`, data);
  console.log(`${p.name}${suffix}`, `${Math.round(data.length / 1024)} KB`);
})));
await writeFile('public/photos/CREDITS.txt', `# Photo credits\n\nAll photos are from Unsplash, under the [Unsplash License](https://unsplash.com/license).\n\n| File | Photographer | Link |\n|---|---|---|\n${list.map((p) => `| ${p.name} | ${p.by} | ${p.link} |`).join('\n')}\n`);
