package expo.modules.cameralooks

import android.graphics.BitmapFactory
import android.util.Log
import kotlin.math.abs
import kotlin.math.exp
import kotlin.math.roundToInt
import org.opencv.core.Core
import org.opencv.core.CvType
import org.opencv.core.Mat
import org.opencv.core.Scalar
import org.opencv.core.Size
import org.opencv.core.TermCriteria
import org.opencv.imgcodecs.Imgcodecs
import org.opencv.imgproc.Imgproc
import org.opencv.video.Video

/**
 * HDR photo: a normal, a darker and a brighter photo of the same scene become one. Every part is taken mostly from the
 * photo that shows it best: the window from the dark one, the shadow under the table from the bright one.
 *
 * The mixing is done on several levels of detail (Mertens' exposure fusion), so no borders show between the photos.
 * The finest level needs only the brightness, which keeps the memory for 12MP photos at about 250 MB.
 */
object HdrStack {
  private const val TAG = "HdrStack"
  private const val STOPS = 2f
  private const val LARGEST = 20_000_000L

  /** The exposure steps for the photos after the normal one: darker, then brighter. Empty when the camera cannot do it. */
  fun plan(now: Int, lowest: Int, highest: Int, step: Float, dark: Boolean): List<Int> {
    if (step <= 0f) return emptyList()
    val far = (STOPS / step).roundToInt()
    // Less than one stop is not worth a second photo. In the dark, a brighter photo would only be blurred.
    val useful = { index: Int -> abs(index - now) * step >= 0.99f }
    val darker = (now - far).coerceAtLeast(lowest)
    val brighter = (now + far).coerceAtMost(highest)
    return listOfNotNull(darker.takeIf(useful), brighter.takeIf { !dark && useful(it) })
  }

  /** For every brightness in one photo, the brightness the same thing has in the other photo. Both counts have 256 entries. */
  fun match(from: FloatArray, to: FloatArray): IntArray {
    val all = from.sum().toDouble()
    val scale = all / to.sum()
    var seen = 0.0
    var reached = to[0] * scale
    var at = 0
    return IntArray(256) { i ->
      val middle = seen + from[i] / 2 // the middle of this step, so a large white area does not shift it
      seen += from[i]
      while (at < 255 && reached < middle) reached += to[++at] * scale
      at
    }
  }

  /** The finished picture, BGR and upright. The first file is the normal photo; one that does not fit it is left out. */
  fun merge(files: List<String>): Mat {
    val since = System.nanoTime()
    val shots = ArrayList<Shot>()
    try {
      val first = read(files[0])
      shots += Shot(first)
      first.release()
      for (file in files.drop(1)) {
        val picture = read(file)
        try {
          fit(shots[0], picture)?.let { shots += it }
        } finally {
          picture.release()
        }
      }
      val fitted = System.nanoTime()
      return fuse(shots).also {
        Log.i(TAG, "${shots.size} of ${files.size} photos, fitted in ${(fitted - since) / 1_000_000} ms, mixed in ${(System.nanoTime() - fitted) / 1_000_000} ms")
      }
    } finally {
      shots.forEach { it.release() }
    }
  }

  /** Reads a photo and turns it upright. Very large ones (50MP) come in half size: three of those would not fit in memory. */
  private fun read(file: String): Mat {
    val size = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeFile(file, size)
    val huge = size.outWidth.toLong() * size.outHeight > LARGEST
    return Imgcodecs.imread(file, if (huge) Imgcodecs.IMREAD_REDUCED_COLOR_2 else Imgcodecs.IMREAD_COLOR).also {
      if (it.empty()) throw LookFailedException("Could not read the photo")
    }
  }

  /** What is kept of one photo: the brightness in full size, the colours in half size, and how good each part is. */
  private class Shot(picture: Mat) {
    val luma = Mat()
    val half = Mat()
    val quarter = Mat()
    val worth = Mat()

    init {
      Imgproc.cvtColor(picture, luma, Imgproc.COLOR_BGR2GRAY)
      Imgproc.resize(picture, half, Size(picture.cols() / 2.0, picture.rows() / 2.0), 0.0, 0.0, Imgproc.INTER_AREA)
      Imgproc.resize(luma, quarter, Size(picture.cols() / 4.0, picture.rows() / 4.0), 0.0, 0.0, Imgproc.INTER_AREA)
      // Middle brightness is good; nearly black and nearly white are bad.
      val good = Mat(1, 256, CvType.CV_32F)
      good.put(0, 0, FloatArray(256) { exp(-(it / 255f - 0.5f) * (it / 255f - 0.5f) / 0.08f) })
      val each = Mat()
      Core.LUT(half, good, each)
      val colours = ArrayList<Mat>()
      Core.split(each, colours)
      Core.multiply(colours[0], colours[1], worth)
      Core.multiply(worth, colours[2], worth)
      (colours + each + good).forEach { it.release() }
    }

