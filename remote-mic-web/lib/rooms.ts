/**
 * Rooms join the Camera app and the web mic page.
 *
 * The app makes a room with its WebRTC offer and gets a 6-digit code.
 * The page reads the offer once, then sends its answer. The app asks for the
 * answer with the secret only it knows. Audio never passes through here.
 */

/** Where rooms are kept. Redis on Vercel, memory in tests and local dev. */
export interface Store {
  get(key: string): Promise<string | null>;
  /** Saves only when the key is free. Returns false when it was taken. */
  setNew(key: string, value: string, ttlSeconds: number): Promise<boolean>;
  set(key: string, value: string, ttlSeconds: number): Promise<void>;
  /** Adds one and returns the new count. The count expires after ttlSeconds. */
  count(key: string, ttlSeconds: number): Promise<number>;
}

export class ApiError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

export const ROOM_SECONDS = 600;
/** A full offer with all addresses is about 3-6 KB. */
export const MAX_SDP_BYTES = 40_000; // a video offer lists many codecs
const MAX_NAME = 40;

export type Channels = 'mono' | 'stereo';

export interface Room {
  offer: string;
  secret: string;
  channels: Channels;
  copy: boolean;
  name: string;
  /** True once the page has read the offer. A code works for one phone only. */
  taken: boolean;
  answer?: string;
  expiresAt: number;
  /**
   * Set when the camera phone wants to remember the mic phone. The page that takes the code gets it, and later finds
   * the camera's next room with it, so it can come back by itself after the connection drops.
   */
  pair?: string;
}

const key = (code: string) => `room:${code}`;
const pairKey = (pair: string) => `pair:${pair}`;

/**
 * A pair id is made by the camera phone: 8 letters and digits (no 0, O, 1 or I), easy to type and still too many to
 * guess at the rate limit, or the older 32+ hex form.
 */
export function checkPair(pair: unknown): string {
  if (typeof pair !== 'string' || !/^(?:[0-9a-f]{32,64}|[A-HJ-NP-Z2-9]{8})$/.test(pair)) throw new ApiError(400, 'The pair id is not valid');
  return pair;
}

function randomDigits(): string {
  const n = crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000;
  return n.toString().padStart(6, '0');
}

function randomSecret(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function checkCode(code: string | undefined): string {
  if (!code || !/^\d{6}$/.test(code)) throw new ApiError(400, 'The code must be 6 digits');
  return code;
}

function checkSdp(sdp: unknown, what: string): string {
  if (typeof sdp !== 'string' || !sdp.startsWith('v=0')) throw new ApiError(400, `The ${what} is not valid`);
  if (new TextEncoder().encode(sdp).length > MAX_SDP_BYTES) throw new ApiError(413, `The ${what} is too big`);
  return sdp;
}

async function load(store: Store, code: string): Promise<Room> {
  const raw = await store.get(key(code));
  if (!raw) throw new ApiError(404, 'This code has expired or is wrong. Make a new one on the camera phone.');
  return JSON.parse(raw) as Room;
}

async function save(store: Store, code: string, room: Room) {
  const left = Math.ceil((room.expiresAt - Date.now()) / 1000);
  if (left <= 0) throw new ApiError(404, 'This code has expired. Make a new one on the camera phone.');
  await store.set(key(code), JSON.stringify(room), left);
}

export async function createRoom(store: Store, body: unknown) {
  const b = (body ?? {}) as Record<string, unknown>;
  const offer = checkSdp(b.offer, 'offer');
  const channels: Channels = b.channels === 'stereo' ? 'stereo' : 'mono';
  const copy = b.copy !== false;
  const name = typeof b.name === 'string' ? b.name.slice(0, MAX_NAME) : 'Camera';
  const secret = randomSecret();
  const expiresAt = Date.now() + ROOM_SECONDS * 1000;
  const pair = b.pair == null ? undefined : checkPair(b.pair);
  const room: Room = { offer, secret, channels, copy, name, taken: false, expiresAt, pair };

  for (let tries = 0; tries < 8; tries++) {
    const code = randomDigits();
    if (await store.setNew(key(code), JSON.stringify(room), ROOM_SECONDS)) {
      if (pair) await store.set(pairKey(pair), code, ROOM_SECONDS); // the newest room of this pair
      return { code, secret, expiresIn: ROOM_SECONDS };
    }
  }
  throw new ApiError(503, 'Too many rooms right now. Try again.');
}

/** The page reads the offer. Works once: a second phone with the same code is refused. */
export async function takeOffer(store: Store, code: string) {
  const room = await load(store, code);
  if (room.taken) throw new ApiError(409, 'Another phone already used this code. Make a new one on the camera phone.');
  room.taken = true;
  await save(store, code, room);
  return { offer: room.offer, channels: room.channels, copy: room.copy, name: room.name, pair: room.pair };
}

/**
 * A remembered mic phone asks for the camera's newest room. Null while the camera has none open, or when another
 * page already took it. Then the page answers it with the returned code, like a typed one.
 */
export async function takePairOffer(store: Store, pairId: string) {
  const code = await store.get(pairKey(checkPair(pairId)));
  if (!code) return null;
  const raw = await store.get(key(code));
  if (!raw) return null;
  const room = JSON.parse(raw) as Room;
  if (room.taken || room.pair !== pairId) return null;
  room.taken = true;
  await save(store, code, room);
  return { code, offer: room.offer, channels: room.channels, copy: room.copy, name: room.name, pair: room.pair };
}

export async function putAnswer(store: Store, code: string, body: unknown) {
  const answer = checkSdp((body as Record<string, unknown> | null)?.answer, 'answer');
  const room = await load(store, code);
  if (!room.taken) throw new ApiError(409, 'Open the code first');
  if (room.answer) throw new ApiError(409, 'This code was already answered');
  room.answer = answer;
  await save(store, code, room);
  return { ok: true };
}

/** The app asks for the answer. Null means not yet. */
export async function readAnswer(store: Store, code: string, secret: string | null) {
  const room = await load(store, code);
  if (!secret || secret !== room.secret) throw new ApiError(403, 'Wrong secret');
  return room.answer ? { answer: room.answer } : null;
}

/** At most `limit` calls a minute from one address. */
export async function limit(store: Store, who: string, limit: number) {
  const n = await store.count(`rate:${who}:${Math.floor(Date.now() / 60_000)}`, 60);
  if (n > limit) throw new ApiError(429, 'Too many tries. Wait a minute.');
}

export class MemoryStore implements Store {
  private items = new Map<string, { v: string; until: number }>();
  private live(k: string) {
    const it = this.items.get(k);
    if (it && it.until < Date.now()) this.items.delete(k);
    return this.items.get(k);
  }
  async get(k: string) {
    return this.live(k)?.v ?? null;
  }
  async setNew(k: string, v: string, ttl: number) {
    if (this.live(k)) return false;
    this.items.set(k, { v, until: Date.now() + ttl * 1000 });
    return true;
  }
  async set(k: string, v: string, ttl: number) {
    this.items.set(k, { v, until: Date.now() + ttl * 1000 });
  }
  async count(k: string, ttl: number) {
    const n = Number(this.live(k)?.v ?? 0) + 1;
    this.items.set(k, { v: String(n), until: this.live(k)?.until ?? Date.now() + ttl * 1000 });
    return n;
  }
}
