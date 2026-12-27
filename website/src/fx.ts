import { EFFECTS, FX_ORDER } from './data';
import { CORE } from './fx.glsl';
import { makeShader } from './landscape.glsl';
import { src } from './phone';

type Seen = (el: Element, tick: (t: number) => void) => void;
type Pick = (group: HTMLElement, run: (b: HTMLButtonElement, i: number) => void) => void;

const FRAGMENT = `
precision highp float;
uniform sampler2D uPicture, uSoft;
uniform vec2 uRes;
${CORE}
void main() {
  vec2 q = vec2(gl_FragCoord.x, uArea.y - gl_FragCoord.y) / uArea;
  vec2 m = fxMove(q);
  vec3 c = texture2D(uPicture, m).rgb;
  float off = fxSplit();
  if (off > 0.0) {
    c.r = texture2D(uPicture, vec2(min(m.x + off, 1.0), m.y)).r;
    c.b = texture2D(uPicture, vec2(max(m.x - off, 0.0), m.y)).b;
  }
  if (uFxC.z > 0.0) c = fxGlow(c, texture2D(uSoft, m).rgb);
  gl_FragColor = vec4(fxPaint(c, q), 1.0);
}`;

const load = async (name: string) => { const i = new Image(); i.src = src(name); await i.decode(); return i; };

/** The app's effect shader on a picture. The colours are mixed once per effect, the shader then runs on every frame. */
export function effects(whileSeen: Seen, pick: Pick, motion: boolean) {
  const canvas = document.querySelector<HTMLCanvasElement>('#fx')!, list = document.querySelector<HTMLElement>('#fx-list')!;
  const W = (canvas.width = 1200), H = (canvas.height = 800);
  list.innerHTML = EFFECTS.map((e, i) => `<button aria-pressed="${!i}">${e.name}</button>`).join('');
  const shader = makeShader(canvas, FRAGMENT);
  if (!shader) { canvas.style.background = `url(${src('night-wide')}) center / cover`; return; }
  const { gl, prog } = shader;
  const at = (n: string) => gl.getUniformLocation(prog, n);
  gl.uniform1i(at('uPicture'), 0);
  gl.uniform1i(at('uSoft'), 1);
  const textures = [0, 1].map((n) => {
    gl.activeTexture(gl.TEXTURE0 + n);
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
    return t;
  });
  const flat = (w: number, h: number) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c.getContext('2d', { willReadFrequently: true })!; };
  const page = flat(W, H), tiny = flat(48, 32);
  let plain: ImageData | null = null, now = 0, touched = false, since = 0;

  function show(i: number) {
    now = i;
    if (!plain) return;
    const m = EFFECTS[i].matrix, a = plain.data, out = page.createImageData(W, H), b = out.data;
    for (let p = 0; p < a.length; p += 4) {
      const r = a[p], g = a[p + 1], l = a[p + 2];
      b[p] = m[0] * r + m[1] * g + m[2] * l + m[4];
      b[p + 1] = m[5] * r + m[6] * g + m[7] * l + m[9];
      b[p + 2] = m[10] * r + m[11] * g + m[12] * l + m[14];
      b[p + 3] = 255;
    }
    page.putImageData(out, 0, 0);
    tiny.imageSmoothingQuality = 'high';
    tiny.drawImage(page.canvas, 0, 0, 48, 32);
    [page, tiny].forEach((c, n) => {
      gl.activeTexture(gl.TEXTURE0 + n);
      gl.bindTexture(gl.TEXTURE_2D, textures[n]);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, c.canvas);
    });
    const v = FX_ORDER.map((k) => EFFECTS[i].fx[k] ?? 0);
    gl.uniform4f(at('uFxA'), v[0], v[1], v[2], v[3]);
    gl.uniform4f(at('uFxB'), v[4], v[5], v[6], v[7]);
    gl.uniform4f(at('uFxC'), v[8], v[9], v[10], v[11]);
    if (!motion) shader!.draw({ uArea: [W, H], uTime: 1.9 });
  }
  const start = async () => {
    const [back, who] = await Promise.all([load('night-wide'), load('creator')]);
    const k = Math.max(W / back.width, H / back.height);
    page.drawImage(back, (W - back.width * k) / 2, (H - back.height * k) / 2, back.width * k, back.height * k);
    const h = H * 0.98;
    page.drawImage(who, W * 0.5 - (h * who.width) / who.height / 2, H - h * 0.99, (h * who.width) / who.height, h);
    plain = page.getImageData(0, 0, W, H);
    show(now);
  };
  let asked = false;
  new IntersectionObserver((e) => { if (e[0].isIntersecting && !asked) { asked = true; start(); } }, { rootMargin: '900px' }).observe(canvas);
  pick(list, (_, i) => { touched = true; show(i); });
  const names = [...list.querySelectorAll('button')];
  if (motion) whileSeen(canvas, (t) => {
    if (!plain) return;
    // Until somebody picks one, they play in turn.
    if (!since) since = t;
    if (!touched && t - since > 3.2) { since = t; show((now + 1) % EFFECTS.length); names.forEach((b, i) => b.setAttribute('aria-pressed', String(i === now))); }
    shader.draw({ uArea: [W, H], uTime: t % 600 });
  });
}
