package expo.modules.cameralooks

import org.opencv.core.Core
import org.opencv.core.CvType
import org.opencv.core.Mat
import org.opencv.core.Rect
import org.opencv.core.Scalar
import org.opencv.core.Size
import org.opencv.imgproc.Imgproc
import kotlin.math.abs
import kotlin.math.atan
import kotlin.math.cos
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.tan

/**
 * Builds a wide picture while the phone turns. Each frame is bent onto a cylinder, where turning the phone is a plain
 * sideways move. Frames are then found against the last kept one, cut along the seam where they agree best, and joined.
 *
 * @param focal distance of the lens in pixels of the upright frame
 */
class Panorama(private val width: Int, private val height: Int, private val focal: Double) {
  private class Piece(val picture: Mat, val x: Double, val y: Double)

  private val mapX = Mat()
  private val mapY = Mat()
  private val bentWidth = (2 * focal * atan(width / 2.0 / focal)).toInt()
  // The top and bottom of the bent picture are curved; this much of the height is always filled.
  private val bentHeight = (height * cos(atan(width / 2.0 / focal))).toInt()
  private val step = bentWidth * 0.12
  private val pieces = mutableListOf<Piece>()
  private var lastSmall = Mat()

  /** Widest sweep: about 200 degrees. */
  private val maxTravel = focal * Math.toRadians(200.0)
  /** 1 to the right, -1 to the left, 0 not moving yet. */
  var direction = 0
    private set
  /** How far the current frame is above (negative) or below the first one, as a share of the height. */
  var drift = 0.0
    private set
  val progress get() = if (pieces.isEmpty()) 0.0 else abs(pieces.last().x) / maxTravel
  val count get() = pieces.size
  val isFull get() = progress >= 1

  init {
    val mx = Mat(bentHeight, bentWidth, CvType.CV_32F)
    val my = Mat(bentHeight, bentWidth, CvType.CV_32F)
    val rowX = FloatArray(bentWidth)
    val rowY = FloatArray(bentWidth)
    for (y in 0 until bentHeight) {
      for (x in 0 until bentWidth) {
        val angle = (x - bentWidth / 2.0) / focal
        rowX[x] = (focal * tan(angle) + width / 2.0).toFloat()
        rowY[x] = ((y - bentHeight / 2.0) / cos(angle) + height / 2.0).toFloat()
      }
      mx.put(y, 0, rowX)
      my.put(y, 0, rowY)
    }
    Imgproc.convertMaps(mx, my, mapX, mapY, CvType.CV_16SC2)
    mx.release()
    my.release()
  }

  /**
   * Looks at one upright frame and keeps it when the phone has turned far enough.
   * @param turned how far the gyroscope says the view moved since the last kept frame, in radians, right is positive
   * @return the kept picture, or null when there is nothing new
   */
  fun add(frame: Mat, turned: Double): Mat? {
    val bent = Mat()
    Imgproc.remap(frame, bent, mapX, mapY, Imgproc.INTER_LINEAR, Core.BORDER_REPLICATE)
    val small = Mat()
    Imgproc.cvtColor(bent, small, if (frame.channels() == 4) Imgproc.COLOR_RGBA2GRAY else Imgproc.COLOR_BGR2GRAY)
    Imgproc.resize(small, small, Size(), 1 / SMALL, 1 / SMALL, Imgproc.INTER_AREA)
    if (pieces.isEmpty()) return keep(bent, small, 0.0, 0.0)

    val (dx, dy) = shift(small, turned * focal)
    val last = pieces.last()
    drift = (last.y + dy) / bentHeight
    val forward = if (direction == 0) abs(dx) else dx * direction
    if (forward < step) {
      bent.release()
      small.release()
      return null
    }
    if (direction == 0) direction = if (dx > 0) 1 else -1
    return keep(bent, small, last.x + dx, last.y + dy)
  }

  private fun keep(bent: Mat, small: Mat, x: Double, y: Double): Mat {
    val picture = Mat()
    if (bent.channels() == 4) Imgproc.cvtColor(bent, picture, Imgproc.COLOR_RGBA2BGR) else bent.copyTo(picture)
    bent.release()
    pieces.add(Piece(picture, x, y))
    lastSmall.release()
    lastSmall = small
    return picture
  }

  /** How far the view moved since the last kept frame, in full-size pixels. */
  private fun shift(small: Mat, guess: Double): Pair<Double, Double> {
    // Search for the middle of the new frame in the last one, around where the gyroscope expects it.
    val w = small.cols()
    val h = small.rows()
    val patch = Rect((w * 0.35).toInt(), (h * 0.15).toInt(), (w * 0.3).toInt(), (h * 0.7).toInt())
    val centre = patch.x + guess / SMALL
    val reach = w * 0.13
    val from = (centre - reach).toInt().coerceIn(0, w - patch.width - 2)
    val to = (centre + reach).toInt().coerceIn(from + 2, w - patch.width)
    val area = Rect(from, (h * 0.05).toInt(), to - from + patch.width, (h * 0.9).toInt())
    val scores = Mat()
    Imgproc.matchTemplate(lastSmall.submat(area), small.submat(patch), scores, Imgproc.TM_CCOEFF_NORMED)
    val best = Core.minMaxLoc(scores)
    val px = best.maxLoc.x.toInt()
    val py = best.maxLoc.y.toInt()
    val fine = { at: (Int) -> Double, p: Int, n: Int ->
      if (p in 1 until n - 1) {
        val (a, b, c) = Triple(at(p - 1), at(p), at(p + 1))
        val bend = a - 2 * b + c
        if (abs(bend) > 1e-9) (0.5 * (a - c) / bend).coerceIn(-0.5, 0.5) else 0.0
      } else 0.0
    }
    val fx = px + fine({ scores.get(py, it)[0] }, px, scores.cols())
    val fy = py + fine({ scores.get(it, px)[0] }, py, scores.rows())
    scores.release()
    // A blank wall has nothing to hold on to; then the gyroscope is the better answer.
    if (best.maxVal < 0.45) return guess to 0.0
    return (area.x + fx - patch.x) * SMALL to (area.y + fy - patch.y) * SMALL
  }

