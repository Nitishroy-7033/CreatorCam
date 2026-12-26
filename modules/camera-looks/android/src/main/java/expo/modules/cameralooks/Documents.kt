package expo.modules.cameralooks

import android.content.Context
import android.graphics.Bitmap
import kotlin.math.hypot
import org.opencv.android.Utils
import org.opencv.core.Core
import org.opencv.core.CvType
import org.opencv.core.Mat
import org.opencv.core.MatOfPoint
import org.opencv.core.MatOfPoint2f
import org.opencv.core.Point
import org.opencv.core.Size
import org.opencv.imgproc.Imgproc

/** Finds a sheet of paper, straightens it and cleans it like a scanner does. */
object Documents {
  /** The four corners (top left, top right, bottom right, bottom left) as shares of the width and height, or null. */
  fun find(rgba: Mat): Array<Point>? {
    val scale = 480.0 / maxOf(rgba.cols(), rgba.rows())
    val small = Mat()
    Imgproc.resize(rgba, small, Size(), scale, scale, Imgproc.INTER_AREA)
    val gray = Mat()
    Imgproc.cvtColor(small, gray, Imgproc.COLOR_RGBA2GRAY)
    Imgproc.GaussianBlur(gray, gray, Size(5.0, 5.0), 0.0)
    val whole = gray.cols().toDouble() * gray.rows()
    val shape = Imgproc.getStructuringElement(Imgproc.MORPH_RECT, Size(3.0, 3.0))
    var best: Array<Point>? = null
    var bestArea = whole * 0.12
    // Lines around the sheet work on most tables; light against dark works when the lines are broken.
    for (way in 0..2) {
      val lines = Mat()
      when (way) {
        0 -> Imgproc.Canny(gray, lines, 40.0, 120.0)
        1 -> Imgproc.Canny(gray, lines, 15.0, 50.0)
        else -> Imgproc.threshold(gray, lines, 0.0, 255.0, Imgproc.THRESH_BINARY or Imgproc.THRESH_OTSU)
      }
      if (way < 2) Imgproc.dilate(lines, lines, shape)
      val found = mutableListOf<MatOfPoint>()
      Imgproc.findContours(lines, found, Mat(), Imgproc.RETR_LIST, Imgproc.CHAIN_APPROX_SIMPLE)
      for (outline in found) {
        if (Imgproc.contourArea(outline) < bestArea) continue
        val curve = MatOfPoint2f(*outline.toArray())
        val corners = MatOfPoint2f()
        Imgproc.approxPolyDP(curve, corners, 0.02 * Imgproc.arcLength(curve, true), true)
        val points = corners.toArray()
        if (points.size != 4 || !Imgproc.isContourConvex(MatOfPoint(*points))) continue
        val area = Imgproc.contourArea(corners)
        // The edge of the picture itself is not a sheet.
        if (area < bestArea || area > whole * 0.97 || !isBoxy(points)) continue
        bestArea = area
        best = order(points.map { Point(it.x / gray.cols(), it.y / gray.rows()) })
      }
      lines.release()
      if (best != null) break
    }
    small.release()
    gray.release()
    return best
  }

  /** No corner sharper than 45 or wider than 135 degrees. */
  private fun isBoxy(p: Array<Point>) = p.indices.all { i ->
    val a = p[(i + 3) % 4]
    val b = p[i]
    val c = p[(i + 1) % 4]
    val dot = (a.x - b.x) * (c.x - b.x) + (a.y - b.y) * (c.y - b.y)
    Math.abs(dot) / (hypot(a.x - b.x, a.y - b.y) * hypot(c.x - b.x, c.y - b.y) + 1e-9) < 0.71
  }

  private fun order(p: List<Point>) = arrayOf(
    p.minBy { it.x + it.y },
    p.maxBy { it.x - it.y },
    p.maxBy { it.x + it.y },
    p.minBy { it.x - it.y }
  )

  /** Returns the address of the finished page and whether a sheet was found. Without one the whole photo is cleaned. */
  fun develop(context: Context, uri: String, quality: Int): Pair<String, Boolean> {
    val photo = Pictures.load(uri)
    val rgba = Mat()
    Utils.bitmapToMat(photo, rgba)
    photo.recycle()
    val corners = find(rgba)
    val page = if (corners == null) rgba else straighten(rgba, corners).also { rgba.release() }
    if (corners != null) clean(page)
    val result = Bitmap.createBitmap(page.cols(), page.rows(), Bitmap.Config.ARGB_8888)
    Utils.matToBitmap(page, result)
    page.release()
    return Pictures.save(context, result, quality, uri).also { result.recycle() } to (corners != null)
  }

