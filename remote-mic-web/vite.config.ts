import { defineConfig, type Plugin } from 'vite';
import { resolve } from 'node:path';
import type { IncomingMessage } from 'node:http';

/** Runs the files in /api on the dev server, the same way Vercel runs them. */
function devApi(): Plugin {
  return {
    name: 'dev-api',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const url = req.url ?? '';
        if (url.startsWith('/c/')) {
          req.url = '/index.html';
          return next();
        }
        if (url.startsWith('/obs/') || url === '/obs' || url.startsWith('/obs?')) {
          req.url = '/obs.html';
          return next();
        }
        if (!url.startsWith('/api/room')) return next();
        const path = new URL(url, 'http://x').pathname;
        const file = /^\/api\/room\/?$/.test(path)
          ? '/api/room/index.ts'
          : /^\/api\/room\/[^/]+\/answer\/?$/.test(path)
            ? '/api/room/[code]/answer.ts'
            : '/api/room/[code]/index.ts';
        const mod = (await server.ssrLoadModule(file)) as Record<string, (r: Request) => Promise<Response>>;
        const fn = mod[req.method ?? 'GET'];
        if (!fn) {
          res.statusCode = 405;
          return res.end();
        }
        const body = req.method === 'GET' ? undefined : await readBody(req);
        const out = await fn(new Request(`http://${req.headers.host}${url}`, { method: req.method, body, headers: req.headers as HeadersInit }));
        res.statusCode = out.status;
        out.headers.forEach((v, k) => res.setHeader(k, v));
        res.end(Buffer.from(await out.arrayBuffer()));
      });
    },
  };
}

function readBody(req: IncomingMessage) {
  return new Promise<string>((ok) => {
    let s = '';
    req.on('data', (c) => (s += c));
    req.on('end', () => ok(s));
  });
}

export default defineConfig({
  plugins: [devApi()],
  build: {
    rollupOptions: { input: { main: resolve(__dirname, 'index.html'), receiver: resolve(__dirname, 'receiver.html'), obs: resolve(__dirname, 'obs.html') } },
  },
});
