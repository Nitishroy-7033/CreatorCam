package expo.modules.cameralooks

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Matrix
import android.net.Uri
import androidx.exifinterface.media.ExifInterface
import java.io.File
import java.io.FileOutputStream
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.UUID
import kotlin.math.roundToInt
import org.opencv.core.Mat
import org.opencv.core.MatOfInt
import org.opencv.core.Rect
import org.opencv.imgcodecs.Imgcodecs

/** Reading and writing pictures for the special modes. */
object Pictures {
  fun newFile(context: Context, extension: String) = File(context.cacheDir, "shot-${UUID.randomUUID()}.$extension")

  /** Reads a photo and turns it upright. */
  fun load(uri: String, options: BitmapFactory.Options? = null): Bitmap {
    val path = Uri.parse(uri).path ?: throw LookFailedException("Bad photo address")
    val raw = BitmapFactory.decodeFile(path, options) ?: throw LookFailedException("Could not read the photo")
    val exif = ExifInterface(path)
    if (exif.rotationDegrees == 0 && !exif.isFlipped) return raw
    val turn = Matrix().apply {
      if (exif.isFlipped) postScale(-1f, 1f)
      postRotate(exif.rotationDegrees.toFloat())
    }
    return Bitmap.createBitmap(raw, 0, 0, raw.width, raw.height, turn, true).also { if (it !== raw) raw.recycle() }
  }

  fun save(context: Context, picture: Bitmap, quality: Int, details: String? = null): String {
    val file = newFile(context, "jpg")
    FileOutputStream(file).use { picture.compress(Bitmap.CompressFormat.JPEG, quality, it) }
    addDetails(file, details)
    return Uri.fromFile(file).toString()
  }

  /** Saves an upright BGR picture. */
  fun save(context: Context, bgr: Mat, quality: Int, details: String? = null): String {
    val file = newFile(context, "jpg")
    val options = MatOfInt(Imgcodecs.IMWRITE_JPEG_QUALITY, quality)
    if (!Imgcodecs.imwrite(file.path, bgr, options)) throw LookFailedException("Could not save the photo")
    addDetails(file, details)
    return Uri.fromFile(file).toString()
  }

  /** Copies the camera details of the original photo, or at least writes the time, so galleries sort it right. */
  private fun addDetails(file: File, original: String?) {
    val new = ExifInterface(file.path)
    val old = original?.let { ExifInterface(Uri.parse(it).path!!) }
    for (tag in COPIED) old?.getAttribute(tag)?.let { new.setAttribute(tag, it) }
    if (new.getAttribute(ExifInterface.TAG_DATETIME_ORIGINAL) == null) {
      val now = SimpleDateFormat("yyyy:MM:dd HH:mm:ss", Locale.US).format(Date())
      new.setAttribute(ExifInterface.TAG_DATETIME_ORIGINAL, now)
      new.setAttribute(ExifInterface.TAG_DATETIME, now)
    }
    new.setAttribute(ExifInterface.TAG_ORIENTATION, "${ExifInterface.ORIENTATION_NORMAL}")
    new.saveAttributes()
  }

  /** The centre part with this shape (width divided by height), as the preview shows it, `zoom` times closer. */
  fun centre(width: Int, height: Int, shape: Float, zoom: Float): Rect {
    val whole = centre(width, height, shape)
    if (zoom <= 1.001f) return whole
    val w = (whole.width / zoom).roundToInt()
    val h = (whole.height / zoom).roundToInt()
    return Rect((width - w) / 2, (height - h) / 2, w, h)
  }

  /** The centre part with this shape (width divided by height), as the preview shows it. */
  fun centre(width: Int, height: Int, shape: Float): Rect {
    val current = width.toFloat() / height
    if (shape <= 0f || kotlin.math.abs(current - shape) < 0.01f) return Rect(0, 0, width, height)
    return if (current > shape) {
      val w = (height * shape).roundToInt()
      Rect((width - w) / 2, 0, w, height)
    } else {
      val h = (width / shape).roundToInt()
      Rect(0, (height - h) / 2, width, h)
    }
  }

  fun crop(picture: Bitmap, shape: Float, zoom: Float = 1f): Bitmap {
    val r = centre(picture.width, picture.height, shape, zoom)
    if (r.width == picture.width && r.height == picture.height) return picture
    return Bitmap.createBitmap(picture, r.x, r.y, r.width, r.height).also { picture.recycle() }
  }

  private val COPIED = arrayOf(
    ExifInterface.TAG_DATETIME,
    ExifInterface.TAG_DATETIME_ORIGINAL,
    ExifInterface.TAG_OFFSET_TIME_ORIGINAL,
    ExifInterface.TAG_MAKE,
    ExifInterface.TAG_MODEL,
    ExifInterface.TAG_EXPOSURE_TIME,
    ExifInterface.TAG_F_NUMBER,
    ExifInterface.TAG_PHOTOGRAPHIC_SENSITIVITY,
    ExifInterface.TAG_FOCAL_LENGTH
  )
}
