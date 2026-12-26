import type { Channels } from './protocol';

async function call<T>(path: string, init?: RequestInit): Promise<T | null> {
  const res = await fetch(path, { ...init, headers: { 'content-type': 'application/json' } });
  if (res.status === 204) return null;
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? `Error ${res.status}`);
  return body as T;
}

export interface Offer {
  offer: string;
  channels: Channels;
  copy: boolean;
  name: string;
  /** Set when the camera remembers this phone; see [[pairOffer]]. */
  pair?: string;
}

export const api = {
  createRoom: (b: { offer: string; channels: Channels; copy: boolean; name: string }) =>
    call<{ code: string; secret: string; expiresIn: number }>('/api/room', { method: 'POST', body: JSON.stringify(b) }),
  takeOffer: (code: string) => call<Offer>(`/api/room/${code}`),
  sendAnswer: (code: string, answer: string) =>
    call<{ ok: true }>(`/api/room/${code}/answer`, { method: 'POST', body: JSON.stringify({ answer }) }),
  /** The remembered camera's newest room, or null while it has none open. */
  pairOffer: (pair: string) => call<Offer & { code: string }>(`/api/pair/${pair}`),
  readAnswer: (code: string, secret: string) =>
    call<{ answer: string }>(`/api/room/${code}/answer?secret=${encodeURIComponent(secret)}`),
};
