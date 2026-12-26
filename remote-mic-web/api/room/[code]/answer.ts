import { codeFrom, handle, readJson } from '../../../lib/http.js';
import { checkCode, putAnswer, readAnswer } from '../../../lib/rooms.js';

/** The web page sends its answer. */
export function POST(req: Request) {
  return handle(req, 10, async (s) => putAnswer(s, checkCode(codeFrom(req)), await readJson(req)));
}

/** The Camera app asks for the answer about once a second. 204 means not yet. */
export function GET(req: Request) {
  const secret = new URL(req.url).searchParams.get('secret');
  return handle(req, 120, (s) => readAnswer(s, checkCode(codeFrom(req)), secret));
}
