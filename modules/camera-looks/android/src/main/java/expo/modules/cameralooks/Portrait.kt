package expo.modules.cameralooks

import android.content.Context
import android.graphics.Bitmap
import com.google.android.gms.tasks.Tasks
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.segmentation.Segmentation
import com.google.mlkit.vision.segmentation.SegmentationMask
import com.google.mlkit.vision.segmentation.Segmenter
import com.google.mlkit.vision.segmentation.selfie.SelfieSegmenterOptions
import org.opencv.android.Utils
import org.opencv.core.Core
import org.opencv.core.CvType
import org.opencv.core.Mat
import org.opencv.core.Point
import org.opencv.core.Rect
import org.opencv.core.Scalar
import org.opencv.core.Size
import org.opencv.imgproc.Imgproc

/** Keeps people sharp and blurs what is behind them, like a large lens does. */
object Portrait {
  fun segmenter(live: Boolean): Segmenter = Segmentation.getClient(
    SelfieSegmenterOptions.Builder()
      .setDetectorMode(if (live) SelfieSegmenterOptions.STREAM_MODE else SelfieSegmenterOptions.SINGLE_IMAGE_MODE)
      .build()
  )

  /** For video: the small mask as the model makes it, not smoothed over time, because the engine does that itself. */
  fun liveSegmenter(): Segmenter = Segmentation.getClient(
    SelfieSegmenterOptions.Builder()
      .setDetectorMode(SelfieSegmenterOptions.STREAM_MODE)
      .setStreamModeSmoothingRatio(0f)
      .enableRawSizeMask()
      .build()
  )

  fun toMat(mask: SegmentationMask): Mat {
    mask.buffer.rewind()
    // Copied, because the buffer belongs to the detector.
    return Mat(mask.height, mask.width, CvType.CV_32F, mask.buffer).clone()
  }

  /** True when enough of the picture is a person. */
  fun hasPerson(mask: Mat) = Core.mean(mask).`val`[0] > 0.03

  /** Returns the address of the portrait and whether a person was found. Without one the photo stays as it is. */
  /** `blur` is from 0 (sharp) to 1 (strongest). 0.5 is the old fixed amount. */
  fun develop(context: Context, uri: String, quality: Int, blur: Float = 0.5f): Pair<String, Boolean> {
    val photo = Pictures.load(uri)
    val scale = 768f / maxOf(photo.width, photo.height)
    val small = Bitmap.createScaledBitmap(photo, (photo.width * scale).toInt(), (photo.height * scale).toInt(), true)
    val segmenter = segmenter(false)
    val rough = try {
      toMat(Tasks.await(segmenter.process(InputImage.fromBitmap(small, 0))))
    } finally {
      segmenter.close()
    }
    if (!hasPerson(rough) || blur <= 0f) {
      photo.recycle()
      return uri to false
    }
    val guide = Mat()
    Utils.bitmapToMat(small, guide)
    if (small !== photo) small.recycle()
    Imgproc.cvtColor(guide, guide, Imgproc.COLOR_RGBA2RGB)
    val person = followEdges(guide, rough)
    val far = background(guide, person, blur)

    val rgba = Mat()
    Utils.bitmapToMat(photo, rgba)
    blend(rgba, person, far)
    Utils.matToBitmap(rgba, photo)
    for (m in listOf(rough, guide, person, far, rgba)) m.release()
    return Pictures.save(context, photo, quality, uri).also { photo.recycle() } to true
  }

  /** Guided filter: pulls the soft outline onto real edges in the picture, such as hair and shoulders. */
  private fun followEdges(rgb: Mat, rough: Mat): Mat {
    val guide = Mat()
    Imgproc.cvtColor(rgb, guide, Imgproc.COLOR_RGB2GRAY)
    guide.convertTo(guide, CvType.CV_32F, 1 / 255.0)
    val mask = Mat()
    Imgproc.resize(rough, mask, guide.size(), 0.0, 0.0, Imgproc.INTER_LINEAR)
    val box = { m: Mat -> Mat().also { Imgproc.blur(m, it, Size(17.0, 17.0)) } }
    val meanG = box(guide)
    val meanM = box(mask)
    val corrG = box(guide.mul(guide))
    val corrGM = box(guide.mul(mask))
    val varG = Mat().also { Core.subtract(corrG, meanG.mul(meanG), it) }
    val covGM = Mat().also { Core.subtract(corrGM, meanG.mul(meanM), it) }
    Core.add(varG, Scalar(1e-3), varG)
    val a = Mat().also { Core.divide(covGM, varG, it) }
    val b = Mat().also { Core.subtract(meanM, a.mul(meanG), it) }
    val out = Mat().also { Core.add(box(a).mul(guide), box(b), it) }
    // Push the middle values apart a little, so skin is fully sharp and the wall fully blurred.
    // Kept gentle: a steeper push gives a hard cut-out line around hair and shoulders.
    out.convertTo(out, CvType.CV_32F, 1.3, -0.15)
    Core.min(out, Scalar(1.0), out)
    Core.max(out, Scalar(0.0), out)
    return out
  }

