package expo.modules.cameralooks

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Typeface
import androidx.annotation.OptIn
import androidx.media3.common.util.GlProgram
import androidx.media3.common.util.GlUtil
import androidx.media3.common.util.Size
import androidx.media3.common.util.UnstableApi
import androidx.media3.effect.BaseGlShaderProgram
import androidx.media3.effect.GlEffect
import androidx.media3.effect.GlShaderProgram
import android.opengl.GLES20
import kotlin.math.ceil
import kotlin.math.roundToInt

/**
 * The watermark, at the bottom left of the saved file. It is not drawn on the camera screen.
 * The text the app sends is "<style>\n<text>". Styles: Mark, Mark + Text, Text, Signature.
 * Older text without a style line is drawn as Text.
 */
object Stamp {
  // Shares of the picture's short side.
  private const val TEXT = 0.026f
  private const val LEFT = 0.039f
  private const val BOTTOM = 0.03f
  // As plain numbers, so the unit tests can load this without Android.
  private const val INK = 0xD7FFFFFF.toInt()
  private const val SHADE = 0x5A000000

  /** The watermark on a clear background, for a picture whose short side has this many points. */
  fun draw(message: String, short: Int): Bitmap {
    val split = message.indexOf('\n')
    val style = if (split >= 0) message.substring(0, split) else "Text"
    val text = if (split >= 0) message.substring(split + 1).trim() else message.trim()
    val size = short * TEXT
    val room = short * (1 - 2 * LEFT)
    return when (style) {
      "Mark" -> mark(size * 1.6f)
      "Mark + Text" -> markAndText(text, size, room)
      "Signature" -> signature(text, size * 1.5f, room)
      else -> words(text, size, room)
    }
  }

  private fun paint(size: Float, face: Typeface, spacing: Float = 0f) = Paint(Paint.ANTI_ALIAS_FLAG).apply {
    color = INK
    typeface = face
    textSize = size
    letterSpacing = spacing
    setShadowLayer(size * 0.25f, 0f, size * 0.04f, SHADE)
  }

  private fun fit(paint: Paint, text: String, room: Float) {
    val wide = paint.measureText(text)
    if (wide > room) paint.textSize *= room / wide
  }

  /** The app's logo: a thin lens ring with a small dot, like an aperture. */
  private fun drawMark(canvas: Canvas, cx: Float, cy: Float, d: Float) {
    val ring = Paint(Paint.ANTI_ALIAS_FLAG).apply {
      color = INK
      style = Paint.Style.STROKE
      strokeWidth = d * 0.09f
      setShadowLayer(d * 0.12f, 0f, 0f, SHADE)
    }
    canvas.drawCircle(cx, cy, d / 2 - ring.strokeWidth, ring)
    val dot = Paint(ring).apply { style = Paint.Style.FILL }
    canvas.drawCircle(cx, cy, d * 0.17f, dot)
    // A small glint at the top right, so it reads as a lens.
    canvas.drawCircle(cx + d * 0.2f, cy - d * 0.2f, d * 0.05f, dot)
  }

  private fun mark(d: Float): Bitmap {
    val pad = d * 0.15f
    val side = ceil(d + 2 * pad).toInt().coerceAtLeast(1)
    return Bitmap.createBitmap(side, side, Bitmap.Config.ARGB_8888).also { drawMark(Canvas(it), side / 2f, side / 2f, d) }
  }

  private fun markAndText(text: String, size: Float, room: Float): Bitmap {
    if (text.isEmpty()) return mark(size * 1.6f)
    val p = paint(size, Typeface.create("sans-serif-medium", Typeface.NORMAL), 0.04f)
    val d = size * 1.35f
    val gap = size * 0.55f
    fit(p, text, room - d - gap)
    val pad = p.textSize * 0.3f
    val lines = p.fontMetrics
    val height = maxOf(lines.descent - lines.ascent, d) + 2 * pad
    val width = d + gap + p.measureText(text) + 2 * pad
    val out = Bitmap.createBitmap(ceil(width).toInt().coerceAtLeast(1), ceil(height).toInt().coerceAtLeast(1), Bitmap.Config.ARGB_8888)
    val c = Canvas(out)
    val mid = height / 2
    drawMark(c, pad + d / 2, mid, d)
    c.drawText(text, pad + d + gap, mid - (lines.ascent + lines.descent) / 2, p)
    return out
  }

