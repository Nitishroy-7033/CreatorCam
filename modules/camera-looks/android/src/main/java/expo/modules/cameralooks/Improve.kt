package expo.modules.cameralooks

import android.content.Context
import android.net.Uri
import android.util.Log
import org.opencv.core.Core
import org.opencv.core.CvType
import org.opencv.core.Mat
import org.opencv.core.Rect
import org.opencv.core.Scalar
import org.opencv.core.Size
import org.opencv.imgcodecs.Imgcodecs
import org.opencv.imgproc.Imgproc
import kotlin.math.max
import kotlin.math.min

/**
 * Makes a finished photo better, in the background: less grain in the flat parts, fewer specks of colour, clearer detail
 * where there really is some, and more light in the darker parts. Bright parts, black and the kind of colour stay.
 *
 * It works in strips, so a 50MP photo fits in memory too. The numbers were chosen by eye on faces, leather and dim rooms.
 */
object Improve {
  private const val TAG = "Improve"
  /** Rows around a strip that its edge needs, so no border shows between the strips. */
  private const val AROUND = 64
  private const val STRIP = 2_000_000
  private const val TILE = 256
  /** The large light and dark shapes are found in a picture this many times smaller. */
  private const val COARSE = 8
  /** How many of the 255 levels a dark part gains at most. */
  private const val LIFT = 16f

  fun photo(context: Context, uri: String, quality: Int): String {
    val since = System.nanoTime()
    val picture = Imgcodecs.imread(Uri.parse(uri).path ?: throw LookFailedException("Bad photo address"), Imgcodecs.IMREAD_COLOR)
    try {
      if (picture.empty()) throw LookFailedException("Could not read the photo")
      val noise = noise(picture)
      improve(picture, noise)
      return Pictures.save(context, picture, quality, uri).also {
        Log.i(TAG, "${picture.cols()}x${picture.rows()}, noise %.2f, ${(System.nanoTime() - since) / 1_000_000} ms".format(noise))
      }
    } finally {
      picture.release()
    }
  }

  /** The noise of a photo from its blocks: how rough each is and how bright. The calmest of them show only noise. */
  fun noiseOf(rough: FloatArray, light: FloatArray): Float {
    val usable = rough.filterIndexed { i, _ -> light[i] > 20 && light[i] < 235 }.sorted()
    return if (usable.isEmpty()) 0.6f else usable[usable.size / 5]
  }

  /** How strong the smoothing is. A clean photo is hardly touched. */
  fun smoothing(noise: Float): Double = (8.0 * (noise / 0.6) * (noise / 0.6)).coerceIn(3.0, 24.0)

  /**
   * How many times brighter a part becomes, for each brightness of the shape it lies in. Dark parts gain the most. Black
   * stays black, because there is only noise in it, and a photo with much noise gains less.
   */
  fun light(noise: Float): FloatArray {
    val strength = LIFT * (1.4f - 0.4f * noise / 0.6f).coerceIn(0.4f, 1f)
    return FloatArray(256) {
      val x = it / 255f
      val curve = x * (1 - x) * (1 - x) * (1 - x) / 0.1055f // 1 at its highest, a quarter of the way to white
      1 + strength * curve * ((it - 8) / 24f).coerceIn(0f, 1f) / max(it, 12)
    }
  }

  /** The strips of a picture with this many rows: first row, and the row after the last. */
  fun strips(rows: Int, cols: Int): List<IntRange> {
    val high = max(256, STRIP / cols)
    return (0 until rows step high).map { it until min(rows, it + high) }
  }

  private fun noise(picture: Mat): Float {
    val rough = ArrayList<Float>()
    val light = ArrayList<Float>()
    val across = min(6, picture.cols() / TILE)
    val down = min(8, picture.rows() / TILE)
    val small = Mat()
    for (i in 0 until across * down) {
      val x = (picture.cols() - TILE) * (i % across) / max(1, across - 1)
      val y = (picture.rows() - TILE) * (i / across) / max(1, down - 1)
      Room().use { r ->
        val luma = r.mat()
        Imgproc.cvtColor(picture.submat(Rect(x, y, TILE, TILE)), luma, Imgproc.COLOR_BGR2GRAY)
        luma.convertTo(luma, CvType.CV_32F)
        val soft = r.mat()
        Imgproc.GaussianBlur(luma, soft, Size(0.0, 0.0), 1.0)
        Core.absdiff(luma, soft, soft)
        for ((from, to) in listOf(soft to rough, luma to light)) {
          Imgproc.resize(from, small, Size(4.0, 4.0), 0.0, 0.0, Imgproc.INTER_AREA)
          to += FloatArray(16).also { small.get(0, 0, it) }.toList()
        }
      }
    }
    small.release()
    return noiseOf(rough.toFloatArray(), light.toFloatArray())
  }

