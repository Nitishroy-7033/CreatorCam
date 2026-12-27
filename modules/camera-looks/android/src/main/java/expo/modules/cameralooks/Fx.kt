package expo.modules.cameralooks

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BlendMode
import android.graphics.Canvas
import android.graphics.ColorMatrix
import android.graphics.ColorMatrixColorFilter
import android.graphics.RenderEffect
import android.graphics.RuntimeShader
import android.graphics.Shader
import android.opengl.EGL14
import android.opengl.EGLConfig
import android.opengl.GLES20
import android.opengl.GLUtils
import androidx.annotation.OptIn
import androidx.annotation.RequiresApi
import androidx.media3.common.util.GlProgram
import androidx.media3.common.util.GlUtil
import androidx.media3.common.util.Size
import androidx.media3.common.util.UnstableApi
import androidx.media3.effect.BaseGlShaderProgram
import androidx.media3.effect.GlEffect
import androidx.media3.effect.GlShaderProgram
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.ceil
import kotlin.math.roundToInt
import kotlin.random.Random
import org.opencv.android.Utils
import org.opencv.core.Mat
import org.opencv.imgproc.Imgproc

/**
 * The effects of the camera: everything a colour matrix cannot do, such as film grain, a frame, scratches or light
 * leaks. An effect is 12 amounts, each 0 to 1, in this order:
 *
 * vignette, grain, frame, flicker, shake, dust, light leak, scan lines, colour split, glitch, glow, bokeh lights.
 *
 * CORE is the one place where they are drawn. It is written so that both Android's shaders (the photo preview) and
 * OpenGL (video while recording, saved photos and saved videos) accept it, so all four look the same.
 */
object Fx {
  const val COUNT = 12
  const val GLOW = 10

  /** The amounts, or null when there is nothing to draw. */
  fun of(values: FloatArray?): FloatArray? =
    values?.takeIf { it.size == COUNT && it.any { v -> v > 0f } }?.let { v -> FloatArray(COUNT) { v[it].coerceIn(0f, 1f) } }

  /** Seconds for the shader. Small numbers, because large ones lose their fine steps on the GPU. */
  fun time(nanos: Long) = (nanos / 1_000_000 % 600_000) / 1000f

  /** A random moment for a photo, but one in which the glitch is on (see fxOn). */
  fun photoTime(): Float {
    var n = Random.nextInt(0, 5000)
    while (n * 0.377 % 1.0 !in 0.6..0.95) n++
    return (n + 0.5f) / 9f
  }

  /**
   * All places (q) are shares of the finished picture, with y going down. uArea is its size in pixels.
   * No smoothstep with the larger edge first: OpenGL does not say what that gives.
   */
  const val CORE = """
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
  """

  // ---------------------------------------------------------------- the photo preview

  private const val LIVE = """
      uniform shader content;
      $CORE
      half4 main(float2 at) {
        float2 q = at / uArea;
        float2 m = fxMove(q);
        float3 c = float3(content.eval(m * uArea).rgb);
        float off = fxSplit();
        if (off > 0.0) {
          c.r = float(content.eval(float2(min(m.x + off, 1.0), m.y) * uArea).r);
          c.b = float(content.eval(float2(max(m.x - off, 0.0), m.y) * uArea).b);
        }
        return half4(half3(fxPaint(c, q)), 1.0);
      }
  """

