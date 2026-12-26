import { describe, expect, it } from 'vitest';
import { crc32, interleave, wavFile } from '../src/wav';
import { tuneOpus } from '../src/sdp';

describe('wav', () => {
  it('writes a correct 16-bit header', () => {
    const f = wavFile([new Int16Array([1, 2, 3, 4])], 48000, 2);
    const v = new DataView(f.buffer);
    expect(new TextDecoder().decode(f.slice(0, 4))).toBe('RIFF');
    expect(v.getUint32(4, true)).toBe(36 + 8);
    expect(v.getUint16(22, true)).toBe(2);
    expect(v.getUint32(24, true)).toBe(48000);
    expect(v.getUint32(28, true)).toBe(48000 * 4);
    expect(v.getUint32(40, true)).toBe(8);
    expect(f.length).toBe(52);
    expect(v.getInt16(44, true)).toBe(1);
  });

  it('interleaves and clips', () => {
    expect([...interleave([new Float32Array([1, -1]), new Float32Array([0, 2])])]).toEqual([32767, 0, -32768, 32767]);
  });

  it('matches the standard CRC-32', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
    expect(crc32(new Uint8Array())).toBe(0);
  });
});

describe('tuneOpus', () => {
  const sdp = 'v=0\r\na=rtpmap:111 opus/48000/2\r\na=fmtp:111 minptime=10;useinbandfec=1\r\n';
  it('adds stereo and bitrate, keeps other settings', () => {
    const out = tuneOpus(sdp, true);
    expect(out).toContain('a=fmtp:111 minptime=10;stereo=1;sprop-stereo=1;maxaveragebitrate=256000;useinbandfec=1');
  });
  it('sets mono', () => {
    expect(tuneOpus(sdp, false)).toContain('stereo=0;sprop-stereo=0;maxaveragebitrate=128000');
  });
  it('adds an fmtp line when there is none', () => {
    expect(tuneOpus('v=0\r\na=rtpmap:109 opus/48000/2\r\n', true)).toContain('a=fmtp:109 stereo=1');
  });
});