  private fun improve(picture: Mat, noise: Float) = Room().use { r ->
    val shapes = shapes(r, picture)
    val light = r.mat()
    light.create(1, 256, CvType.CV_32F)
    light.put(0, 0, light(noise))
    var before = Mat() // the rows above the strip as they were, since those in the picture are already improved
    for (rows in strips(picture.rows(), picture.cols())) {
      val from = rows.first
      val to = rows.last + 1
      val end = min(picture.rows(), to + AROUND)
      val source = Mat()
      val here = picture.rowRange(from, end)
      if (before.empty()) here.copyTo(source) else Core.vconcat(listOf(before, here), source)
      val above = before.rows()
      before.release()
      before = source.rowRange(max(0, above + to - from - AROUND), above + to - from).clone()
      strip(source, noise, from - above, picture.rows(), shapes, light)
      source.rowRange(above, above + to - from).copyTo(picture.rowRange(from, to))
      source.release()
    }
    before.release()
  }

  /**
   * The large shapes of light and dark in the whole photo, as two small pictures: brightness * first + second. They are
   * found once for the whole photo, since a strip is too low to show them.
   */
  private fun shapes(r: Room, picture: Mat): Pair<Mat, Mat> {
    val small = r.mat()
    Imgproc.resize(picture, small, Size((picture.cols() / COARSE).toDouble(), (picture.rows() / COARSE).toDouble()), 0.0, 0.0, Imgproc.INTER_AREA)
    Imgproc.cvtColor(small, small, Imgproc.COLOR_BGR2GRAY)
    small.convertTo(small, CvType.CV_32F)
    return edges(r, small, small, max(9, min(small.cols(), small.rows()) / 12 or 1).toDouble(), 300.0)
  }

  /** The part of a small picture of the whole photo that belongs to a strip, in the size of the strip. */
  private fun part(r: Room, small: Mat, across: Double, down: Double, top: Int, size: Size): Mat {
    val place = r.mat()
    place.create(2, 3, CvType.CV_64F)
    place.put(0, 0, 1 / across, 0.0, 0.5 / across - 0.5, 0.0, 1 / down, (top + 0.5) / down - 0.5)
    return r.mat().also { Imgproc.warpAffine(small, it, place, size, Imgproc.INTER_LINEAR or Imgproc.WARP_INVERSE_MAP, Core.BORDER_REPLICATE, Scalar(0.0)) }
  }

  private fun strip(bgr: Mat, noise: Float, top: Int, high: Int, shapes: Pair<Mat, Mat>, light: Mat) = Room().use { r ->
    val all = r.mat()
    Imgproc.cvtColor(bgr, all, Imgproc.COLOR_BGR2YCrCb)
    all.convertTo(all, CvType.CV_32F)
    val parts = ArrayList<Mat>()
    Core.split(all, parts)
    parts.forEach { r.keep(it) }
    val luma = parts[0]

    // Specks of colour: the colour follows the edges of the brightness and is even between them.
    for (i in 1..2) {
      val smooth = guided(r, luma, parts[i], 4, 9.0, 60.0)
      Core.addWeighted(smooth, 0.75, parts[i], 0.25, 0.0, parts[i])
    }

    // Grain: flat parts become even, edges stay.
    val base = guided(r, luma, luma, 1, 5.0, smoothing(noise))
    // Larger blotches, which the small window above cannot see.
    val quarter = r.mat()
    Imgproc.resize(base, quarter, Size((base.cols() / 4).toDouble(), (base.rows() / 4).toDouble()), 0.0, 0.0, Imgproc.INTER_AREA)
    val blotches = r.mat()
    Core.subtract(guided(r, quarter, quarter, 1, 5.0, 0.35 * smoothing(noise)), quarter, blotches)
    Imgproc.resize(blotches, blotches, base.size(), 0.0, 0.0, Imgproc.INTER_LINEAR)
    Core.add(base, blotches, base)

    val soft = r.mat()
    val softer = r.mat()
    Imgproc.GaussianBlur(base, soft, Size(0.0, 0.0), 1.0)
    Imgproc.GaussianBlur(base, softer, Size(0.0, 0.0), 3.0)
    val fine = r.mat()
    val middle = r.mat()
    Core.subtract(base, soft, fine)
    Core.subtract(soft, softer, middle)
    for (m in listOf(fine, middle)) limit(m, -10.0, 10.0) // so strong edges get no bright line beside them
    val more = r.mat()
    Core.addWeighted(fine, 0.8, middle, 0.35, 0.0, more)

    // Only where there is detail; else the rest of the grain would grow too.
    val detail = r.mat()
    val mean = r.mat()
    val box = Size(9.0, 9.0)
    Core.multiply(base, base, detail)
    Imgproc.blur(detail, detail, box)
    Imgproc.blur(base, mean, box)
    Core.multiply(mean, mean, mean)
    Core.subtract(detail, mean, detail)
    limit(detail, 0.0, 65_025.0)
    Core.sqrt(detail, detail)
    detail.convertTo(detail, CvType.CV_32F, 1.0 / 8, -(2.0 + max(0f, noise - 0.6f)) / 8)
    limit(detail, 0.0, 1.0)
    Core.multiply(more, detail, more)

    // More depth in larger shapes: what differs from the shape around it stands out a little more.
    val shape = r.mat()
    val whole = { m: Mat -> part(r, m, bgr.cols().toDouble() / m.cols(), high.toDouble() / m.rows(), top, bgr.size()) }
    Core.multiply(whole(shapes.first), base, shape)
    Core.add(shape, whole(shapes.second), shape)
    val depth = r.mat()
    Core.subtract(base, shape, depth)
    limit(depth, -40.0, 40.0)
    Core.scaleAdd(depth, 0.22, more, more)

    // Less near black and white, where it would cut detail off.
    val space = r.mat()
    Core.absdiff(base, Scalar(127.5), space)
    space.convertTo(space, CvType.CV_32F, -1.0 / 50, 127.5 / 50)
    limit(space, 0.0, 1.0)
    Core.multiply(more, space, more)
    Core.add(base, more, luma)

    // More light in dark shapes. The colours grow with it, else they would look washed out.
    val gain = r.mat()
    shape.convertTo(shape, CvType.CV_8U)
    Core.LUT(shape, light, gain)
    Core.multiply(luma, gain, luma)
    gain.convertTo(gain, CvType.CV_32F, 0.9, 0.1)
    for (i in 1..2) {
      Core.subtract(parts[i], Scalar(128.0), parts[i])
      Core.multiply(parts[i], gain, parts[i])
      Core.add(parts[i], Scalar(128.0), parts[i])
    }

    Core.merge(parts, all)
    all.convertTo(all, CvType.CV_8U)
    Imgproc.cvtColor(all, bgr, Imgproc.COLOR_YCrCb2BGR)
  }