  private fun straighten(rgba: Mat, shares: Array<Point>): Mat {
    val p = shares.map { Point(it.x * rgba.cols(), it.y * rgba.rows()) }
    val side = { a: Point, b: Point -> hypot(a.x - b.x, a.y - b.y) }
    val w = maxOf(side(p[0], p[1]), side(p[3], p[2]))
    val h = w / proportions(p, rgba.cols(), rgba.rows())
    val to = MatOfPoint2f(Point(0.0, 0.0), Point(w, 0.0), Point(w, h), Point(0.0, h))
    val turn = Imgproc.getPerspectiveTransform(MatOfPoint2f(*p.toTypedArray()), to)
    val page = Mat()
    Imgproc.warpPerspective(rgba, page, turn, Size(w, h), Imgproc.INTER_CUBIC)
    // The found line sits on the edge of the paper, so trim a sliver of table.
    val trim = (minOf(w, h) * 0.006).toInt()
    return page.submat(trim, page.rows() - trim, trim, page.cols() - trim).clone().also { page.release() }
  }

  /**
   * Real width divided by height of a flat sheet seen at an angle (Zhang and He, "Whiteboard scanning"). Measuring the
   * sides in the photo is not enough: a page leaning away looks shorter than it is.
   */
  private fun proportions(p: List<Point>, width: Int, height: Int): Double {
    val m = p.map { doubleArrayOf(it.x - width / 2.0, it.y - height / 2.0, 1.0) }
    val (m1, m2, m4, m3) = m
    val cross = { a: DoubleArray, b: DoubleArray -> doubleArrayOf(a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]) }
    val dot = { a: DoubleArray, b: DoubleArray -> a[0] * b[0] + a[1] * b[1] + a[2] * b[2] }
    val k2 = dot(cross(m1, m4), m3) / dot(cross(m2, m4), m3)
    val k3 = dot(cross(m1, m4), m2) / dot(cross(m3, m4), m2)
    val n2 = DoubleArray(3) { k2 * m2[it] - m1[it] }
    val n3 = DoubleArray(3) { k3 * m3[it] - m1[it] }
    // The lens can be worked out from a clear slant in both directions; otherwise use a usual phone lens.
    val long = maxOf(width, height).toDouble()
    val found = -(n2[0] * n3[0] + n2[1] * n3[1]) / (n2[2] * n3[2])
    val lens = if (found > (0.6 * long) * (0.6 * long) && found < (4 * long) * (4 * long)) found else (0.78 * long) * (0.78 * long)
    val length = { n: DoubleArray -> (n[0] * n[0] + n[1] * n[1]) / lens + n[2] * n[2] }
    return Math.sqrt(length(n2) / length(n3)).takeIf { it.isFinite() }?.coerceIn(0.2, 5.0) ?: 1.0
  }

  /** Divides by the colour of the paper, which removes shadows and makes the paper white. */
  private fun clean(page: Mat) {
    val paper = Mat()
    val scale = 400.0 / maxOf(page.cols(), page.rows())
    Imgproc.resize(page, paper, Size(), scale, scale, Imgproc.INTER_AREA)
    Imgproc.dilate(paper, paper, Imgproc.getStructuringElement(Imgproc.MORPH_ELLIPSE, Size(15.0, 15.0)))
    Imgproc.medianBlur(paper, paper, 21)
    val full = Mat()
    Imgproc.resize(paper, full, page.size(), 0.0, 0.0, Imgproc.INTER_LINEAR)
    Core.divide(page, full, page, 255.0)
    // Paper up to 92% white becomes white, ink becomes darker.
    page.convertTo(page, CvType.CV_8UC4, 1.25, -40.0)
    val alpha = Mat(page.size(), CvType.CV_8U, org.opencv.core.Scalar(255.0))
    Core.insertChannel(alpha, page, 3)
    for (m in listOf(paper, full, alpha)) m.release()
  }
}
