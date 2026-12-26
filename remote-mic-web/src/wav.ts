/** 16-bit PCM WAV file around interleaved samples. */
export function wavFile(pieces: Int16Array[], rate: number, channels: number): Uint8Array {
  const dataBytes = pieces.reduce((n, p) => n + p.byteLength, 0);
  const out = new Uint8Array(44 + dataBytes);
  const v = new DataView(out.buffer);
  const text = (at: number, s: string) => [...s].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)));
  text(0, 'RIFF');
  v.setUint32(4, 36 + dataBytes, true);
  text(8, 'WAVE');
  text(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); // PCM
  v.setUint16(22, channels, true);
  v.setUint32(24, rate, true);
  v.setUint32(28, rate * channels * 2, true);
  v.setUint16(32, channels * 2, true);
  v.setUint16(34, 16, true);
  text(36, 'data');
  v.setUint32(40, dataBytes, true);
  let at = 44;
  for (const p of pieces) {
    out.set(new Uint8Array(p.buffer, p.byteOffset, p.byteLength), at);
    at += p.byteLength;
  }
  return out;
}

/** Float samples (one array per channel) to interleaved 16-bit. */
export function interleave(chans: Float32Array[]): Int16Array {
  const n = chans[0].length;
  const out = new Int16Array(n * chans.length);
  for (let i = 0; i < n; i++)
    for (let c = 0; c < chans.length; c++) {
      const s = Math.max(-1, Math.min(1, chans[c][i]));
      out[i * chans.length + c] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
  return out;
}

const TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

/** Same result as java.util.zip.CRC32, so the app can check the copy arrived whole. */
export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
