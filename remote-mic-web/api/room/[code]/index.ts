import { codeFrom, handle } from '../../../lib/http.js';
import { checkCode, takeOffer } from '../../../lib/rooms.js';

/** The web page reads the offer. Low limit so codes cannot be guessed. */
export function GET(req: Request) {
  return handle(req, 10, (s) => takeOffer(s, checkCode(codeFrom(req))));
}
