package expo.modules.cameralooks

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.ColorMatrix
import android.graphics.ColorMatrixColorFilter
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.Path
import android.net.Uri
import androidx.exifinterface.media.ExifInterface
import org.json.JSONObject
import org.opencv.android.Utils
import org.opencv.core.Core
import org.opencv.core.Mat
import org.opencv.core.Size
import org.opencv.imgproc.Imgproc
import java.io.File
import java.io.FileOutputStream
import kotlin.concurrent.thread
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sin
import kotlin.math.sqrt

/**
 * The photo editor of the gallery. The preview and the saved photo are made by the same steps, only the preview is
 * smaller, so what the user sees is what is saved.
 *
 * The recipe (JSON, made by photoRecipe.ts):
 * matrix, lut, lutAmount: the look and the Adjust values. turn (0, 90, 180, 270), flip, straighten (degrees),
 * crop ([x, y, width, height], 0 to 1, of the turned picture). highlights, shadows, sharpness, vignette (-50 to 50),
 * grain (0 to 50). texts (like the texts of the studio), strokes ({color, size, points: [x, y, x, y...]}).
 */
object PhotoEdit {
  /** The small picture of the last photo opened, so moving a slider does not read the file again. */
  private var small: Triple<String, Int, Bitmap>? = null
  private var count = 0

  fun preview(context: Context, uri: String, recipe: String, side: Int): String {
    val source = synchronized(this) {
      small?.takeIf { it.first == uri && it.second == side }?.third
        ?: load(context, uri, side).also { made -> small?.third?.recycle(); small = Triple(uri, side, made) }
    }
    val picture = render(source.copy(Bitmap.Config.ARGB_8888, true), JSONObject(recipe))
    val folder = File(context.cacheDir, "photo-edit").apply { mkdirs() }
    folder.listFiles()?.forEach { it.delete() } // only the newest is shown
    val file = File(folder, "preview-${count++}.jpg")
    FileOutputStream(file).use { picture.compress(Bitmap.CompressFormat.JPEG, 90, it) }
    picture.recycle()
    return Uri.fromFile(file).toString()
  }

  /** Saves the edited photo as a new photo, or over the old one, and gives its address. */
  fun save(context: Context, uri: String, recipe: String, replace: Boolean, quality: Int): String {
    val picture = render(load(context, uri, 8192), JSONObject(recipe))
    try {
      if (replace) {
        Gallery.replacePhoto(context, uri, picture, quality)
        return uri
      }
      val name = "IMG_EDIT_${System.currentTimeMillis()}.jpg"
      return Gallery.addPhoto(context, picture, quality, name, uri)
    } finally {
      picture.recycle()
    }
  }

  fun forget() = synchronized(this) {
    small?.third?.recycle()
    small = null
  }

  /** The photo upright, with its long side at most `side`. */
  private fun load(context: Context, uri: String, side: Int): Bitmap {
    val parsed = Uri.parse(uri)
    val resolver = context.contentResolver
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    resolver.openInputStream(parsed)?.use { BitmapFactory.decodeStream(it, null, bounds) }
    if (bounds.outWidth <= 0) throw LookFailedException("This photo cannot be opened")
    var sample = 1
    while (max(bounds.outWidth, bounds.outHeight) / (sample * 2) >= side) sample *= 2
    val options = BitmapFactory.Options().apply { inSampleSize = sample; inMutable = true }
    var picture = resolver.openInputStream(parsed)?.use { BitmapFactory.decodeStream(it, null, options) } ?: throw LookFailedException("Could not read the photo")
    val longest = max(picture.width, picture.height)
    if (longest > side) {
      val k = side.toFloat() / longest
      picture = Bitmap.createScaledBitmap(picture, (picture.width * k).toInt().coerceAtLeast(1), (picture.height * k).toInt().coerceAtLeast(1), true).also { if (it !== picture) picture.recycle() }
    }
    val exif = runCatching { resolver.openInputStream(parsed)?.use { ExifInterface(it) } }.getOrNull()
    if (exif == null || (exif.rotationDegrees == 0 && !exif.isFlipped)) return picture
    val turn = Matrix().apply {
      if (exif.isFlipped) postScale(-1f, 1f)
      postRotate(exif.rotationDegrees.toFloat())
    }
    return Bitmap.createBitmap(picture, 0, 0, picture.width, picture.height, turn, true).also { if (it !== picture) picture.recycle() }
  }

