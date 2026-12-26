package expo.modules.cameralooks

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.graphics.PointF
import android.graphics.RectF
import android.view.View
import kotlin.math.abs

/** Drawn over the live picture: page edges, found codes, the panorama strip and pictures made while shooting. */
class GuideView(context: Context) : View(context) {
  private val density = resources.displayMetrics.density
  private val accent = Color.rgb(255, 149, 0)
  private val line = Paint(Paint.ANTI_ALIAS_FLAG).apply {
    color = accent
    style = Paint.Style.STROKE
    strokeWidth = 2.5f * density
    strokeJoin = Paint.Join.ROUND
  }
  private val fill = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.argb(46, 255, 149, 0) }
  private val shade = Paint().apply { color = Color.argb(140, 0, 0, 0) }
  private val smooth = Paint(Paint.FILTER_BITMAP_FLAG)
  private val path = Path()

  /** Covers the whole live picture, cropped the same way. */
  var picture: Bitmap? = null
    set(value) {
      field = value
      invalidate()
    }
  var mirrored = false

  private var shown: Array<PointF>? = null
  private var wanted: Array<PointF>? = null

  /** Corners as shares of the camera frame, whose shape (width divided by height) is `shape`. */
  fun outline(corners: Array<PointF>?, shape: Float) {
    wanted = corners?.map { toView(it, shape) }?.toTypedArray()
    if (shown == null || wanted == null) shown = wanted?.map { PointF(it.x, it.y) }?.toTypedArray()
    invalidate()
  }

  private fun toView(p: PointF, shape: Float): PointF {
    val w = maxOf(width.toFloat(), height * shape)
    val h = w / shape
    val x = if (mirrored) 1 - p.x else p.x
    return PointF((width - w) / 2 + x * w, (height - h) / 2 + p.y * h)
  }

  class Sweep(val strip: Bitmap, val from: Float, val to: Float, val direction: Int, val drift: Float)

  /** The panorama so far. Null hides the bar. */
  var sweep: Sweep? = null
    set(value) {
      field = value
      invalidate()
    }

  override fun onDraw(canvas: Canvas) {
    picture?.let { drawCovering(canvas, it) }
    drawOutline(canvas)
    sweep?.let { drawSweep(canvas, it) }
  }

  private fun drawCovering(canvas: Canvas, b: Bitmap) {
    val scale = maxOf(width.toFloat() / b.width, height.toFloat() / b.height)
    val w = b.width * scale
    val h = b.height * scale
    val place = RectF((width - w) / 2, (height - h) / 2, (width + w) / 2, (height + h) / 2)
    canvas.save()
    if (mirrored) canvas.scale(-1f, 1f, width / 2f, 0f)
    canvas.drawBitmap(b, null, place, smooth)
    canvas.restore()
  }

  // The corners glide to their new place, because the page finder only runs about ten times a second.
  private fun drawOutline(canvas: Canvas) {
    val now = shown ?: return
    val goal = wanted ?: return
    var moving = false
    path.reset()
    for (i in now.indices) {
      val dx = goal[i].x - now[i].x
      val dy = goal[i].y - now[i].y
      now[i].offset(dx * 0.25f, dy * 0.25f)
      if (abs(dx) + abs(dy) > 1) moving = true
      if (i == 0) path.moveTo(now[i].x, now[i].y) else path.lineTo(now[i].x, now[i].y)
    }
    path.close()
    canvas.drawPath(path, fill)
    canvas.drawPath(path, line)
    if (moving) postInvalidateOnAnimation()
  }

  private fun drawSweep(canvas: Canvas, s: Sweep) {
    val margin = 16 * density
    val w = width - 2 * margin
    val h = 84 * density
    val top = height / 2f - h / 2
    val bar = RectF(margin, top, margin + w, top + h)
    canvas.drawRect(bar, shade)
    val filled = RectF(margin + s.from * w, top, margin + s.to * w, top + h)
    canvas.drawBitmap(s.strip, android.graphics.Rect((s.from * s.strip.width).toInt(), 0, (s.to * s.strip.width).toInt(), s.strip.height), filled, smooth)
    canvas.drawRect(filled, line)
    // A level line, and an arrow that leaves it when the phone goes up or down.
    canvas.drawLine(bar.left, bar.centerY(), bar.right, bar.centerY(), Paint(line).apply { alpha = 110; strokeWidth = density })
    val size = 9 * density
    val y = bar.centerY() + (s.drift * h * 1.5f).coerceIn(-h / 2, h / 2)
    val x = if (s.direction < 0) filled.left - 2 * size else filled.right + 2 * size
    val turn = if (s.direction < 0) -1 else 1
    path.reset()
    path.moveTo(x - turn * size / 2, y - size)
    path.lineTo(x + turn * size, y)
    path.lineTo(x - turn * size / 2, y + size)
    path.close()
    canvas.drawPath(path, Paint(line).apply { style = Paint.Style.FILL })
  }
}