  /** Draws the effect on a view of this size. `before` is what the view already does, such as skin smoothing. */
  @RequiresApi(33)
  fun liveEffect(fx: FloatArray, width: Float, height: Float, time: Float, before: RenderEffect?): RenderEffect {
    val shader = RuntimeShader(LIVE)
    shader.setFloatUniform("uFxA", fx[0], fx[1], fx[2], fx[3])
    shader.setFloatUniform("uFxB", fx[4], fx[5], fx[6], fx[7])
    // The glow is laid on below, by Android's own fast blur.
    shader.setFloatUniform("uFxC", fx[8], fx[9], 0f, fx[11])
    shader.setFloatUniform("uArea", width, height)
    shader.setFloatUniform("uTime", time)
    val paint = RenderEffect.createRuntimeShaderEffect(shader, "content")
    val glow = fx[GLOW]
    if (glow <= 0f) return if (before == null) paint else RenderEffect.createChainEffect(paint, before)
    val under = before ?: RenderEffect.createOffsetEffect(0f, 0f)
    val radius = GLOW_SIZE * minOf(width, height)
    val soft = RenderEffect.createBlurEffect(radius, radius, under, Shader.TileMode.CLAMP)
    val k = 1.2f * glow
    val lift = -0.25f * k * 255
    val bright = ColorMatrixColorFilter(ColorMatrix(floatArrayOf(k, 0f, 0f, 0f, lift, 0f, k, 0f, 0f, lift, 0f, 0f, k, 0f, lift, 0f, 0f, 0f, 1f, 0f)))
    val shines = RenderEffect.createBlendModeEffect(under, RenderEffect.createColorFilterEffect(bright, soft), BlendMode.SCREEN)
    return RenderEffect.createChainEffect(paint, shines)
  }

  /** How soft the glow is, as a share of the picture's short side. */
  const val GLOW_SIZE = 0.03f

  // ---------------------------------------------------------------- saved photos

  private const val PHOTO_VERTEX = """#version 300 es
      in vec2 aCorner;
      out vec2 vAt;
      void main() {
        gl_Position = vec4(aCorner, 0.0, 1.0);
        vAt = aCorner * 0.5 + 0.5;
      }
  """

  /** Row 0 of a photo is its top, in the texture and in what is read back, so y goes down everywhere here. */
  private const val PHOTO_FRAGMENT = """#version 300 es
      precision highp float;
      uniform sampler2D uPicture;
      uniform sampler2D uSoft;
      uniform vec2 uOut; // the first row drawn now and how many, as shares of the photo
      uniform vec2 uIn;  // the same for the part in uPicture
      in vec2 vAt;
      out vec4 result;
      $CORE
      vec3 take(vec2 q) { return texture(uPicture, vec2(q.x, (q.y - uIn.x) / uIn.y)).rgb; }
      void main() {
        vec2 q = vec2(vAt.x, uOut.x + vAt.y * uOut.y);
        vec2 m = fxMove(q);
        vec3 c = take(m);
        float off = fxSplit();
        if (off > 0.0) {
          c.r = take(vec2(min(m.x + off, 1.0), m.y)).r;
          c.b = take(vec2(max(m.x - off, 0.0), m.y)).b;
        }
        if (uFxC.z > 0.0) c = fxGlow(c, texture(uSoft, m).rgb);
        result = vec4(fxPaint(c, q), 1.0);
      }
  """

  /** Saves a copy of a photo with the effect and returns its address. */
  fun photo(context: Context, uri: String, values: FloatArray, quality: Int): String {
    val fx = of(values) ?: return uri
    val picture = Pictures.load(uri)
    val out = try {
      draw(picture, fx, photoTime())
    } finally {
      picture.recycle()
    }
    return Pictures.save(context, out, quality, uri).also { out.recycle() }
  }

