package expo.modules.cameralooks

import androidx.camera.core.ImageProxy
import org.opencv.core.Core
import org.opencv.core.CvType
import org.opencv.core.Mat
import org.opencv.core.Rect
import org.opencv.core.Scalar
import org.opencv.core.Size
import org.opencv.imgproc.Imgproc

/**
 * Night photo: lines up several frames and averages them. Noise is random in each frame, so ten frames have about
 * a third of the noise of one. Parts that moved are taken from the first frame, so people do not turn into ghosts.
 */
class NightStack {
  private var firstLuma = Mat()
  private var firstChroma = Mat()
  private var firstSoft = Mat()
  private var firstSmall = Mat()
  private var window = Mat()
  private var lumaSum = Mat()
  private var chromaSum = Mat()
  private var rotation = 0
  var count = 0
    private set

  fun add(image: ImageProxy) {
    val (luma, chroma) = planes(image)
    if (count == 0) {
      rotation = image.imageInfo.rotationDegrees
      firstLuma = luma
      firstChroma = chroma
      firstSmall = small(luma)
      firstSoft = soft(luma)
      Imgproc.createHanningWindow(window, firstSmall.size(), CvType.CV_32F)
      luma.convertTo(lumaSum, CvType.CV_16U)
      chroma.convertTo(chromaSum, CvType.CV_16UC2)
      count = 1
      return
    }
    val small = small(luma)
    val sure = DoubleArray(1)
    val shift = Imgproc.phaseCorrelate(firstSmall, small, window, sure)
    small.release()
    // Lost track, or a big jump: this frame would only add blur.
    val limit = firstSmall.cols() * 0.08
    if (sure[0] < 0.05 || Math.abs(shift.x) > limit || Math.abs(shift.y) > limit) {
      luma.release()
      chroma.release()
      return
    }
    val moved = translate(luma, shift.x * SMALL, shift.y * SMALL)
    val movedChroma = translate(chroma, shift.x * SMALL / 2, shift.y * SMALL / 2)

    // Compare soft versions, so noise is not mistaken for movement.
    val change = Mat()
    val softNow = soft(moved)
    Core.absdiff(softNow, firstSoft, change)
    Imgproc.threshold(change, change, 14.0, 255.0, Imgproc.THRESH_BINARY)
    Imgproc.dilate(change, change, Imgproc.getStructuringElement(Imgproc.MORPH_ELLIPSE, Size(5.0, 5.0)))
    val mask = Mat()
    Imgproc.resize(change, mask, luma.size(), 0.0, 0.0, Imgproc.INTER_NEAREST)
    firstLuma.copyTo(moved, mask)
    Imgproc.resize(change, mask, chroma.size(), 0.0, 0.0, Imgproc.INTER_NEAREST)
    firstChroma.copyTo(movedChroma, mask)

    Core.add(lumaSum, moved, lumaSum, Mat(), CvType.CV_16U)
    Core.add(chromaSum, movedChroma, chromaSum, Mat(), CvType.CV_16UC2)
    count++
    for (m in listOf(luma, chroma, moved, movedChroma, softNow, change, mask)) m.release()
  }

  /** The finished picture: BGR and upright. */
  fun finish(): Mat {
    check(count > 0) { "The camera gave no pictures" }
    val luma = Mat()
    val chroma = Mat()
    lumaSum.convertTo(luma, CvType.CV_8U, 1.0 / count)
    chromaSum.convertTo(chroma, CvType.CV_8UC2, 1.0 / count)
    lift(luma)
    val bgr = Mat()
    Imgproc.cvtColorTwoPlane(luma, chroma, bgr, Imgproc.COLOR_YUV2BGR_NV12)
    luma.release()
    chroma.release()
    release()
    return upright(bgr, rotation)
  }

