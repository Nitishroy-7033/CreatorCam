/**
 * Draws every scene picture and saves it to public/scenes.
 *   npm run bake            all pictures
 *   npm run bake creator    only names that contain "creator"
 * Uses the Chrome already on this computer. Set CHROME to its path when it is somewhere else.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import puppeteer from 'puppeteer-core';
import { createServer } from 'vite';

const only = process.argv[2];
const server = await createServer({ server: { port: 5199 }, logLevel: 'error' });
await server.listen();
const browser = await puppeteer.launch({
  ...(process.env.CHROME ? { executablePath: process.env.CHROME } : { channel: 'chrome' }),
  headless: true,
  args: ['--enable-gpu', '--ignore-gpu-blocklist'],
});
try {
  const page = await browser.newPage();
  page.on('console', (m) => m.type() === 'error' && console.error(m.text()));
  page.on('pageerror', (e) => console.error(e));
  await page.goto('http://localhost:5199/tools/bake.html');
  await page.waitForFunction('window.ready');
  await mkdir('public/scenes', { recursive: true });
  for (const name of await page.evaluate('Object.keys(jobs)')) {
    if (only && !name.includes(only)) continue;
    const url = await page.evaluate((n) => window.jobs[n](), name);
    const data = Buffer.from(url.split(',')[1], 'base64');
    await writeFile(`public/scenes/${name}`, data);
    console.log(name, `${Math.round(data.length / 1024)} KB`);
  }
} finally {
  await browser.close();
  await server.close();
}