  /** The photo goes through the GPU in strips, because a 50MP one does not fit at once. */
  private fun draw(picture: Bitmap, fx: FloatArray, time: Float): Bitmap {
    val w = picture.width
    val h = picture.height
    val display = EGL14.eglGetDisplay(EGL14.EGL_DEFAULT_DISPLAY)
    val version = IntArray(2)
    check(EGL14.eglInitialize(display, version, 0, version, 1)) { "No EGL" }
    val configs = arrayOfNulls<EGLConfig>(1)
    val count = IntArray(1)
    EGL14.eglChooseConfig(display, intArrayOf(EGL14.EGL_RENDERABLE_TYPE, EGL14.EGL_OPENGL_ES2_BIT, EGL14.EGL_SURFACE_TYPE, EGL14.EGL_PBUFFER_BIT, EGL14.EGL_NONE), 0, configs, 0, 1, count, 0)
    val gl = EGL14.eglCreateContext(display, configs[0], EGL14.EGL_NO_CONTEXT, intArrayOf(EGL14.EGL_CONTEXT_CLIENT_VERSION, 3, EGL14.EGL_NONE), 0)
    check(gl != EGL14.EGL_NO_CONTEXT) { "No OpenGL ES 3" }
    val surface = EGL14.eglCreatePbufferSurface(display, configs[0], intArrayOf(EGL14.EGL_WIDTH, 1, EGL14.EGL_HEIGHT, 1, EGL14.EGL_NONE), 0)
    var out: Bitmap? = null
    try {
      check(EGL14.eglMakeCurrent(display, surface, surface, gl)) { "OpenGL did not start" }
      val most = IntArray(1)
      GLES20.glGetIntegerv(GLES20.GL_MAX_TEXTURE_SIZE, most, 0)
      check(w <= most[0]) { "The photo is too wide for this phone's GPU" }

      val program = link(PHOTO_VERTEX, PHOTO_FRAGMENT)
      GLES20.glUseProgram(program)
      fun place(name: String) = GLES20.glGetUniformLocation(program, name)
      GLES20.glUniform4fv(place("uFxA"), 1, fx, 0)
      GLES20.glUniform4fv(place("uFxB"), 1, fx, 4)
      GLES20.glUniform4fv(place("uFxC"), 1, fx, 8)
      GLES20.glUniform2f(place("uArea"), w.toFloat(), h.toFloat())
      GLES20.glUniform1f(place("uTime"), time)
      GLES20.glUniform1i(place("uPicture"), 0)
      GLES20.glUniform1i(place("uSoft"), 1)
      val quad = ByteBuffer.allocateDirect(32).order(ByteOrder.nativeOrder()).asFloatBuffer()
        .apply { put(floatArrayOf(-1f, -1f, 1f, -1f, -1f, 1f, 1f, 1f)).position(0) }
      val corner = GLES20.glGetAttribLocation(program, "aCorner")
      GLES20.glEnableVertexAttribArray(corner)
      GLES20.glVertexAttribPointer(corner, 2, GLES20.GL_FLOAT, false, 0, quad)

      val textures = IntArray(3)
      GLES20.glGenTextures(3, textures, 0)
      if (fx[GLOW] > 0f) {
        GLES20.glActiveTexture(GLES20.GL_TEXTURE1)
        upload(textures[1], soften(picture))
      }
      GLES20.glActiveTexture(GLES20.GL_TEXTURE2)
      GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, textures[2])
      GLES20.glTexImage2D(GLES20.GL_TEXTURE_2D, 0, GLES20.GL_RGBA, w, minOf(STRIP, h), 0, GLES20.GL_RGBA, GLES20.GL_UNSIGNED_BYTE, null)
      val frame = IntArray(1)
      GLES20.glGenFramebuffers(1, frame, 0)
      GLES20.glBindFramebuffer(GLES20.GL_FRAMEBUFFER, frame[0])
      GLES20.glFramebufferTexture2D(GLES20.GL_FRAMEBUFFER, GLES20.GL_COLOR_ATTACHMENT0, GLES20.GL_TEXTURE_2D, textures[2], 0)
      check(GLES20.glCheckFramebufferStatus(GLES20.GL_FRAMEBUFFER) == GLES20.GL_FRAMEBUFFER_COMPLETE) { "No room for the photo" }

      val done = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888).also { out = it }
      val canvas = Canvas(done)
      val reach = ceil(h * 0.012).toInt() + 2 // the shake moves the picture up or down by less than this
      val pixels = ByteBuffer.allocateDirect(w * minOf(STRIP, h) * 4).order(ByteOrder.nativeOrder())
      GLES20.glActiveTexture(GLES20.GL_TEXTURE0)
      var top = 0
      while (top < h) {
        val rows = minOf(STRIP, h - top)
        val from = maxOf(0, top - reach)
        val to = minOf(h, top + rows + reach)
        upload(textures[0], Bitmap.createBitmap(picture, 0, from, w, to - from))
        GLES20.glUniform2f(place("uOut"), top.toFloat() / h, rows.toFloat() / h)
        GLES20.glUniform2f(place("uIn"), from.toFloat() / h, (to - from).toFloat() / h)
        GLES20.glViewport(0, 0, w, rows)
        GLES20.glDrawArrays(GLES20.GL_TRIANGLE_STRIP, 0, 4)
        pixels.clear()
        GLES20.glReadPixels(0, 0, w, rows, GLES20.GL_RGBA, GLES20.GL_UNSIGNED_BYTE, pixels)
        val error = GLES20.glGetError()
        check(error == GLES20.GL_NO_ERROR) { "OpenGL error $error" }
        pixels.position(0)
        val strip = Bitmap.createBitmap(w, rows, Bitmap.Config.ARGB_8888)
        strip.copyPixelsFromBuffer(pixels)
        canvas.drawBitmap(strip, 0f, top.toFloat(), null)
        strip.recycle()
        top += rows
      }
      return done
    } catch (e: Exception) {
      out?.recycle()
      throw LookFailedException("Could not add the effect", e)
    } finally {
      EGL14.eglMakeCurrent(display, EGL14.EGL_NO_SURFACE, EGL14.EGL_NO_SURFACE, EGL14.EGL_NO_CONTEXT)
      EGL14.eglDestroySurface(display, surface)
      EGL14.eglDestroyContext(display, gl) // its textures and shaders go with it
      EGL14.eglReleaseThread()
    }
  }

  private const val STRIP = 512

  private fun upload(texture: Int, picture: Bitmap) {
    GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, texture)
    for (side in intArrayOf(GLES20.GL_TEXTURE_MIN_FILTER, GLES20.GL_TEXTURE_MAG_FILTER)) GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, side, GLES20.GL_LINEAR)
    for (side in intArrayOf(GLES20.GL_TEXTURE_WRAP_S, GLES20.GL_TEXTURE_WRAP_T)) GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, side, GLES20.GL_CLAMP_TO_EDGE)
    GLUtils.texImage2D(GLES20.GL_TEXTURE_2D, 0, picture, 0)
    picture.recycle()
  }

  /** A small, blurred copy for the glow. */
  private fun soften(picture: Bitmap): Bitmap {
    val scale = 360f / minOf(picture.width, picture.height)
    val small = Bitmap.createScaledBitmap(picture, (picture.width * scale).roundToInt(), (picture.height * scale).roundToInt(), true)
    val mat = Mat()
    Utils.bitmapToMat(small, mat)
    // Android's blur radius is about 1.7 times the spread that OpenCV wants.
    Imgproc.GaussianBlur(mat, mat, org.opencv.core.Size(0.0, 0.0), GLOW_SIZE * 360 / 1.73)
    val soft = Bitmap.createBitmap(mat.width(), mat.height(), Bitmap.Config.ARGB_8888)
    Utils.matToBitmap(mat, soft)
    mat.release()
    if (small !== picture) small.recycle()
    return soft
  }

  private fun link(vertex: String, fragment: String): Int {
    val id = GLES20.glCreateProgram()
    val ok = IntArray(1)
    for ((kind, source) in listOf(GLES20.GL_VERTEX_SHADER to vertex, GLES20.GL_FRAGMENT_SHADER to fragment)) {
      val shader = GLES20.glCreateShader(kind)
      GLES20.glShaderSource(shader, source)
      GLES20.glCompileShader(shader)
      GLES20.glGetShaderiv(shader, GLES20.GL_COMPILE_STATUS, ok, 0)
      check(ok[0] != 0) { "Shader failed: ${GLES20.glGetShaderInfoLog(shader)}" }
      GLES20.glAttachShader(id, shader)
    }
    GLES20.glLinkProgram(id)
    GLES20.glGetProgramiv(id, GLES20.GL_LINK_STATUS, ok, 0)
    check(ok[0] != 0) { "Shader link failed: ${GLES20.glGetProgramInfoLog(id)}" }
    return id
  }
}

