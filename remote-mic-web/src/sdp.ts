/** Sets Opus to stereo or mono and a high bitrate, so the live sound is as clean as WebRTC allows. */
export function tuneOpus(sdp: string, stereo: boolean): string {
  const pt = sdp.match(/a=rtpmap:(\d+) opus\/48000/i)?.[1];
  if (!pt) return sdp;
  const want = `stereo=${stereo ? 1 : 0};sprop-stereo=${stereo ? 1 : 0};maxaveragebitrate=${stereo ? 256000 : 128000};useinbandfec=1`;
  const line = new RegExp(`a=fmtp:${pt} ([^\\r\\n]*)`);
  if (!line.test(sdp)) return sdp.replace(`a=rtpmap:${pt} opus/48000/2`, `a=rtpmap:${pt} opus/48000/2\r\na=fmtp:${pt} ${want}`);
  return sdp.replace(line, (_, params: string) => {
    const kept = params.split(';').filter((p) => !/^(stereo|sprop-stereo|maxaveragebitrate|useinbandfec)=/.test(p.trim()));
    return `a=fmtp:${pt} ${[...kept, want].filter(Boolean).join(';')}`;
  });
}

/** Waits until every network address is known, so one message is enough (no trickle). */
export function gathered(pc: RTCPeerConnection, maxMs = 4000): Promise<void> {
  if (pc.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise((done) => {
    const finish = () => {
      pc.removeEventListener('icegatheringstatechange', check);
      clearTimeout(timer);
      done();
    };
    const check = () => pc.iceGatheringState === 'complete' && finish();
    const timer = setTimeout(finish, maxMs);
    pc.addEventListener('icegatheringstatechange', check);
  });
}

export const ICE: RTCConfiguration = { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] };