    fun release() = listOf(luma, half, quarter, worth).forEach { it.release() }
  }

  /** Lines a photo up with the normal one, and leaves out what moved. Null when it does not fit. */
  private fun fit(first: Shot, picture: Mat): Shot? {
    if (picture.cols() != first.luma.cols() || picture.rows() != first.luma.rows()) return null
    val move = move(first.quarter, picture) ?: return null
    val moved = Mat()
    Imgproc.warpAffine(picture, moved, move, picture.size(), Imgproc.INTER_LINEAR or Imgproc.WARP_INVERSE_MAP, Core.BORDER_REPLICATE, Scalar(0.0))
    move.release()
    val shot = Shot(moved)
    moved.release()

    val (a, b) = sameLight(first.quarter, shot.quarter)
    val change = Mat()
    for (m in listOf(a, b)) {
      Imgproc.resize(m, m, Size(m.cols() / 2.0, m.rows() / 2.0), 0.0, 0.0, Imgproc.INTER_AREA)
      Imgproc.GaussianBlur(m, m, Size(7.0, 7.0), 0.0)
    }
    Core.absdiff(a, b, change)
    Imgproc.dilate(change, change, Imgproc.getStructuringElement(Imgproc.MORPH_ELLIPSE, Size(9.0, 9.0)))
    Imgproc.GaussianBlur(change, change, Size(9.0, 9.0), 0.0)
    // A difference below 20 is noise and above 45 is movement; between them it fades.
    val still = Mat()
    change.convertTo(still, CvType.CV_32F, -1.0 / 25, 45.0 / 25)
    Core.min(still, Scalar(1.0), still)
    Core.max(still, Scalar(0.0), still)
    Log.i(TAG, "still: ${(Core.mean(still).`val`[0] * 100).roundToInt()}%")
    Imgproc.resize(still, still, shot.worth.size(), 0.0, 0.0, Imgproc.INTER_LINEAR)
    Core.multiply(shot.worth, still, shot.worth)
    listOf(a, b, change, still).forEach { it.release() }
    return shot
  }

  /** How the phone moved between two photos, as a shift and a small turn, or null when that is not clear. */
  private fun move(first: Mat, picture: Mat): Mat? {
    val quarter = Mat()
    Imgproc.cvtColor(picture, quarter, Imgproc.COLOR_BGR2GRAY)
    Imgproc.resize(quarter, quarter, first.size(), 0.0, 0.0, Imgproc.INTER_AREA)
    val (a, b) = sameLight(first, quarter)
    val small = listOf(a, b).map { m ->
      Mat().also {
        Imgproc.resize(m, it, Size(), 0.5, 0.5, Imgproc.INTER_AREA)
        it.convertTo(it, CvType.CV_32F)
      }
    }
    val window = Mat()
    Imgproc.createHanningWindow(window, small[0].size(), CvType.CV_32F)
    val shift = Imgproc.phaseCorrelate(small[0], small[1], window)
    val move = Mat(2, 3, CvType.CV_32F)
    move.put(0, 0, floatArrayOf(1f, 0f, shift.x.toFloat() * 2, 0f, 1f, shift.y.toFloat() * 2))
    val none = Mat()
    val sure = try {
      Video.findTransformECC(a, b, move, Video.MOTION_EUCLIDEAN, TermCriteria(TermCriteria.COUNT or TermCriteria.EPS, 40, 1e-4), none, 5)
    } catch (e: Exception) {
      Log.i(TAG, "no fit: ${e.message}")
      0.0
    }
    (small + listOf(quarter, a, b, window, none)).forEach { it.release() }
    val m = FloatArray(6).also { move.get(0, 0, it) }
    val limit = first.cols() * 0.08f
    Log.i(TAG, "sure %.3f, moved %.1f %.1f, turned %.4f".format(sure, m[2] * 4, m[5] * 4, m[3]))
    if (sure < 0.7 || abs(m[2]) > limit || abs(m[5]) > limit || abs(m[3]) > 0.05f) {
      move.release()
      return null
    }
    move.put(0, 0, floatArrayOf(m[0], m[1], m[2] * 4, m[3], m[4], m[5] * 4))
    return move
  }