  private fun limit(m: Mat, low: Double, high: Double) {
    Core.max(m, Scalar(low), m)
    Core.min(m, Scalar(high), m)
  }

  /** Smooths `m` but keeps the edges that `guide` has (guided filter), worked out on a picture `less` times smaller. */
  private fun guided(r: Room, guide: Mat, m: Mat, less: Int, side: Double, keep: Double): Mat {
    val shrink = { from: Mat ->
      if (less == 1) from else r.mat().also { Imgproc.resize(from, it, Size((from.cols() / less).toDouble(), (from.rows() / less).toDouble()), 0.0, 0.0, Imgproc.INTER_AREA) }
    }
    val g = shrink(guide)
    val (a, b) = edges(r, g, if (m === guide) g else shrink(m), side, keep)
    if (less > 1) for (part in listOf(a, b)) Imgproc.resize(part, part, guide.size(), 0.0, 0.0, Imgproc.INTER_LINEAR)
    val out = r.mat()
    Core.multiply(a, guide, out)
    Core.add(out, b, out)
    return out
  }

  /** The two pictures of a guided filter: the smooth picture is guide * first + second. */
  private fun edges(r: Room, g: Mat, p: Mat, side: Double, keep: Double): Pair<Mat, Mat> {
    val box = Size(side, side)
    val meanG = r.mat()
    val meanP = r.mat()
    val spread = r.mat()
    val shared = r.mat()
    Imgproc.blur(g, meanG, box)
    Imgproc.blur(p, meanP, box)
    val work = r.mat()
    Core.multiply(g, g, spread)
    Imgproc.blur(spread, spread, box)
    Core.multiply(meanG, meanG, work)
    Core.subtract(spread, work, spread)
    Core.multiply(g, p, shared)
    Imgproc.blur(shared, shared, box)
    Core.multiply(meanG, meanP, work)
    Core.subtract(shared, work, shared)
    Core.add(spread, Scalar(keep), spread)
    val a = shared
    Core.divide(shared, spread, a)
    Core.multiply(a, meanG, work)
    val b = meanP
    Core.subtract(meanP, work, b)
    for (part in listOf(a, b)) Imgproc.blur(part, part, box)
    return a to b
  }

  /** Pictures that are only needed for a moment, let go together. */
  private class Room : AutoCloseable {
    private val mats = ArrayList<Mat>()
    fun mat() = keep(Mat())
    fun keep(m: Mat) = m.also { mats += it }
    override fun close() = mats.forEach { it.release() }
  }
}
