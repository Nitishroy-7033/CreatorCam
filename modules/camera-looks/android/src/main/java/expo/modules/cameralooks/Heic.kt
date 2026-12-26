package expo.modules.cameralooks

import android.content.Context
import android.graphics.BitmapFactory
import android.media.MediaCodecList
import android.net.Uri
import android.os.Build
import android.util.Log
import androidx.exifinterface.media.ExifInterface
import androidx.heifwriter.HeifWriter
import java.io.DataInputStream
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/** Saves a finished JPEG photo again as HEIC: about the same look in a smaller file. */
object Heic {
  private const val TAG = "Heic"
  private const val WAIT_MS = 15_000L
  private const val OLD_MS = 10 * 60_000L

  /** Needs Android 9 and a part that makes H.265 pictures. */
  val isPossible by lazy {
    Build.VERSION.SDK_INT >= 28 && MediaCodecList(MediaCodecList.REGULAR_CODECS).codecInfos.any { it.isEncoder && it.supportedTypes.any { t -> t.equals("video/hevc", true) || t.equals("image/vnd.android.heic", true) } }
  }

  /** One at a time: a large photo takes a lot of memory while it is open. */
  @Synchronized
  fun convert(context: Context, uri: String, quality: Int): String {
    if (!isPossible) throw LookFailedException("This phone cannot make HEIC photos")
    val began = System.currentTimeMillis()
    // The gallery has its own copy of earlier ones.
    context.cacheDir.listFiles { f -> f.extension == "heic" && began - f.lastModified() > OLD_MS }?.forEach { it.delete() }
    val path = Uri.parse(uri).path ?: throw LookFailedException("Bad photo address")
    val exif = ExifInterface(path)
    if (exif.getAttribute(ExifInterface.TAG_DATETIME_ORIGINAL) == null) {
      // Photo mode gives a file without details. With no time in it, a gallery cannot sort it by when it was taken.
      val now = SimpleDateFormat("yyyy:MM:dd HH:mm:ss", Locale.US).format(Date(File(path).lastModified()))
      exif.setAttribute(ExifInterface.TAG_DATETIME_ORIGINAL, now)
      exif.setAttribute(ExifInterface.TAG_DATETIME, now)
      runCatching { exif.saveAttributes() }.onFailure { Log.w(TAG, "The time was not added", it) }
    }
    // The file can say "turn me", which needs no second copy of the picture. It cannot say "mirror me".
    val turn = if (exif.isFlipped) 0 else exif.rotationDegrees
    val picture = if (exif.isFlipped) Pictures.load(uri) else BitmapFactory.decodeFile(path) ?: throw LookFailedException("Could not read the photo")
    val file = Pictures.newFile(context, "heic")
    try {
      HeifWriter.Builder(file.path, picture.width, picture.height, HeifWriter.INPUT_MODE_BITMAP)
        .setQuality(quality.coerceIn(1, 100))
        .setRotation(turn)
        .build()
        .use { writer ->
          writer.start()
          writer.addBitmap(picture)
          details(path)?.let { writer.addExifData(0, it, 0, it.size) }
          writer.stop(WAIT_MS)
        }
      if (file.length() == 0L) throw LookFailedException("The phone made an empty photo")
      Log.i(TAG, "${picture.width}x${picture.height}, ${File(path).length() / 1024} KB became ${file.length() / 1024} KB in ${System.currentTimeMillis() - began} ms")
      return Uri.fromFile(file).toString()
    } catch (e: Throwable) {
      file.delete()
      throw e as? LookFailedException ?: LookFailedException("The photo could not be saved as HEIC: ${e.message}", e)
    } finally {
      picture.recycle()
    }
  }

  /** The camera details (time, lens, exposure) exactly as they stand in the JPEG, but saying the picture is upright. */
  private fun details(path: String): ByteArray? = runCatching {
    DataInputStream(File(path).inputStream().buffered()).use { exifBlock(it) }?.also { setUpright(it) }
  }.onFailure { Log.w(TAG, "The camera details were not copied", it) }.getOrNull()

  /** The part of a JPEG that starts with "Exif", or null when it has none. */
  internal fun exifBlock(jpeg: DataInputStream): ByteArray? {
    if (jpeg.readUnsignedShort() != 0xFFD8) return null
    while (true) {
      val marker = jpeg.readUnsignedShort()
      // The picture itself starts here, so no details follow.
      if (marker == 0xFFDA || marker shr 8 != 0xFF) return null
      val block = ByteArray(jpeg.readUnsignedShort() - 2).also { jpeg.readFully(it) }
      if (marker == 0xFFE1 && block.size > 14 && String(block, 0, 4, Charsets.US_ASCII) == "Exif") return block
    }
  }

  /** The turn is already told by the HEIC file itself. Told twice, some galleries would turn the photo twice. */
  internal fun setUpright(exif: ByteArray) {
    val start = 6 // after "Exif" and two zeros
    val little = exif[start] == 'I'.code.toByte()
    fun byte(at: Int) = exif[start + at].toInt() and 0xFF
    fun short(at: Int) = if (little) byte(at) or (byte(at + 1) shl 8) else (byte(at) shl 8) or byte(at + 1)
    fun int(at: Int) = if (little) short(at) or (short(at + 2) shl 16) else (short(at) shl 16) or short(at + 2)
    val list = int(4)
    for (i in 0 until short(list)) {
      val entry = list + 2 + i * 12
      if (short(entry) != 0x0112) continue
      // Cameras store the number in two bytes, Android's own writer in four.
      val size = if (short(entry + 2) == 4) 4 else 2
      for (j in 0 until size) exif[start + entry + 8 + j] = 0
      exif[start + entry + 8 + if (little) 0 else size - 1] = 1
      return
    }
  }
}