  /** Runs every step of the recipe. Takes the picture over: it may be recycled. */
  private fun render(start: Bitmap, r: JSONObject): Bitmap {
    var p = start
    fun swap(next: Bitmap) {
      if (next !== p) p.recycle()
      p = next
    }
    val turn = r.optInt("turn", 0)
    if (turn % 360 != 0 || r.optBoolean("flip")) {
      val m = Matrix().apply {
        if (r.optBoolean("flip")) postScale(-1f, 1f)
        postRotate(turn.toFloat())
      }
      swap(Bitmap.createBitmap(p, 0, 0, p.width, p.height, m, true))
    }
    val angle = r.optDouble("straighten", 0.0)
    if (abs(angle) > 0.01) swap(straighten(p, angle))
    r.optJSONArray("crop")?.let { c ->
      val x = (c.getDouble(0) * p.width).toInt().coerceIn(0, p.width - 1)
      val y = (c.getDouble(1) * p.height).toInt().coerceIn(0, p.height - 1)
      val w = (c.getDouble(2) * p.width).toInt().coerceIn(1, p.width - x)
      val h = (c.getDouble(3) * p.height).toInt().coerceIn(1, p.height - y)
      if (w < p.width || h < p.height) swap(Bitmap.createBitmap(p, x, y, w, h))
    }
    if (!p.isMutable) swap(p.copy(Bitmap.Config.ARGB_8888, true))

    val matrix = r.optJSONArray("matrix")?.let { m -> FloatArray(m.length()) { m.getDouble(it).toFloat() } }
    val lut = if (r.isNull("lut")) null else r.optString("lut").takeIf { it.isNotEmpty() }?.let { Lut.load(it) }
    if (lut != null) {
      lut.paint(p, r.optDouble("lutAmount", 1.0).toFloat(), matrix)
    } else if (matrix != null) {
      val out = Bitmap.createBitmap(p.width, p.height, Bitmap.Config.ARGB_8888)
      Canvas(out).drawBitmap(p, 0f, 0f, Paint().apply { colorFilter = ColorMatrixColorFilter(ColorMatrix(matrix)) })
      swap(out)
    }

    val sharp = r.optDouble("sharpness", 0.0)
    if (abs(sharp) > 0.5) sharpen(p, sharp / 50)
    tone(p, r.optDouble("highlights", 0.0) / 50, r.optDouble("shadows", 0.0) / 50, r.optDouble("vignette", 0.0) / 50, r.optDouble("grain", 0.0) / 50)

    val canvas = Canvas(p)
    r.optJSONArray("strokes")?.let { list ->
      val short = min(p.width, p.height)
      for (i in 0 until list.length()) {
        val s = list.getJSONObject(i)
        val points = s.getJSONArray("points")
        if (points.length() < 2) continue
        val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
          color = Color.parseColor(s.getString("color"))
          style = Paint.Style.STROKE
          strokeWidth = (s.getDouble("size") * short).toFloat()
          strokeCap = Paint.Cap.ROUND
          strokeJoin = Paint.Join.ROUND
        }
        val path = Path().apply {
          moveTo((points.getDouble(0) * p.width).toFloat(), (points.getDouble(1) * p.height).toFloat())
          var k = 2
          while (k + 1 < points.length()) {
            lineTo((points.getDouble(k) * p.width).toFloat(), (points.getDouble(k + 1) * p.height).toFloat())
            k += 2
          }
          if (points.length() == 2) lineTo((points.getDouble(0) * p.width).toFloat() + 0.1f, (points.getDouble(1) * p.height).toFloat())
        }
        canvas.drawPath(path, paint)
      }
    }
    r.optJSONArray("texts")?.let { list ->
      for (i in 0 until list.length()) {
        val t = list.getJSONObject(i)
        if (t.getString("text").isBlank()) continue
        val text = EditPlan.Text(
          t.getString("text"), 0.0, 1.0, t.getDouble("x").toFloat(), t.getDouble("y").toFloat(), t.getDouble("scale").toFloat(),
          t.getDouble("turn").toFloat(), t.getString("font"), Color.parseColor(t.getString("color")),
          if (t.isNull("back")) null else Color.parseColor(t.getString("back")), t.getString("align"),
        )
        val (picture, smaller) = EditExport.draw(text, p.width, p.height)
        canvas.save()
        canvas.translate(text.x * p.width, text.y * p.height)
        canvas.rotate(text.turn)
        canvas.scale(1 / smaller, 1 / smaller)
        canvas.drawBitmap(picture, -picture.width / 2f, -picture.height / 2f, Paint(Paint.FILTER_BITMAP_FLAG or Paint.ANTI_ALIAS_FLAG))
        canvas.restore()
        picture.recycle()
      }
    }
    return p
  }

  /** Turns the picture a little and makes it just big enough that no empty corner shows. */
  private fun straighten(p: Bitmap, degrees: Double): Bitmap {
    val a = Math.toRadians(abs(degrees))
    val w = p.width.toDouble()
    val h = p.height.toDouble()
    val grow = max((w * cos(a) + h * sin(a)) / w, (w * sin(a) + h * cos(a)) / h).toFloat()
    val out = Bitmap.createBitmap(p.width, p.height, Bitmap.Config.ARGB_8888)
    Canvas(out).apply {
      translate(p.width / 2f, p.height / 2f)
      rotate(degrees.toFloat())
      scale(grow, grow)
      drawBitmap(p, -p.width / 2f, -p.height / 2f, Paint(Paint.FILTER_BITMAP_FLAG or Paint.ANTI_ALIAS_FLAG))
    }
    return out
  }

  /** Above 0 sharper (unsharp mask), below 0 softer. */
  private fun sharpen(p: Bitmap, amount: Double) {
    val image = Mat()
    val soft = Mat()
    Utils.bitmapToMat(p, image)
    val sigma = min(p.width, p.height) / 700.0 + 0.8
    Imgproc.GaussianBlur(image, soft, Size(0.0, 0.0), sigma)
    if (amount > 0) Core.addWeighted(image, 1 + amount * 1.5, soft, -amount * 1.5, 0.0, image)
    else Core.addWeighted(image, 1 + amount, soft, -amount, 0.0, image)
    Utils.matToBitmap(image, p)
    image.release()
    soft.release()
  }

  /** Highlights, shadows, vignette and grain, in one pass over the pixels on every core. */
  private fun tone(p: Bitmap, highlights: Double, shadows: Double, vignette: Double, grain: Double) {
    if (abs(highlights) < 0.01 && abs(shadows) < 0.01 && abs(vignette) < 0.01 && grain < 0.01) return
    val w = p.width
    val h = p.height
    val cores = Runtime.getRuntime().availableProcessors().coerceIn(1, 8)
    val rows = (h + cores - 1) / cores
    val far = sqrt((w / 2.0) * (w / 2.0) + (h / 2.0) * (h / 2.0))
    // Grain is as big on a small preview as on the full photo: one grain is a block of pixels.
    val block = max(1, min(w, h) / 1400)
    (0 until cores).map { core ->
      thread {
        val line = IntArray(w)
        for (y in core * rows until min(h, (core + 1) * rows)) {
          p.getPixels(line, 0, w, 0, y, w, 1)
          for (x in 0 until w) {
            val c = line[x]
            var r = ((c shr 16) and 0xff) / 255.0
            var g = ((c shr 8) and 0xff) / 255.0
            var b = (c and 0xff) / 255.0
            val light = 0.299 * r + 0.587 * g + 0.114 * b
            var add = 0.0
            if (shadows != 0.0) add += shadows * 0.35 * (1 - light) * (1 - light)
            if (highlights != 0.0) add += highlights * 0.3 * light * light
            var times = 1.0
            if (vignette != 0.0) {
              val dx = x - w / 2.0
              val dy = y - h / 2.0
              val d = sqrt(dx * dx + dy * dy) / far
              val edge = ((d - 0.35) / 0.65).coerceIn(0.0, 1.0)
              times = 1 - vignette * 0.65 * edge * edge * (3 - 2 * edge)
            }
            if (grain > 0) {
              var n = (x / block) * 73856093 xor (y / block) * 19349663
              n = n xor (n shl 13)
              n = n xor (n ushr 17)
              n = n xor (n shl 5)
              add += ((n and 0xffff) / 65535.0 - 0.5) * grain * 0.22
            }
            r = ((r + add) * times).coerceIn(0.0, 1.0)
            g = ((g + add) * times).coerceIn(0.0, 1.0)
            b = ((b + add) * times).coerceIn(0.0, 1.0)
            line[x] = (c and 0xff000000.toInt()) or ((r * 255 + 0.5).toInt() shl 16) or ((g * 255 + 0.5).toInt() shl 8) or (b * 255 + 0.5).toInt()
          }
          p.setPixels(line, 0, w, 0, y, w, 1)
        }
      }
    }.forEach { it.join() }
  }
}
