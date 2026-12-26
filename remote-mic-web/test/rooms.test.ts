import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, MAX_SDP_BYTES, MemoryStore, ROOM_SECONDS, createRoom, limit, putAnswer, readAnswer, takeOffer, takePairOffer } from '../lib/rooms';

const OFFER = 'v=0\r\no=- 1 2 IN IP4 127.0.0.1\r\n';
const ANSWER = 'v=0\r\no=- 3 4 IN IP4 127.0.0.1\r\n';

async function err(p: Promise<unknown>) {
  try {
    await p;
  } catch (e) {
    return e as ApiError;
  }
  throw new Error('expected an error');
}

describe('rooms', () => {
  let s: MemoryStore;
  beforeEach(() => {
    s = new MemoryStore();
    vi.useRealTimers();
  });

  it('makes a 6-digit code and a secret', async () => {
    const r = await createRoom(s, { offer: OFFER, channels: 'stereo', name: 'Pixel' });
    expect(r.code).toMatch(/^\d{6}$/);
    expect(r.secret).toHaveLength(48);
    expect(r.expiresIn).toBe(ROOM_SECONDS);
  });

  it('runs the whole handshake', async () => {
    const r = await createRoom(s, { offer: OFFER, channels: 'stereo', copy: false, name: 'Pixel' });
    expect(await readAnswer(s, r.code, r.secret)).toBeNull();
    expect(await takeOffer(s, r.code)).toEqual({ offer: OFFER, channels: 'stereo', copy: false, name: 'Pixel' });
    await putAnswer(s, r.code, { answer: ANSWER });
    expect(await readAnswer(s, r.code, r.secret)).toEqual({ answer: ANSWER });
  });

  it('defaults to mono, copy on, name Camera', async () => {
    const r = await createRoom(s, { offer: OFFER });
    expect(await takeOffer(s, r.code)).toMatchObject({ channels: 'mono', copy: true, name: 'Camera' });
  });

  it('lets only one phone use a code', async () => {
    const r = await createRoom(s, { offer: OFFER });
    await takeOffer(s, r.code);
    expect((await err(takeOffer(s, r.code))).status).toBe(409);
  });

  it('refuses a second answer and an answer before the offer is read', async () => {
    const r = await createRoom(s, { offer: OFFER });
    expect((await err(putAnswer(s, r.code, { answer: ANSWER }))).status).toBe(409);
    await takeOffer(s, r.code);
    await putAnswer(s, r.code, { answer: ANSWER });
    expect((await err(putAnswer(s, r.code, { answer: ANSWER }))).status).toBe(409);
  });

  it('needs the right secret to read the answer', async () => {
    const r = await createRoom(s, { offer: OFFER });
    expect((await err(readAnswer(s, r.code, 'wrong'))).status).toBe(403);
    expect((await err(readAnswer(s, r.code, null))).status).toBe(403);
  });

  it('forgets rooms after 10 minutes', async () => {
    vi.useFakeTimers();
    const r = await createRoom(s, { offer: OFFER });
    vi.advanceTimersByTime(ROOM_SECONDS * 1000 + 1);
    expect((await err(takeOffer(s, r.code))).status).toBe(404);
  });

  it('refuses bad offers and answers', async () => {
    expect((await err(createRoom(s, { offer: 'hello' }))).status).toBe(400);
    expect((await err(createRoom(s, {}))).status).toBe(400);
    expect((await err(createRoom(s, { offer: 'v=0' + 'a'.repeat(MAX_SDP_BYTES) }))).status).toBe(413);
    const r = await createRoom(s, { offer: OFFER });
    await takeOffer(s, r.code);
    expect((await err(putAnswer(s, r.code, { answer: 42 }))).status).toBe(400);
  });

  it('cuts long names', async () => {
    const r = await createRoom(s, { offer: OFFER, name: 'x'.repeat(100) });
    expect((await takeOffer(s, r.code)).name).toHaveLength(40);
  });

  it('limits calls per minute', async () => {
    for (let i = 0; i < 3; i++) await limit(s, 'ip', 3);
    expect((await err(limit(s, 'ip', 3))).status).toBe(429);
    await limit(s, 'other-ip', 3);
  });

  describe('pairing', () => {
    const PAIR = 'ab'.repeat(16);

    it('gives the pair to the page that takes the code', async () => {
      const r = await createRoom(s, { offer: OFFER, pair: PAIR });
      expect((await takeOffer(s, r.code)).pair).toBe(PAIR);
    });

    it('lets a remembered page find the newest room, once', async () => {
      await createRoom(s, { offer: OFFER, pair: PAIR, name: 'Old' });
      const next = await createRoom(s, { offer: OFFER, pair: PAIR, name: 'Pixel' });
      const got = await takePairOffer(s, PAIR);
      expect(got).toMatchObject({ code: next.code, name: 'Pixel', offer: OFFER });
      expect(await takePairOffer(s, PAIR)).toBeNull();
      await putAnswer(s, next.code, { answer: ANSWER });
      expect(await readAnswer(s, next.code, next.secret)).toEqual({ answer: ANSWER });
    });

    it('takes the short typed code as a pair', async () => {
      const r = await createRoom(s, { offer: OFFER, pair: 'K7QM4XPA' });
      expect((await takeOffer(s, r.code)).pair).toBe('K7QM4XPA');
      expect((await err(createRoom(s, { offer: OFFER, pair: 'K7QM4XP0' }))).status).toBe(400);
    });

    it('finds nothing for an unknown pair and refuses bad ids', async () => {
      expect(await takePairOffer(s, 'cd'.repeat(16))).toBeNull();
      expect((await err(takePairOffer(s, 'xyz'))).status).toBe(400);
      expect((await err(createRoom(s, { offer: OFFER, pair: 'short' }))).status).toBe(400);
    });

    it('does not hand out a room that was taken by code', async () => {
      const r = await createRoom(s, { offer: OFFER, pair: PAIR });
      await takeOffer(s, r.code);
      expect(await takePairOffer(s, PAIR)).toBeNull();
    });
  });
});