  private fun words(text: String, size: Float, room: Float): Bitmap {
    val p = paint(size, Typeface.create("sans-serif-light", Typeface.NORMAL), 0.08f)
    fit(p, text, room)
    return single(text, p)
  }

  /** A handwritten font. Some phones point "cursive" at the normal font, so the file is read directly when it is there. */
  private val script: Typeface by lazy {
    val file = java.io.File("/system/fonts/DancingScript-Regular.ttf")
    runCatching { if (file.exists()) Typeface.createFromFile(file) else null }.getOrNull()
      ?: Typeface.create(Typeface.SERIF, Typeface.ITALIC)
  }

  /** Handwritten look with a thin stroke under it. */
  private fun signature(text: String, size: Float, room: Float): Bitmap {
    val p = paint(size, script)
    fit(p, text, room)
    val pad = p.textSize * 0.3f
    val lines = p.fontMetrics
    val wide = p.measureText(text)
    val width = wide + 2 * pad
    val height = lines.descent - lines.ascent + p.textSize * 0.35f + 2 * pad
    val out = Bitmap.createBitmap(ceil(width).toInt().coerceAtLeast(1), ceil(height).toInt().coerceAtLeast(1), Bitmap.Config.ARGB_8888)
    val c = Canvas(out)
    val base = pad - lines.ascent
    c.drawText(text, pad, base, p)
    val line = Paint(Paint.ANTI_ALIAS_FLAG).apply {
      color = INK
      style = Paint.Style.STROKE
      strokeWidth = p.textSize * 0.045f
      strokeCap = Paint.Cap.ROUND
      setShadowLayer(p.textSize * 0.1f, 0f, 0f, SHADE)
    }
    val y = base + lines.descent * 0.9f
    val path = android.graphics.Path().apply {
      moveTo(pad + wide * 0.08f, y + p.textSize * 0.08f)
      quadTo(pad + wide * 0.55f, y - p.textSize * 0.06f, pad + wide, y + p.textSize * 0.02f)
    }
    c.drawPath(path, line)
    return out
  }

  private fun single(text: String, p: Paint): Bitmap {
    val pad = p.textSize * 0.3f
    val lines = p.fontMetrics
    val width = ceil(p.measureText(text) + 2 * pad).toInt().coerceAtLeast(1)
    val height = ceil(lines.descent - lines.ascent + 2 * pad).toInt().coerceAtLeast(1)
    return Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888).also { Canvas(it).drawText(text, pad, pad - lines.ascent, p) }
  }

  /** Saves a copy of an upright photo with the text on it. */
  fun photo(context: Context, uri: String, text: String, quality: Int): String {
    val loaded = Pictures.load(uri, BitmapFactory.Options().apply { inMutable = true })
    val picture = if (loaded.isMutable) loaded else loaded.copy(Bitmap.Config.ARGB_8888, true).also { loaded.recycle() }
    try {
      val short = minOf(picture.width, picture.height)
      val mark = draw(text, short)
      val at = spot(picture.width, picture.height, 0, mark.width, mark.height)
      Canvas(picture).drawBitmap(mark, at.x.toFloat(), (picture.height - at.y - at.height).toFloat(), null)
      mark.recycle()
      return Pictures.save(context, picture, quality, uri)
    } finally {
      picture.recycle()
    }
  }

  /** Where the text goes on a video frame, counted from the bottom left as OpenGL does, and how the text is turned there. */
  class Spot(val x: Int, val y: Int, val width: Int, val height: Int, val turn: FloatArray)

  /** `turned` is how far a player turns the frame clockwise. The text has to be upright after that. */
  fun spot(width: Int, height: Int, turned: Int, markWidth: Int, markHeight: Int): Spot {
    val short = minOf(width, height)
    val left = (short * LEFT).roundToInt()
    val bottom = (short * BOTTOM).roundToInt()
    return when (turned) {
      90 -> Spot(width - bottom - markHeight, left, markHeight, markWidth, matrix(0f, 1f, 1f, 0f, 0f, 0f))
      180 -> Spot(width - left - markWidth, height - bottom - markHeight, markWidth, markHeight, matrix(-1f, 0f, 0f, 1f, 1f, 0f))
      270 -> Spot(bottom, height - left - markWidth, markHeight, markWidth, matrix(0f, -1f, -1f, 0f, 1f, 1f))
      else -> Spot(left, bottom, markWidth, markHeight, matrix(1f, 0f, 0f, -1f, 0f, 1f))
    }
  }

  /** From a place on the spot to a place on the text picture, whose first row is the top one. */
  private fun matrix(ux: Float, vx: Float, uy: Float, vy: Float, u: Float, v: Float) =
    floatArrayOf(ux, vx, 0f, 0f, uy, vy, 0f, 0f, 0f, 0f, 1f, 0f, u, v, 0f, 1f)
}