  /** Joins everything into one BGR picture. */
  fun finish(): Mat {
    if (pieces.size < 3) throw LookFailedException("Turn the phone slowly to the side to make a panorama.")
    val ordered = pieces.sortedBy { it.x }
    val left = ordered.first().x
    // A sweep that climbs a little evenly is straightened; the rest of the drift is cropped away.
    val span = ordered.last().x - left
    val climb = (ordered.last().y - ordered.first().y) / span
    val tops = ordered.map { it.y - ordered.first().y - climb * (it.x - left) }
    val top = tops.max()
    val rows = (bentHeight + tops.min() - top).toInt()
    if (rows < bentHeight * 0.4) throw LookFailedException("The phone moved too much up or down. Keep it level.")
    val out = Mat(rows, (span + bentWidth).roundToInt(), CvType.CV_8UC3, Scalar(0.0, 0.0, 0.0))

    var filled = 0 // columns of `out` that are done
    for ((i, piece) in ordered.withIndex()) {
      val at = (piece.x - left).roundToInt()
      val skip = (top - tops[i]).roundToInt().coerceIn(0, bentHeight - rows)
      val whole = Rect(0, skip, min(bentWidth, out.cols() - at), rows)
      val picture = piece.picture.submat(whole)
      if (i == 0) {
        picture.copyTo(out.submat(Rect(at, 0, whole.width, rows)))
        filled = at + whole.width
        continue
      }
      // The best view of any direction is the middle of a frame, so cut half way between the two middles.
      val gap = at - (ordered[i - 1].x - left)
      val cut = at + bentWidth / 2 - (gap / 2).toInt()
      val half = min((gap * 0.9).toInt(), min(filled - cut, cut - at)).coerceAtLeast(8)
      val zone = Rect(cut - half, 0, 2 * half, rows)
      val old = out.submat(zone)
      val new = picture.submat(Rect(zone.x - at, 0, zone.width, rows))
      join(old, new)
      val rest = zone.x + zone.width
      picture.submat(Rect(rest - at, 0, whole.width - (rest - at), rows)).copyTo(out.submat(Rect(rest, 0, at + whole.width - rest, rows)))
      filled = at + whole.width
    }
    release()
    return out
  }

  /** Mixes `new` into the right side of `old` along the line where the two differ least. */
  private fun join(old: Mat, new: Mat) {
    val scale = 4
    val a = Mat()
    val b = Mat()
    Imgproc.resize(old, a, Size((old.cols() / scale).toDouble(), (old.rows() / scale).toDouble()), 0.0, 0.0, Imgproc.INTER_AREA)
    Imgproc.resize(new, b, a.size(), 0.0, 0.0, Imgproc.INTER_AREA)
    Core.absdiff(a, b, a)
    Imgproc.cvtColor(a, a, Imgproc.COLOR_BGR2GRAY)
    val w = a.cols()
    val h = a.rows()
    val cost = ByteArray(w * h).also { a.get(0, 0, it) }
    val total = Array(h) { IntArray(w) }
    for (y in 0 until h) for (x in 0 until w) {
      val own = (cost[y * w + x].toInt() and 255) + abs(2 * x - w) * 6 / w // slightly prefer the middle
      total[y][x] = own + if (y == 0) 0 else {
        val up = total[y - 1]
        minOf(up[x], up[maxOf(0, x - 1)], up[minOf(w - 1, x + 1)])
      }
    }
    val seam = IntArray(h)
    seam[h - 1] = total[h - 1].indices.minBy { total[h - 1][it] }
    for (y in h - 2 downTo 0) {
      val x = seam[y + 1]
      seam[y] = (maxOf(0, x - 1)..minOf(w - 1, x + 1)).minBy { total[y][it] }
    }
    // 0 keeps the old picture, 255 takes the new one, with a soft edge between them.
    val mask = Mat.zeros(h, w, CvType.CV_8U)
    for (y in 0 until h) Imgproc.line(mask, org.opencv.core.Point(seam[y].toDouble(), y.toDouble()), org.opencv.core.Point(w - 1.0, y.toDouble()), Scalar(255.0))
    Imgproc.blur(mask, mask, Size(5.0, 5.0))
    val soft = Mat()
    Imgproc.resize(mask, soft, old.size(), 0.0, 0.0, Imgproc.INTER_LINEAR)
    soft.convertTo(soft, CvType.CV_32F, 1 / 255.0)
    val keep = Mat()
    Core.subtract(Mat.ones(soft.size(), CvType.CV_32F), soft, keep)
    val mixed = Mat()
    Imgproc.blendLinear(new, old, soft, keep, mixed)
    mixed.copyTo(old)
    for (m in listOf(a, b, mask, soft, keep, mixed)) m.release()
  }

  fun release() {
    pieces.forEach { it.picture.release() }
    pieces.clear()
    lastSmall.release()
    mapX.release()
    mapY.release()
  }

  companion object {
    private const val SMALL = 4.0
  }
}
