package expo.modules.cameralooks

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapShader
import android.graphics.BlurMaskFilter
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.graphics.PointF
import android.graphics.PorterDuff
import android.graphics.PorterDuffXfermode
import android.graphics.RadialGradient
import android.graphics.RenderEffect
import android.graphics.RuntimeShader
import android.graphics.Shader
import androidx.annotation.RequiresApi
import kotlin.math.atan2
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min

/**
 * The makeup that is on, as sent from JS:
 * lip red, green, blue (0 to 1), lip amount (0 to 1), lip finish (0 matte, 1 satin, 2 gloss),
 * blush red, green, blue, blush amount, blush style (0 round, 1 sweep, 2 sun-kissed).
 */
class MakeupLook(private val values: FloatArray) {
  private fun at(i: Int) = values.getOrElse(i) { 0f }
  val lip = floatArrayOf(at(0), at(1), at(2))
  val lipAmount = at(3).coerceIn(0f, 1f)
  val lipFinish = at(4).toInt()
  val blush = floatArrayOf(at(5), at(6), at(7))
  val blushAmount = at(8).coerceIn(0f, 1f)
  val blushStyle = at(9).toInt()
  val any get() = lipAmount > 0f || blushAmount > 0f

  /** Amount, how matte and how glossy, for the paint rule. */
  val lipSet get() = floatArrayOf(lipAmount, if (lipFinish == 0) 1f else 0f, if (lipFinish == 2) 1f else 0f)
}

/**
 * Makeup on faces. One small "map" picture says where the makeup goes: its red is the lips, its green the blush.
 * The live photo preview, the video engine and saved photos all read that map and use the same paint rule, so the
 * three look the same. The map is made from the 468 face points, so it follows every face.
 */
object Makeup {
  fun of(values: FloatArray?): MakeupLook? = values?.let { MakeupLook(it) }?.takeIf { it.any }

  private val LIPS_OUTER = intArrayOf(61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291, 375, 321, 405, 314, 17, 84, 181, 91, 146)
  private val LIPS_INNER = intArrayOf(78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308, 324, 318, 402, 317, 14, 87, 178, 88, 95)

  private const val LIP_EDGE = 0.012f      // softness of the lip edge, as a share of the face width
  private const val BLUSH_ROUND = 0.17f    // sizes as shares of the face width
  private const val BLUSH_SWEEP_LONG = 0.25f
  private const val BLUSH_SWEEP_SHORT = 0.115f
  private const val BLUSH_SUN = 0.15f
  private const val BLUSH_NOSE_LONG = 0.2f
  private const val BLUSH_NOSE_SHORT = 0.075f

  private fun faceWidth(p: Array<PointF>) = hypot(p[454].x - p[234].x, p[454].y - p[234].y)