/** Puts the text on a video that was recorded without it. The decoder has already turned the pictures upright here. */
@OptIn(UnstableApi::class)
class StampVideo(private val text: String) : GlEffect {
  override fun toGlShaderProgram(context: Context, useHdr: Boolean): GlShaderProgram = Program(text)

  private class Program(private val text: String) : BaseGlShaderProgram(false, 1) {
    private val program = GlProgram(VERTEX, FRAGMENT).apply {
      setBufferAttribute("aFramePosition", GlUtil.getNormalizedCoordinateBounds(), GlUtil.HOMOGENEOUS_COORDINATE_VECTOR_SIZE)
    }
    private var mark = 0

    override fun configure(inputWidth: Int, inputHeight: Int): Size {
      if (mark != 0) GlUtil.deleteTexture(mark)
      val picture = Stamp.draw(text, minOf(inputWidth, inputHeight))
      mark = GlUtil.createTexture(picture)
      val at = Stamp.spot(inputWidth, inputHeight, 0, picture.width, picture.height)
      picture.recycle()
      val w = inputWidth.toFloat()
      val h = inputHeight.toFloat()
      program.setFloatsUniform("uSpot", floatArrayOf(at.x / w, at.y / h, at.width / w, at.height / h))
      program.setFloatsUniform("uTurn", at.turn)
      return Size(inputWidth, inputHeight)
    }

    override fun drawFrame(inputTexId: Int, presentationTimeUs: Long) {
      program.use()
      program.setSamplerTexIdUniform("uTexSampler", inputTexId, 0)
      program.setSamplerTexIdUniform("uMark", mark, 1)
      program.bindAttributesAndUniforms()
      GLES20.glDrawArrays(GLES20.GL_TRIANGLE_STRIP, 0, 4)
    }

    override fun release() {
      super.release()
      program.delete()
      if (mark != 0) GlUtil.deleteTexture(mark)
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
      uniform sampler2D uMark;
      uniform vec4 uSpot;
      uniform mat4 uTurn;
      varying vec2 vTexCoords;
      void main() {
        vec4 c = texture2D(uTexSampler, vTexCoords);
        vec2 at = (vTexCoords - uSpot.xy) / uSpot.zw;
        vec4 mark = texture2D(uMark, (uTurn * vec4(at, 0.0, 1.0)).xy);
        float inside = step(0.0, at.x) * step(at.x, 1.0) * step(0.0, at.y) * step(at.y, 1.0);
        gl_FragColor = vec4(c.rgb * (1.0 - mark.a * inside) + mark.rgb * inside, c.a);
      }
    """
  }
}