  /** Opens up the shadows but leaves lamps and windows as they are, then sharpens a little. */
  private fun lift(luma: Mat) {
    val average = Core.mean(luma).`val`[0]
    val power = if (average < 100) (0.72 + 0.28 * average / 100).coerceIn(0.72, 1.0) else 1.0
    val table = Mat(1, 256, CvType.CV_8U)
    table.put(0, 0, ByteArray(256) { (255 * Math.pow(it / 255.0, power)).toInt().toByte() })
    Core.LUT(luma, table, luma)
    val blurred = Mat()
    Imgproc.GaussianBlur(luma, blurred, Size(0.0, 0.0), 1.6)
    Core.addWeighted(luma, 1.5, blurred, -0.5, 0.0, luma)
    blurred.release()
  }

  fun release() {
    for (m in listOf(firstLuma, firstChroma, firstSoft, firstSmall, window, lumaSum, chromaSum)) m.release()
  }

  private fun small(luma: Mat): Mat {
    val out = Mat()
    Imgproc.resize(luma, out, Size(), 1.0 / SMALL, 1.0 / SMALL, Imgproc.INTER_AREA)
    out.convertTo(out, CvType.CV_32F)
    return out
  }

  private fun soft(luma: Mat): Mat {
    val out = Mat()
    Imgproc.resize(luma, out, Size(luma.cols() / 4.0, luma.rows() / 4.0), 0.0, 0.0, Imgproc.INTER_AREA)
    Imgproc.GaussianBlur(out, out, Size(7.0, 7.0), 0.0)
    return out
  }

  private fun translate(m: Mat, dx: Double, dy: Double): Mat {
    val move = Mat(2, 3, CvType.CV_64F)
    move.put(0, 0, 1.0, 0.0, -dx, 0.0, 1.0, -dy)
    val out = Mat()
    Imgproc.warpAffine(m, out, move, m.size(), Imgproc.INTER_LINEAR, Core.BORDER_REPLICATE, Scalar(0.0))
    move.release()
    return out
  }

  companion object {
    private const val SMALL = 8.0

    /** Copies brightness (full size) and colour (half size, U and V together) out of a camera frame. */
    fun planes(image: ImageProxy): Pair<Mat, Mat> {
      val w = image.width
      val h = image.height
      val y = image.planes[0]
      val u = image.planes[1]
      val v = image.planes[2]
      val luma = Mat(h, w, CvType.CV_8U, y.buffer, y.rowStride.toLong()).clone()
      val chroma = Mat()
      if (u.pixelStride == 1) {
        val a = Mat(h / 2, w / 2, CvType.CV_8U, u.buffer, u.rowStride.toLong())
        val b = Mat(h / 2, w / 2, CvType.CV_8U, v.buffer, v.rowStride.toLong())
        Core.merge(listOf(a, b), chroma)
      } else {
        // Every second byte belongs to the other colour; the last row can be one byte short, so copy it safely.
        val a = everySecond(u, w / 2, h / 2)
        val b = everySecond(v, w / 2, h / 2)
        Core.merge(listOf(a, b), chroma)
        a.release()
        b.release()
      }
      return luma to chroma
    }

    private fun everySecond(plane: ImageProxy.PlaneProxy, w: Int, h: Int): Mat {
      val buffer = plane.buffer.duplicate().apply { rewind() }
      val bytes = ByteArray(plane.rowStride * h)
      buffer.get(bytes, 0, minOf(bytes.size, buffer.remaining()))
      val both = Mat(h, plane.rowStride / 2, CvType.CV_8UC2)
      both.put(0, 0, bytes)
      val first = Mat()
      Core.extractChannel(both, first, 0)
      both.release()
      return first.submat(Rect(0, 0, w, h))
    }

    fun upright(m: Mat, degrees: Int): Mat {
      val code = when (degrees) {
        90 -> Core.ROTATE_90_CLOCKWISE
        180 -> Core.ROTATE_180
        270 -> Core.ROTATE_90_COUNTERCLOCKWISE
        else -> return m
      }
      val out = Mat()
      Core.rotate(m, out, code)
      m.release()
      return out
    }
  }
}