  /** Blurs with a round shape and without letting the colours of the person leak out around them. */
  private fun background(rgb: Mat, person: Mat, blur: Float): Mat {
    val radius = (minOf(rgb.cols(), rgb.rows()) * (0.004 + 0.036 * blur)).toInt().coerceAtLeast(2)
    val size = 2 * radius + 1
    val disc = Mat.zeros(size, size, CvType.CV_32F)
    Imgproc.circle(disc, Point(radius.toDouble(), radius.toDouble()), radius, Scalar(1.0), -1)
    Core.divide(disc, Scalar(Core.sumElems(disc).`val`[0]), disc)

    val light = Mat()
    rgb.convertTo(light, CvType.CV_32FC3, 1 / 255.0)
    Core.pow(light, 3.0, light) // bright spots stay bright, as they do through a real lens
    val behind = Mat()
    Core.subtract(Mat.ones(person.size(), CvType.CV_32F), person, behind)
    Core.max(behind, Scalar(0.002), behind)
    val behind3 = Mat().also { Core.merge(listOf(behind, behind, behind), it) }
    Core.multiply(light, behind3, light)
    Imgproc.filter2D(light, light, -1, disc)
    Imgproc.filter2D(behind3, behind3, -1, disc)
    Core.divide(light, behind3, light)
    Core.pow(light, 1 / 3.0, light)
    val out = Mat()
    light.convertTo(out, CvType.CV_8UC3, 255.0)
    Imgproc.cvtColor(out, out, Imgproc.COLOR_RGB2RGBA)
    for (m in listOf(disc, light, behind, behind3)) m.release()
    return out
  }

  /** Works in bands: a whole 12 MP photo as decimal numbers would need several hundred MB. */
  private fun blend(rgba: Mat, person: Mat, far: Mat) {
    val soft = Mat()
    Imgproc.resize(person, soft, rgba.size(), 0.0, 0.0, Imgproc.INTER_LINEAR)
    // Feather the outline so sharp fades into blurred over a few pixels, like a real lens.
    val feather = (minOf(rgba.cols(), rgba.rows()) * 0.004).coerceAtLeast(1.5)
    Imgproc.GaussianBlur(soft, soft, Size(0.0, 0.0), feather)
    val back = Mat()
    Imgproc.resize(far, back, rgba.size(), 0.0, 0.0, Imgproc.INTER_CUBIC)
    var y = 0
    while (y < rgba.rows()) {
      val band = Rect(0, y, rgba.cols(), minOf(256, rgba.rows() - y))
      val near = rgba.submat(band)
      val keep = soft.submat(band)
      val rest = Mat()
      Core.subtract(Mat.ones(keep.size(), CvType.CV_32F), keep, rest)
      val mixed = Mat()
      Imgproc.blendLinear(near, back.submat(band), keep, rest, mixed)
      mixed.copyTo(near)
      rest.release()
      mixed.release()
      y += band.height
    }
    soft.release()
    back.release()
  }

  /** A small see-through picture for the live preview: blurred where there is no person, empty where there is. */
  fun livePreview(rgba: Mat, mask: Mat, blur: Float = 0.5f): Bitmap {
    val small = Mat()
    Imgproc.resize(rgba, small, Size(rgba.cols() / 2.0, rgba.rows() / 2.0), 0.0, 0.0, Imgproc.INTER_AREA)
    // Two box blurs look close to a round lens blur. 9 at the middle of the slider, as before.
    val box = (1 + 2 * Math.round(blur * 8)).toDouble()
    Imgproc.blur(small, small, Size(box, box))
    Imgproc.blur(small, small, Size(box, box))
    val alpha = Mat()
    Imgproc.resize(mask, alpha, small.size(), 0.0, 0.0, Imgproc.INTER_LINEAR)
    // Gentle slope plus a soft edge: no hard cut-out line around the person.
    alpha.convertTo(alpha, CvType.CV_8U, -255.0 * 1.2, 255.0 * 1.1)
    Imgproc.GaussianBlur(alpha, alpha, Size(0.0, 0.0), 2.5)
    Core.insertChannel(alpha, small, 3)
    val out = Bitmap.createBitmap(small.cols(), small.rows(), Bitmap.Config.ARGB_8888)
    Utils.matToBitmap(small, out, true)
    small.release()
    alpha.release()
    return out
  }
}
