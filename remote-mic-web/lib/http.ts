import { Redis } from '@upstash/redis';
import { ApiError, MemoryStore, limit, type Store } from './rooms.js';

class RedisStore implements Store {
  constructor(private redis: Redis) {}
  async get(k: string) {
    const v = await this.redis.get<string>(k);
    return v == null ? null : typeof v === 'string' ? v : JSON.stringify(v);
  }
  async setNew(k: string, v: string, ttl: number) {
    return (await this.redis.set(k, v, { nx: true, ex: ttl })) === 'OK';
  }
  async set(k: string, v: string, ttl: number) {
    await this.redis.set(k, v, { ex: ttl });
  }
  async count(k: string, ttl: number) {
    const n = await this.redis.incr(k);
    if (n === 1) await this.redis.expire(k, ttl);
    return n;
  }
}

let store: Store | undefined;

/** Upstash from the Vercel Marketplace sets KV_REST_API_*; a direct Upstash setup sets UPSTASH_REDIS_REST_*. */
export function getStore(): Store {
  if (store) return store;
  const url = process.env.KV_REST_API_URL ?? process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN ?? process.env.UPSTASH_REDIS_REST_TOKEN;
  if (url && token) store = new RedisStore(new Redis({ url, token, automaticDeserialization: false }));
  else if (process.env.VERCEL_ENV === 'production') throw new Error('Redis is not set up: add Upstash Redis to this Vercel project');
  else store = new MemoryStore();
  return store;
}

export function setStore(s: Store) {
  store = s;
}

const json = (status: number, body: unknown) =>
  new Response(body == null ? null : JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  });

export async function readJson(req: Request): Promise<unknown> {
  const text = await req.text();
  if (text.length > 40_000) throw new ApiError(413, 'Too big');
  try {
    return JSON.parse(text);
  } catch {
    throw new ApiError(400, 'The body must be JSON');
  }
}

/** The 6-digit code from /api/room/123456 or /api/room/123456/answer. */
export function codeFrom(req: Request): string | undefined {
  return new URL(req.url).pathname.match(/\/api\/room\/([^/]+)/)?.[1];
}

/** Runs one API call: rate limit, errors as JSON, null result as 204. */
export async function handle(req: Request, perMinute: number, run: (s: Store) => Promise<unknown>) {
  try {
    const s = getStore();
    const ip = req.headers.get('x-forwarded-for')?.split(',')[0].trim() || 'local';
    // Each endpoint has its own count, so the app asking for the answer every second
    // does not use up the page's few tries to send it.
    const route = new URL(req.url).pathname.replace(/\/\d{6}(?=\/|$)/, '/:code');
    await limit(s, `${ip}:${req.method}:${route}`, perMinute);
    const result = await run(s);
    return result == null ? json(204, null) : json(200, result);
  } catch (e) {
    if (e instanceof ApiError) return json(e.status, { error: e.message });
    console.error(e);
    return json(500, { error: 'Something went wrong. Try again.' });
  }
}
