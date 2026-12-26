import { handle, readJson } from '../../lib/http.js';
import { createRoom } from '../../lib/rooms.js';

/** The Camera app makes a room with its offer. */
export function POST(req: Request) {
  return handle(req, 20, async (s) => createRoom(s, await readJson(req)));
}
