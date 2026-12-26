/**
 * Messages on the "mic" data channel. JSON text, except the copy's bytes,
 * which follow a "copy" message as binary pieces in order.
 * The Camera app (Kotlin) must use the same names.
 */
export type Channels = 'mono' | 'stereo';

/** Camera app → web page */
export type ToPage =
  | { t: 'start'; id: string } // camera started recording: begin the full-quality copy
  | { t: 'stop'; id: string } // camera stopped: finish the copy and send it if asked
  | { t: 'ping'; at: number }; // the page answers with pong at the same `at`

/** Web page → Camera app */
export type ToApp =
  | { t: 'hello'; device: string; channels: Channels; rate: number }
  | { t: 'channels'; channels: Channels }
  | { t: 'level'; v: number } // 0..1, about 10 a second
  | { t: 'pong'; at: number }
  | { t: 'started'; id: string } // the copy is being recorded
  | { t: 'copy'; id: string; bytes: number; crc32: number; pieces: number } // binary pieces follow
  | { t: 'copyDone'; id: string }
  | { t: 'muted'; on: boolean }
  | { t: 'hidden'; on: boolean } // the page went to the background; the mic may stop
  | { t: 'error'; message: string };

export const PIECE_BYTES = 64 * 1024;
export const RATE = 48_000;
