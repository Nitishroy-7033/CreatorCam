import { makeShader } from '/src/landscape.glsl.ts';
import { PEOPLE, curls } from '/tools/people.glsl.js';

/** Draws one person in small tiles, so a slow graphics card does not give up half way. */
export async function drawPerson(o, w = 1000, h = 1200) {
  const c = Object.assign(document.createElement('canvas'), { width: w, height: h });
  const s = makeShader(c, PEOPLE, true);
  if (!s) throw new Error('shader failed');
  const { gl } = s;
  gl.uniform4fv(gl.getUniformLocation(s.prog, 'uCurl[0]'), new Float32Array(curls()));
  gl.enable(gl.SCISSOR_TEST);
  const n = 100;
  for (let y = 0; y < h; y += n) {
    for (let x = 0; x < w; x += n) {
      gl.scissor(x, y, n, n);
      s.draw({ uWho: 0, uTurn: 0, uTilt: 0, uMouth: 1, uWink: 0, uKey: 1, uSeed: 1, uGaze: [0, 0], ...o });
    }
    gl.finish();
    await new Promise((r) => setTimeout(r));
  }
  return c;
}
