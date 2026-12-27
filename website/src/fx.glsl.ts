/** The app's own effect shader, copied from CORE in modules/camera-looks/.../Fx.kt. Keep the two the same. */
export const CORE = `
      uniform vec4 uFxA; // vignette, grain, frame, flicker
      uniform vec4 uFxB; // shake, dust, light leak, scan lines
      uniform vec4 uFxC; // colour split, glitch, glow, bokeh lights
      uniform vec2 uArea;
      uniform float uTime;

      float fxHash(vec2 p) {
        vec3 q = fract(vec3(p.x, p.y, p.x) * 0.1031);
        q += dot(q, q.yzx + 33.33);
        return fract((q.x + q.y) * q.z);
      }
      float fxNoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = p - i;
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(fxHash(i), fxHash(i + vec2(1.0, 0.0)), f.x),
                   mix(fxHash(i + vec2(0.0, 1.0)), fxHash(i + vec2(1.0, 1.0)), f.x), f.y);
      }
      vec3 fxScreen(vec3 a, vec3 b) { return 1.0 - (1.0 - a) * (1.0 - clamp(b, 0.0, 1.0)); }
      // 1 in the moments when the glitch jumps, 0 in between.
      float fxOn() { return step(0.55, fract(floor(uTime * 9.0) * 0.377)); }

      // Where the picture for this place comes from.
      vec2 fxMove(vec2 q) {
        vec2 m = q;
        float t = floor(uTime * 16.0);
        m = (m - 0.5) * (1.0 - 0.014 * uFxB.x) + 0.5;
        m += (vec2(fxHash(vec2(t, 1.0)), fxHash(vec2(t, 2.0))) - 0.5) * 0.007 * uFxB.x;
        // Video tape: the lines wave a little, and one torn band runs down the picture.
        float band = 1.0 - smoothstep(0.0, 0.05, abs(q.y - fract(uTime * 0.13)));
        float line = floor(q.y * 240.0);
        m.x += (fxNoise(vec2(q.y * 7.0, uTime * 1.5)) - 0.5) * 0.008 * uFxB.w;
        m.x += band * (fxHash(vec2(line, t)) - 0.5) * 0.03 * uFxB.w;
        // Glitch: some strips jump sideways.
        float n = floor(uTime * 9.0);
        float strip = floor(q.y * (7.0 + floor(fxHash(vec2(n, 3.0)) * 12.0)));
        m.x += fxOn() * step(0.68, fxHash(vec2(strip, n))) * (fxHash(vec2(strip, n + 9.0)) - 0.5) * 0.16 * uFxC.y;
        return clamp(m, 0.0, 1.0);
      }

      // How far red is taken from the right and blue from the left.
      float fxSplit() { return uFxC.x * 0.011 * (1.0 + 1.6 * fxOn() * uFxC.y); }

      // Adds a soft copy of the picture (g), so bright parts shine.
      vec3 fxGlow(vec3 c, vec3 g) { return fxScreen(c, max(g - 0.25, 0.0) * 1.2 * uFxC.z); }

      // Everything that lies on top of the picture.
      vec3 fxPaint(vec3 c, vec2 q) {
        float shortSide = min(uArea.x, uArea.y);
        vec2 s = uArea / shortSide;
        vec2 p = q * s;

        if (uFxC.w > 0.0) {
          float room = smoothstep(0.12, 0.5, length(q - 0.5)); // the middle stays free for the face
          for (int i = 0; i < 2; i++) {
            float k = float(i);
            vec2 g = p * (2.6 + k * 1.9) + vec2(k * 7.3, uTime * 0.07 * (k + 1.0));
            vec2 cell = floor(g);
            float a = fxHash(cell + k * 31.0);
            float b = fxHash(cell + k * 31.0 + 5.0);
            vec2 to = g - cell - 0.5 - (vec2(a, b) - 0.5) * 0.2;
            float r = 0.13 + 0.24 * b;
            float d = length(to);
            float disc = (1.0 - smoothstep(r - 0.05, r, d)) * (0.5 + 0.5 * smoothstep(r * 0.5, r, d));
            vec3 tint = mix(vec3(1.0, 0.72, 0.36), vec3(1.0, 0.42, 0.62), b);
            float shine = 0.65 + 0.35 * sin(uTime * 1.3 + a * 6.28);
            c = fxScreen(c, tint * disc * step(0.42, a) * shine * room * 0.6 * uFxC.w);
          }
        }
        if (uFxB.z > 0.0) {
          float breath = 0.82 + 0.18 * sin(uTime * 1.7);
          float side = length((q - vec2(1.04, 0.28 + 0.14 * sin(uTime * 0.5))) * vec2(1.35, 0.8));
          float a = 1.0 - smoothstep(0.0, 0.72, side);
          float low = length((q - vec2(-0.06, 0.94 + 0.05 * sin(uTime * 0.7))) * vec2(1.3, 1.0));
          float b = 1.0 - smoothstep(0.0, 0.5, low);
          c = fxScreen(c, mix(vec3(1.0, 0.2, 0.04), vec3(1.0, 0.7, 0.28), a) * a * breath * 0.95 * uFxB.z);
          c = fxScreen(c, vec3(1.0, 0.34, 0.16) * b * 0.6 * uFxB.z);
        }
        if (uFxB.w > 0.0) {
          float t = floor(uTime * 12.0);
          c *= 1.0 - 0.2 * uFxB.w * (0.5 + 0.5 * sin(p.y * 1500.0));
          float row = floor(p.y * 260.0);
          float streak = step(0.988, fxHash(vec2(row, t))) * smoothstep(0.45, 0.8, fxNoise(vec2(p.x * 26.0 + t * 3.7, row)));
          float band = 1.0 - smoothstep(0.0, 0.035, abs(q.y - fract(uTime * 0.13)));
          c += (streak * 0.45 + band * 0.16 * fxNoise(vec2(p.x * 90.0 + t, row))) * uFxB.w;
        }
        if (uFxA.w > 0.0) c *= 1.0 + (fxHash(vec2(floor(uTime * 14.0), 5.0)) - 0.5) * 0.18 * uFxA.w;
        if (uFxB.y > 0.0) {
          float t = floor(uTime * 12.0);
          for (int i = 0; i < 6; i++) {
            float k = float(i);
            vec2 at = vec2(fxHash(vec2(t, k)), fxHash(vec2(t, k + 20.0))) * s;
            float r = 0.0015 + 0.006 * fxHash(vec2(t, k + 40.0));
            vec2 to = p - at;
            float d = length(to) + (fxNoise(p * 160.0) - 0.5) * r; // not quite round
            float spot = (1.0 - smoothstep(r * 0.6, r, d)) * step(0.35, fxHash(vec2(t, k + 60.0)));
            c = mix(c, vec3(step(0.5, fxHash(vec2(t, k + 80.0))) * 0.9), spot * 0.8 * uFxB.y);
          }
          for (int i = 0; i < 2; i++) {
            float k = float(i);
            float n = floor(uTime * (2.0 + k)) + k * 50.0;
            float x = fxHash(vec2(n, 11.0)) * s.x + (fxNoise(vec2(p.y * 3.0, n)) - 0.5) * 0.012;
            float scratch = 1.0 - smoothstep(0.0006, 0.0022, abs(p.x - x));
            c += scratch * step(0.4, fxHash(vec2(n, 12.0))) * (0.1 + 0.25 * fxNoise(vec2(p.y * 14.0, t))) * uFxB.y;
          }
        }
        if (uFxA.y > 0.0) {
          float t = floor(uTime * 24.0);
          vec2 seed = vec2(fxHash(vec2(t, 21.0)), fxHash(vec2(t, 22.0))) * 97.0;
          float grain = 0.6 * fxNoise(p * 620.0 + seed) + 0.4 * fxNoise(p * 270.0 + seed.yx) - 0.5;
          float light = dot(c, vec3(0.2126, 0.7152, 0.0722));
          c += grain * 0.34 * uFxA.y * (1.0 - 0.55 * light);
        }
        if (uFxA.x > 0.0) c *= 1.0 - uFxA.x * smoothstep(0.3, 1.02, length(q - 0.5) * 1.414);
        if (uFxA.z > 0.0) {
          vec2 h = 0.5 * s - 0.022;
          h = min(h, h.yx * 1.42); // a film picture is never as long as a phone
          vec2 to = abs(p - 0.5 * s) - h + 0.1;
          float d = length(max(to, 0.0)) + min(max(to.x, to.y), 0.0) - 0.1;
          c *= 1.0 - 0.97 * uFxA.z * smoothstep(-0.022, 0.014, d);
        }
        return clamp(c, 0.0, 1.0);
      }
  `;