/** The same effects for videos that are changed after recording (Slow Motion and Time Lapse). */
@OptIn(UnstableApi::class)
class FxVideo(private val fx: FloatArray, private val rotation: Int) : GlEffect {
  override fun toGlShaderProgram(context: Context, useHdr: Boolean): GlShaderProgram = Program(fx, rotation % 180 != 0)

  /** `side`: the frames lie on their side, so "across" and "down" change places. */
  private class Program(private val fx: FloatArray, private val side: Boolean) : BaseGlShaderProgram(false, 1) {
    private val program = GlProgram(VERTEX, FRAGMENT).apply {
      setBufferAttribute("aFramePosition", GlUtil.getNormalizedCoordinateBounds(), GlUtil.HOMOGENEOUS_COORDINATE_VECTOR_SIZE)
    }
    private var width = 1f
    private var height = 1f

    override fun configure(inputWidth: Int, inputHeight: Int): Size {
      width = inputWidth.toFloat()
      height = inputHeight.toFloat()
      return Size(inputWidth, inputHeight)
    }

    override fun drawFrame(inputTexId: Int, presentationTimeUs: Long) {
      program.use()
      program.setSamplerTexIdUniform("uTexSampler", inputTexId, 0)
      program.setFloatsUniform("uFxA", fx.copyOfRange(0, 4))
      program.setFloatsUniform("uFxB", fx.copyOfRange(4, 8))
      program.setFloatsUniform("uFxC", fx.copyOfRange(8, 12))
      program.setFloatsUniform("uArea", if (side) floatArrayOf(height, width) else floatArrayOf(width, height))
      program.setFloatUniform("uTime", Fx.time(presentationTimeUs * 1000))
      program.setFloatUniform("uSide", if (side) 1f else 0f)
      program.bindAttributesAndUniforms()
      GLES20.glDrawArrays(GLES20.GL_TRIANGLE_STRIP, 0, 4)
    }