  /**
   * The map for a part of the picture: `width` x `height` pixels that show the part starting at (left, top), each
   * map pixel being 1 / scale picture pixels. Lips are red, blush is green; where both meet, both are kept.
   */
  fun map(faces: List<Array<PointF>>, look: MakeupLook, width: Int, height: Int, scale: Float, left: Float = 0f, top: Float = 0f): Bitmap {
    val map = Bitmap.createBitmap(max(1, width), max(1, height), Bitmap.Config.ARGB_8888)
    val canvas = Canvas(map)
    val add = PorterDuffXfermode(PorterDuff.Mode.ADD)
    fun x(p: PointF) = (p.x - left) * scale
    fun y(p: PointF) = (p.y - top) * scale

    for (p in faces) {
      val fw = faceWidth(p) * scale
      if (fw < 4f) continue

      if (look.lipAmount > 0f) {
        val lips = Path().apply {
          fillType = Path.FillType.EVEN_ODD // the open mouth stays free, so teeth get no colour
          for (ring in arrayOf(LIPS_OUTER, LIPS_INNER)) {
            ring.forEachIndexed { i, index -> if (i == 0) moveTo(x(p[index]), y(p[index])) else lineTo(x(p[index]), y(p[index])) }
            close()
          }
        }
        val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
          color = Color.RED
          xfermode = add
          val edge = fw * LIP_EDGE
          if (edge >= 0.6f) maskFilter = BlurMaskFilter(edge, BlurMaskFilter.Blur.NORMAL)
        }
        canvas.drawPath(lips, paint)
      }

      if (look.blushAmount > 0f) {
        // Along the face from ear to ear, in degrees, so the blush turns with a tilted head.
        val tilt = Math.toDegrees(atan2((p[454].y - p[234].y).toDouble(), (p[454].x - p[234].x).toDouble())).toFloat()
        fun spot(cx: Float, cy: Float, long: Float, short: Float, turn: Float, strength: Float) {
          val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            xfermode = add
            shader = RadialGradient(0f, 0f, 1f,
              intArrayOf(Color.argb((255 * strength).toInt(), 0, 255, 0), Color.argb((150 * strength).toInt(), 0, 255, 0), Color.argb(0, 0, 255, 0)),
              floatArrayOf(0f, 0.5f, 1f), Shader.TileMode.CLAMP)
          }
          canvas.save()
          canvas.translate(cx, cy)
          canvas.rotate(turn)
          canvas.scale(long, short)
          canvas.drawCircle(0f, 0f, 1f, paint)
          canvas.restore()
        }
        // The middle of each cheek, and the temple it sweeps toward.
        for ((a, b, temple) in listOf(Triple(50, 205, 127), Triple(280, 425, 356))) {
          val cx = (x(p[a]) + x(p[b])) / 2f
          val cy = (y(p[a]) + y(p[b])) / 2f
          when (look.blushStyle) {
            1 -> {
              val dx = x(p[temple]) - cx
              val dy = y(p[temple]) - cy
              val d = max(1f, hypot(dx, dy))
              val turn = Math.toDegrees(atan2(dy.toDouble(), dx.toDouble())).toFloat()
              spot(cx + dx / d * fw * 0.04f, cy + dy / d * fw * 0.04f, fw * BLUSH_SWEEP_LONG, fw * BLUSH_SWEEP_SHORT, turn, 1f)
            }
            2 -> spot(cx, cy, fw * BLUSH_SUN, fw * BLUSH_SUN, 0f, 0.85f)
            else -> spot(cx, cy, fw * BLUSH_ROUND, fw * BLUSH_ROUND, 0f, 1f)
          }
        }
        // Sun-kissed also runs over the nose.
        if (look.blushStyle == 2) spot(x(p[197]), y(p[197]), fw * BLUSH_NOSE_LONG, fw * BLUSH_NOSE_SHORT, tilt, 0.6f)
      }
    }
    return map
  }

  /**
   * The paint rule, in words both OpenGL and Android's own shaders read. `m` is the map: x for lips, y for blush.
   * Lips take the lipstick colour but keep their own light and dark, so lines and shape stay. Matte evens the light
   * out a little; gloss adds shine where the lip is already bright. Blush mixes softly with the skin.
   */
  const val PAINT = """
    vec3 makeupPaint(vec3 rgb, vec2 m, vec3 lip, vec3 lipSet, vec3 blush, float blushAmount) {
      float lum = dot(rgb, vec3(0.299, 0.587, 0.114));
      float even = mix(lum, 0.5, lipSet.y * 0.35);
      vec3 lips = lip * (0.15 + 1.3 * even) + lipSet.z * smoothstep(0.5, 0.9, lum) * 0.35;
      rgb = mix(rgb, clamp(lips, 0.0, 1.0), clamp(m.x * lipSet.x, 0.0, 1.0));
      float skin = dot(rgb, vec3(0.299, 0.587, 0.114));
      rgb = mix(rgb, clamp(blush * (0.2 + 1.2 * skin), 0.0, 1.0), clamp(m.y * blushAmount * 0.55, 0.0, 1.0));
      return rgb;
    }
  """

  /** The same rule for one pixel of a saved photo. `rgb` is changed in place; all values 0 to 1. */
  private fun paint(rgb: FloatArray, lipsHere: Float, blushHere: Float, look: MakeupLook, set: FloatArray) {
    fun lum() = rgb[0] * 0.299f + rgb[1] * 0.587f + rgb[2] * 0.114f
    val a = (lipsHere * set[0]).coerceIn(0f, 1f)
    if (a > 0f) {
      val l = lum()
      val even = l + (0.5f - l) * set[1] * 0.35f
      val t = ((l - 0.5f) / 0.4f).coerceIn(0f, 1f)
      val shine = set[2] * (t * t * (3f - 2f * t)) * 0.35f
      for (i in 0..2) rgb[i] += ((look.lip[i] * (0.15f + 1.3f * even) + shine).coerceIn(0f, 1f) - rgb[i]) * a
    }
    val b = (blushHere * look.blushAmount * 0.55f).coerceIn(0f, 1f)
    if (b > 0f) {
      val skin = lum()
      for (i in 0..2) rgb[i] += ((look.blush[i] * (0.2f + 1.2f * skin)).coerceIn(0f, 1f) - rgb[i]) * b
    }
  }

  private const val SHADER = """
    uniform shader content;
    uniform shader map;
    uniform vec3 lip;
    uniform vec3 lipSet;
    uniform vec3 blush;
    uniform float blushAmount;
    $PAINT
    half4 main(float2 p) {
      vec4 c = content.eval(p);
      vec4 m = map.eval(p);
      return half4(makeupPaint(c.rgb, m.xy, lip, lipSet, blush, blushAmount), c.a);
    }
  """

  /** For the live photo preview. `map` shows the whole view, each of its pixels being 1 / scale view pixels. */
  @RequiresApi(33)
  fun liveEffect(map: Bitmap, scale: Float, look: MakeupLook): RenderEffect {
    val where = BitmapShader(map, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP).apply {
      filterMode = BitmapShader.FILTER_MODE_LINEAR
      setLocalMatrix(android.graphics.Matrix().apply { setScale(1f / scale, 1f / scale) })
    }
    val shader = RuntimeShader(SHADER)
    shader.setInputShader("map", where)
    shader.setFloatUniform("lip", look.lip)
    shader.setFloatUniform("lipSet", look.lipSet)
    shader.setFloatUniform("blush", look.blush)
    shader.setFloatUniform("blushAmount", look.blushAmount)
    return RenderEffect.createRuntimeShaderEffect(shader, "content")
  }

  /** Saves a copy of a photo with the makeup on. With no face found, gives back the same address. */
  fun paintPhoto(context: Context, uri: String, look: MakeupLook, quality: Int): String {
    if (!look.any) return uri
    val loaded = Pictures.load(uri)
    // Faces are found on a small copy: faster, and plenty for 468 points.
    val scale = min(1f, 720f / max(loaded.width, loaded.height))
    val small = Bitmap.createScaledBitmap(loaded, (loaded.width * scale).toInt(), (loaded.height * scale).toInt(), true)
    val found = FaceShape.detect(small)
    if (small !== loaded) small.recycle()
    if (found == null) {
      loaded.recycle()
      return uri
    }
    found.forEach { face -> face.forEach { it.set(it.x / scale, it.y / scale) } }
    val picture = if (loaded.isMutable) loaded else loaded.copy(Bitmap.Config.ARGB_8888, true).also { loaded.recycle() }
    val set = look.lipSet
    val rgb = FloatArray(3)

    // Each face on its own, and only the part around it: the rest of the photo is not touched.
    for (face in found) {
      val margin = faceWidth(face) * 0.3f
      val left = max(0f, face.minOf { it.x } - margin).toInt()
      val top = max(0f, face.minOf { it.y } - margin).toInt()
      val right = min(picture.width.toFloat(), face.maxOf { it.x } + margin).toInt()
      val bottom = min(picture.height.toFloat(), face.maxOf { it.y } + margin).toInt()
      val w = right - left
      val h = bottom - top
      if (w <= 1 || h <= 1) continue
      // The map is drawn at up to 1024 pixels and stretched: soft edges need no more, and it saves memory.
      val fit = min(1f, 1024f / max(w, h))
      val tiny = map(listOf(face), look, (w * fit).toInt(), (h * fit).toInt(), fit, left.toFloat(), top.toFloat())
      val where = Bitmap.createScaledBitmap(tiny, w, h, true)
      if (where !== tiny) tiny.recycle()

      val rows = 128
      val pixels = IntArray(w * rows)
      val marks = IntArray(w * rows)
      var y = 0
      while (y < h) {
        val n = min(rows, h - y)
        picture.getPixels(pixels, 0, w, left, top + y, w, n)
        where.getPixels(marks, 0, w, 0, y, w, n)
        for (i in 0 until w * n) {
          val m = marks[i]
          val alpha = m ushr 24
          if (alpha == 0) continue
          // getPixels gives colours divided by their alpha; times alpha is how much makeup is here.
          val lipsHere = ((m shr 16) and 255) * alpha / 65025f
          val blushHere = ((m shr 8) and 255) * alpha / 65025f
          val c = pixels[i]
          rgb[0] = ((c shr 16) and 255) / 255f
          rgb[1] = ((c shr 8) and 255) / 255f
          rgb[2] = (c and 255) / 255f
          paint(rgb, lipsHere, blushHere, look, set)
          pixels[i] = (c and 0xFF000000.toInt()) or ((rgb[0] * 255f + 0.5f).toInt() shl 16) or ((rgb[1] * 255f + 0.5f).toInt() shl 8) or (rgb[2] * 255f + 0.5f).toInt()
        }
        picture.setPixels(pixels, 0, w, left, top + y, w, n)
        y += n
      }
      where.recycle()
    }
    return Pictures.save(context, picture, quality, uri).also { picture.recycle() }
  }
}
