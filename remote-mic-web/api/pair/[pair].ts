import { handle } from '../../lib/http.js';
import { takePairOffer } from '../../lib/rooms.js';

/** A remembered mic phone asks every few seconds for the camera's newest room. 204 means none yet. */
export function GET(req: Request) {
  const pair = new URL(req.url).pathname.match(/\/api\/pair\/([^/]+)/)?.[1] ?? '';
  return handle(req, 40, (s) => takePairOffer(s, pair));
}