    override fun release() {
      super.release()
      program.delete()
    }
  }

  private companion object {
    const val VERTEX = """
      attribute vec4 aFramePosition;
      varying vec2 vTexCoords;
      void main() {
        gl_Position = aFramePosition;
        vTexCoords = aFramePosition.xy * 0.5 + 0.5;
      }
    """

    const val FRAGMENT = """
      precision highp float;
      uniform sampler2D uTexSampler;
      uniform float uSide;
      varying vec2 vTexCoords;
      ${Fx.CORE}
      vec3 take(vec2 q) {
        vec2 at = uSide > 0.5 ? q.yx : vec2(q.x, 1.0 - q.y);
        return texture2D(uTexSampler, at).rgb;
      }
      void main() {
        vec2 q = uSide > 0.5 ? vTexCoords.yx : vec2(vTexCoords.x, 1.0 - vTexCoords.y);
        vec2 m = fxMove(q);
        vec3 c = take(m);
        float off = fxSplit();
        if (off > 0.0) {
          c.r = take(vec2(min(m.x + off, 1.0), m.y)).r;
          c.b = take(vec2(max(m.x - off, 0.0), m.y)).b;
        }
        if (uFxC.z > 0.0) {
          vec2 r = vec2(min(uArea.x, uArea.y)) / uArea * 0.039;
          vec3 soft = vec3(0.0);
          for (int i = 0; i < 40; i++) {
            float a = float(i) * 2.39996;
            soft += take(m + vec2(cos(a), sin(a)) * sqrt((float(i) + 0.5) / 40.0) * r);
          }
          c = fxGlow(c, soft / 40.0);
        }
        gl_FragColor = vec4(fxPaint(c, q), 1.0);
      }
    """
  }
}
