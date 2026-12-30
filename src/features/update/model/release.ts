/** The newest version on our page, as `website/tools/publish.mjs` writes it. */
export type Release = {
  /** What people see, like "1.1.0". */
  version: string;
  /** Goes up with every release. Android compares this one. */
  code: number;
  url: string;
  /** Bytes. */
  size: number;
  sha256: string;
  /** What is new, one line each. */
  notes: string[];
};

/** Reads version.json. Null when anything in it is not as expected. */
export function readRelease(json: string): Release | null {
  let r: Partial<Record<keyof Release, unknown>> | null;
  try {
    r = JSON.parse(json);
  } catch {
    return null;
  }
  if (!r || typeof r !== 'object') return null;
  const { version, code, url, size, sha256, notes } = r;
  if (typeof version !== 'string' || !/^\d+(\.\d+)*$/.test(version)) return null;
  if (typeof code !== 'number' || !Number.isInteger(code) || code < 1) return null;
  if (typeof size !== 'number' || !Number.isInteger(size) || size < 1) return null;
  if (typeof url !== 'string' || !url.startsWith('https://')) return null;
  if (typeof sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(sha256)) return null;
  return { version, code, url, size, sha256, notes: Array.isArray(notes) ? notes.filter((n): n is string => typeof n === 'string').slice(0, 8) : [] };
}

const DAY = 24 * 60 * 60 * 1000;

/** The app looks by itself once a day. A clock that was set back does not stop it. */
export const isDue = (last: number, now: number) => !(last > 0) || now < last || now - last >= DAY;

export const megabytes = (bytes: number) => `${Math.max(1, Math.round(bytes / 1e6))} MB`;
