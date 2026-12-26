package expo.modules.cameralooks

import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Shader
import android.net.Uri
import android.os.Build
import android.provider.DocumentsContract
import android.provider.MediaStore
import expo.modules.kotlin.activityresult.AppContextActivityResultContract
import java.io.File
import java.io.FileOutputStream
import java.util.UUID

/** Opens the phone's own picker for a picture ("image") or a colour table ("cube"). Gives the address or null. */
class PickFile : AppContextActivityResultContract<String, String?> {
  override fun createIntent(context: Context, input: String): Intent = when {
    // .cube files have no agreed kind, so every file is offered and the content is checked afterwards.
    input == "cube" -> Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*")
      .putExtra(DocumentsContract.EXTRA_INITIAL_URI, DocumentsContract.buildDocumentUri("com.android.externalstorage.documents", "primary:Download"))
    Build.VERSION.SDK_INT >= 33 -> Intent(MediaStore.ACTION_PICK_IMAGES).setType("image/*")
    else -> Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType("image/*")
  }

  override fun parseResult(input: String, resultCode: Int, intent: Intent?): String? = intent?.data?.toString()
}

/** Pictures behind the camera in Image Background. */
object Backdrops {
  /** Large enough for a 4K video, and small enough for the memory of a phone. */
  private const val LONGEST = 3840

  /** Copies a picked picture into the app, upright, because the original may be moved or deleted later. */
  fun keep(context: Context, uri: Uri): String {
    val folder = File(context.filesDir, "backdrops").apply { mkdirs() }
    val file = File(folder, "${UUID.randomUUID()}.jpg")
    context.contentResolver.openInputStream(uri)?.use { from -> file.outputStream().use { from.copyTo(it) } }
      ?: throw LookFailedException("The picture could not be opened")
    try {
      val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
      BitmapFactory.decodeFile(file.path, bounds)
      if (bounds.outWidth <= 0) throw LookFailedException("This file is not a picture")
      val options = BitmapFactory.Options().apply {
        inSampleSize = 1
        while (maxOf(bounds.outWidth, bounds.outHeight) / (inSampleSize * 2) >= LONGEST) inSampleSize *= 2
      }
      val upright = Pictures.load(Uri.fromFile(file).toString(), options)
      val scale = LONGEST.toFloat() / maxOf(upright.width, upright.height)
      val fitting = if (scale >= 1) upright
      else Bitmap.createScaledBitmap(upright, (upright.width * scale).toInt(), (upright.height * scale).toInt(), true).also { upright.recycle() }
      FileOutputStream(file).use { fitting.compress(Bitmap.CompressFormat.JPEG, 95, it) }
      fitting.recycle()
    } catch (e: Throwable) {
      file.delete()
      throw e as? LookFailedException ?: LookFailedException("The picture could not be read", e)
    }
    // Only the newest picture is used, so older ones go.
    folder.listFiles()?.forEach { if (it != file) it.delete() }
    return Uri.fromFile(file).toString()
  }

  fun load(uri: String): Bitmap? = if (uri.isEmpty()) null else BitmapFactory.decodeFile(Uri.parse(uri).path)

  /** Shown until a picture is picked. */
  fun plain(): Bitmap = Bitmap.createBitmap(540, 960, Bitmap.Config.ARGB_8888).also {
    val colours = intArrayOf(0xFF2B5876.toInt(), 0xFF4E4376.toInt(), 0xFFE07A5F.toInt())
    val paint = Paint(Paint.DITHER_FLAG).apply { shader = LinearGradient(0f, 0f, 540f, 960f, colours, null, Shader.TileMode.CLAMP) }
    Canvas(it).drawPaint(paint)
  }
}