  /** Copies of both, with the darker one made as bright as the other. The other way round, white areas could not be compared. */
  private fun sameLight(one: Mat, two: Mat): Pair<Mat, Mat> {
    val firstDarker = Core.mean(one).`val`[0] < Core.mean(two).`val`[0]
    val (darker, brighter) = if (firstDarker) one to two else two to one
    val table = Mat(1, 256, CvType.CV_8U)
    table.put(0, 0, match(counts(darker), counts(brighter)).let { t -> ByteArray(256) { t[it].toByte() } })
    val lit = Mat()
    Core.LUT(darker, table, lit)
    table.release()
    return if (firstDarker) lit to brighter.clone() else brighter.clone() to lit
  }

  private fun counts(luma: Mat): FloatArray {
    val out = FloatArray(256)
    val bytes = ByteArray((luma.total()).toInt()).also { luma.get(0, 0, it) }
    for (b in bytes) out[b.toInt() and 255]++
    return out
  }

  private fun fuse(shots: List<Shot>): Mat {
    // Where no photo is good, or things moved, the normal photo counts.
    val sum = Mat()
    Core.add(shots[0].worth, Scalar(1e-4), shots[0].worth)
    shots[0].worth.copyTo(sum)
    for (s in shots.drop(1)) Core.add(sum, s.worth, sum)
    for (s in shots) Core.divide(s.worth, sum, s.worth)
    sum.release()

    val full = shots[0].luma.size()
    val fine = Mat.zeros(full, CvType.CV_16S) // the finest detail, times 16
    val levels = ArrayList<Mat>()
    for (s in shots) {
      addFine(s, fine)
      addLevels(s, levels)
    }
    // From the coarsest level back to half size.
    var picture = levels.removeAt(levels.size - 1)
    while (levels.isNotEmpty()) {
      val next = levels.removeAt(levels.size - 1)
      val up = Mat()
      Imgproc.pyrUp(picture, up, next.size())
      Core.add(up, next, next)
      up.release()
      picture.release()
      picture = next
    }
    val parts = ArrayList<Mat>()
    Core.split(picture, parts)
    picture.release()
    parts[0].convertTo(parts[0], CvType.CV_16S, 16.0)
    for (i in 1..2) parts[i].convertTo(parts[i], CvType.CV_8U)
    for (p in parts) Imgproc.resize(p, p, full, 0.0, 0.0, Imgproc.INTER_LINEAR)
    Core.add(parts[0], fine, parts[0])
    fine.release()
    parts[0].convertTo(parts[0], CvType.CV_8U, 1.0 / 16)
    val out = Mat()
    Core.merge(parts, out)
    parts.forEach { it.release() }
    Imgproc.cvtColor(out, out, Imgproc.COLOR_YCrCb2BGR)
    return out
  }

  private fun addFine(s: Shot, fine: Mat) {
    val coarse = Mat()
    Imgproc.cvtColor(s.half, coarse, Imgproc.COLOR_BGR2GRAY)
    Imgproc.resize(coarse, coarse, s.luma.size(), 0.0, 0.0, Imgproc.INTER_LINEAR)
    val detail = Mat()
    Core.subtract(s.luma, coarse, detail, Mat(), CvType.CV_16S)
    val worth = Mat()
    s.worth.convertTo(worth, CvType.CV_16S, 256.0)
    Imgproc.resize(worth, worth, s.luma.size(), 0.0, 0.0, Imgproc.INTER_LINEAR)
    Core.multiply(detail, worth, detail, 16.0 / 256)
    Core.add(fine, detail, fine)
    listOf(coarse, detail, worth).forEach { it.release() }
  }

  /** Adds one photo's detail, level by level, to what is already there. */
  private fun addLevels(s: Shot, levels: MutableList<Mat>) {
    var picture = Mat()
    Imgproc.cvtColor(s.half, picture, Imgproc.COLOR_BGR2YCrCb)
    picture.convertTo(picture, CvType.CV_32F)
    var worth = s.worth.clone()
    var level = 0
    while (true) {
      val last = minOf(picture.cols(), picture.rows()) < 16
      val smaller = Mat()
      val detail: Mat
      if (last) {
        detail = picture
      } else {
        Imgproc.pyrDown(picture, smaller)
        detail = Mat()
        Imgproc.pyrUp(smaller, detail, picture.size())
        Core.subtract(picture, detail, detail)
        picture.release()
      }
      val three = Mat()
      Core.merge(listOf(worth, worth, worth), three)
      Core.multiply(detail, three, detail)
      three.release()
      if (level == levels.size) {
        levels += detail
      } else {
        Core.add(levels[level], detail, levels[level])
        detail.release()
      }
      if (last) break
      val less = Mat()
      Imgproc.pyrDown(worth, less)
      worth.release()
      worth = less
      picture = smaller
      level++
    }
    worth.release()
  }
}
