package expo.modules.cameralooks

import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.ImageDecoder
import android.graphics.Matrix
import android.media.MediaCodec
import android.media.MediaExtractor
import android.media.MediaFormat
import android.media.MediaMetadataRetriever
import android.media.MediaRecorder
import android.net.Uri
import android.os.Build
import android.os.SystemClock
import android.provider.MediaStore
import android.provider.OpenableColumns
import androidx.exifinterface.media.ExifInterface
import expo.modules.kotlin.activityresult.AppContextActivityResultContract
import java.io.File
import java.io.FileOutputStream
import java.nio.ByteOrder
import java.util.UUID
import kotlin.math.abs
import kotlin.math.ceil

/** Lets the person pick several videos and photos ("media"), or one sound ("audio"). Gives their addresses, one per line. */
class PickMedia : AppContextActivityResultContract<String, String?> {
  override fun createIntent(context: Context, input: String): Intent = when {
    input == "audio" -> Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("audio/*")
    Build.VERSION.SDK_INT >= 33 -> Intent(MediaStore.ACTION_PICK_IMAGES).putExtra(MediaStore.EXTRA_PICK_IMAGES_MAX, minOf(30, MediaStore.getPickImagesMaxLimit()))
    else -> Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*")
      .putExtra(Intent.EXTRA_MIME_TYPES, arrayOf("video/*", "image/*")).putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
  }

  override fun parseResult(input: String, resultCode: Int, intent: Intent?): String? {
    val many = intent?.clipData?.let { all -> (0 until all.itemCount).mapNotNull { all.getItemAt(it).uri } }
    return (many ?: listOfNotNull(intent?.data)).map { it.toString() }.distinct().joinToString("\n").ifEmpty { null }
  }
}

/** Files for the video editor: what is in them, their small pictures, their sound as a wave, and voice recordings. */
object EditMedia {
  private fun folder(context: Context) = File(context.filesDir, "studio").apply { mkdirs() }

  private fun cache(context: Context, uri: Uri) = File(context.cacheDir, "studio/${UUID.nameUUIDFromBytes(uri.toString().toByteArray())}").apply { mkdirs() }

  /** Keeps the right to read a picked file after the app restarts. When the phone refuses, the file is copied into the app. */
  fun keep(context: Context, uri: Uri): Uri {
    if (uri.scheme != "content") return uri
    if (runCatching { context.contentResolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION) }.isSuccess) return uri
    val ending = android.webkit.MimeTypeMap.getSingleton().getExtensionFromMimeType(context.contentResolver.getType(uri)) ?: "bin"
    val copy = File(folder(context), "${UUID.randomUUID()}.$ending")
    try {
      (context.contentResolver.openInputStream(uri) ?: throw LookFailedException("The file could not be opened")).use { from -> copy.outputStream().use { from.copyTo(it) } }
    } catch (e: Exception) {
      copy.delete()
      throw e
    }
    return Uri.fromFile(copy)
  }

  /** What is in a file. Fails when it is missing or cannot be used. */
  fun probe(context: Context, uri: Uri): Map<String, Any> {
    val name = (if (uri.scheme == "content") context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { if (it.moveToFirst()) it.getString(0) else null } else uri.lastPathSegment)
      ?.substringBeforeLast('.') ?: "File"
    // A file of the app itself has no type, only an ending.
    val type = context.contentResolver.getType(uri) ?: android.webkit.MimeTypeMap.getSingleton().getMimeTypeFromExtension(uri.lastPathSegment?.substringAfterLast('.', "")?.lowercase())
    if (type?.startsWith("image/") == true) {
      val size = BitmapFactory.Options().apply { inJustDecodeBounds = true }
      context.contentResolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, size) }
      if (size.outWidth <= 0) throw LookFailedException("This photo cannot be opened")
      val turned = context.contentResolver.openInputStream(uri)?.use { ExifInterface(it).rotationDegrees } ?: 0
      val side = turned % 180 != 0
      return mapOf("uri" to uri.toString(), "kind" to "photo", "name" to name, "seconds" to 0.0,
        "width" to if (side) size.outHeight else size.outWidth, "height" to if (side) size.outWidth else size.outHeight)
    }
    val reader = MediaMetadataRetriever()
    try {
      reader.setDataSource(context, uri)
      val number = { key: Int -> reader.extractMetadata(key)?.toIntOrNull() ?: 0 }
      val video = reader.extractMetadata(MediaMetadataRetriever.METADATA_KEY_HAS_VIDEO) != null
      val width = number(MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH)
      val height = number(MediaMetadataRetriever.METADATA_KEY_VIDEO_HEIGHT)
      val side = number(MediaMetadataRetriever.METADATA_KEY_VIDEO_ROTATION) % 180 != 0
      val seconds = number(MediaMetadataRetriever.METADATA_KEY_DURATION) / 1000.0
      if (seconds <= 0) throw LookFailedException("This file is empty or damaged")
      return mapOf("uri" to uri.toString(), "kind" to if (video) "video" else "audio", "name" to name, "seconds" to seconds,
        "width" to if (side) height else width, "height" to if (side) width else height)
    } catch (e: LookFailedException) {
      throw e
    } catch (e: Exception) {
      throw LookFailedException("This file cannot be opened", e)
    } finally {
      reader.release()
    }
  }

  /** Small pictures spread evenly over a video, at most 60. Made once, then kept in the cache. */
  fun frames(context: Context, uri: Uri): Map<String, Any> {
    val folder = cache(context, uri)
    val reader = MediaMetadataRetriever()
    try {
      reader.setDataSource(context, uri)
      val seconds = (reader.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)?.toLongOrNull() ?: 0L) / 1000.0
      val step = maxOf(1.0, seconds / 60)
      val list = (0 until ceil(seconds / step).toInt().coerceAtLeast(1)).map { i ->
        val file = File(folder, "$i.jpg")
        if (!file.exists()) {
          val at = (i * step * 1_000_000).toLong()
          val frame = if (Build.VERSION.SDK_INT >= 27) reader.getScaledFrameAtTime(at, MediaMetadataRetriever.OPTION_CLOSEST_SYNC, 160, 160) else reader.getFrameAtTime(at)
          frame?.let { made ->
            val half = File(folder, "$i.part")
            FileOutputStream(half).use { made.compress(Bitmap.CompressFormat.JPEG, 75, it) }
            half.renameTo(file)
            made.recycle()
          }
        }
        if (file.exists()) Uri.fromFile(file).toString() else ""
      }
      return mapOf("step" to step, "pictures" to list)
    } catch (e: Exception) {
      throw LookFailedException("This video cannot be opened", e)
    } finally {
      reader.release()
    }
  }

  /** One sharp picture of a video at this second, for the Export page. */
  fun cover(context: Context, uri: Uri, seconds: Double): String {
    val file = File(cache(context, uri), "cover-${(seconds * 1000).toLong()}.jpg")
    if (file.exists()) return Uri.fromFile(file).toString()
    val reader = MediaMetadataRetriever()
    try {
      reader.setDataSource(context, uri)
      val at = (seconds * 1_000_000).toLong()
      val frame = (if (Build.VERSION.SDK_INT >= 27) reader.getScaledFrameAtTime(at, MediaMetadataRetriever.OPTION_CLOSEST, 960, 960) else reader.getFrameAtTime(at, MediaMetadataRetriever.OPTION_CLOSEST))
        ?: throw LookFailedException("This video has no picture here")
      FileOutputStream(file).use { frame.compress(Bitmap.CompressFormat.JPEG, 88, it) }
      frame.recycle()
      return Uri.fromFile(file).toString()
    } catch (e: LookFailedException) {
      throw e
    } catch (e: Exception) {
      throw LookFailedException("This video cannot be opened", e)
    } finally {
      reader.release()
    }
  }

  private const val PER_SECOND = 10

  /** Whether a file has a sound track. */
  fun hasSound(context: Context, uri: Uri): Boolean {
    val reader = MediaExtractor()
    return try {
      reader.setDataSource(context, uri, null)
      (0 until reader.trackCount).any { reader.getTrackFormat(it).getString(MediaFormat.KEY_MIME)?.startsWith("audio/") == true }
    } catch (e: Exception) {
      false
    } finally {
      reader.release()
    }
  }

  /**
   * Reads the sound of a file from start to end. `use` gets each piece with its time in seconds, the values a second and
   * the number of channels, and gives false to stop. Gives false when the file has no sound.
   */
  fun decode(context: Context, uri: Uri, use: (ShortArray, Double, Int, Int) -> Boolean): Boolean {
    val reader = MediaExtractor()
    var decoder: MediaCodec? = null
    try {
      reader.setDataSource(context, uri, null)
      val track = (0 until reader.trackCount).firstOrNull { reader.getTrackFormat(it).getString(MediaFormat.KEY_MIME)?.startsWith("audio/") == true } ?: return false
      reader.selectTrack(track)
      val format = reader.getTrackFormat(track)
      val codec = MediaCodec.createDecoderByType(format.getString(MediaFormat.KEY_MIME)!!).also { decoder = it }
      codec.configure(format, null, null, 0)
      codec.start()
      val info = MediaCodec.BufferInfo()
      var fed = false
      while (true) {
        // As much as it takes at once: a decoder that waits for each piece is many times slower.
        while (!fed) {
          val i = codec.dequeueInputBuffer(0)
          if (i < 0) break
          val size = reader.readSampleData(codec.getInputBuffer(i)!!, 0)
          fed = size < 0
          codec.queueInputBuffer(i, 0, maxOf(size, 0), maxOf(reader.sampleTime, 0), if (fed) MediaCodec.BUFFER_FLAG_END_OF_STREAM else 0)
          reader.advance()
        }
        val o = codec.dequeueOutputBuffer(info, 5000)
        if (o < 0) continue
        val buffer = codec.getOutputBuffer(o)!!.order(ByteOrder.nativeOrder()).asShortBuffer()
        val sound = ShortArray(buffer.remaining()).also { buffer.get(it) }
        val made = codec.outputFormat
        codec.releaseOutputBuffer(o, false)
        if (!use(sound, info.presentationTimeUs / 1_000_000.0, made.getInteger(MediaFormat.KEY_SAMPLE_RATE), made.getInteger(MediaFormat.KEY_CHANNEL_COUNT))) return true
        if (info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM != 0) return true
      }
    } catch (e: LookFailedException) {
      throw e
    } catch (e: Exception) {
      throw LookFailedException("The sound of this file cannot be read", e)
    } finally {
      runCatching { decoder?.release() }
      reader.release()
    }
  }

  /** Puts a finished sound into the Music folder of the phone and gives its address. */
  fun saveSound(context: Context, uri: Uri, name: String): String {
    if (Build.VERSION.SDK_INT < 29) throw LookFailedException("Saving only the sound needs Android 10 or newer")
    val values = android.content.ContentValues().apply {
      put(MediaStore.Audio.Media.DISPLAY_NAME, "$name.m4a")
      put(MediaStore.Audio.Media.MIME_TYPE, "audio/mp4")
      put(MediaStore.Audio.Media.RELATIVE_PATH, "Music/Creator Camera")
      put(MediaStore.Audio.Media.IS_PENDING, 1)
    }
    val store = context.contentResolver
    val place = store.insert(MediaStore.Audio.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY), values) ?: throw LookFailedException("The sound could not be saved")
    try {
      store.openOutputStream(place)!!.use { out -> File(uri.path!!).inputStream().use { it.copyTo(out) } }
      store.update(place, android.content.ContentValues().apply { put(MediaStore.Audio.Media.IS_PENDING, 0) }, null, null)
      return place.toString()
    } catch (e: Exception) {
      runCatching { store.delete(place, null, null) }
      throw LookFailedException("The sound could not be saved", e)
    }
  }

  /** The loudest point of every tenth of a second, 0 to 1. */
  fun wave(context: Context, uri: Uri): List<Double> {
    val kept = File(cache(context, uri), "wave2")
    if (kept.exists()) return kept.readBytes().map { (it.toInt() and 255) / 255.0 }
    val peaks = ArrayList<Int>()
    val found = decode(context, uri) { sound, time, rate, channels ->
      // Every 8th value is enough to draw it. One piece can be longer than a tenth of a second.
      for (n in sound.indices step 8) {
        val place = ((time + n.toDouble() / (rate * channels)) * PER_SECOND).toInt().coerceAtLeast(0)
        while (peaks.size <= place) peaks += 0
        peaks[place] = maxOf(peaks[place], abs(sound[n].toInt()))
      }
      true
    }
    if (!found) return emptyList()
    val top = maxOf(peaks.maxOrNull() ?: 1, 1)
    kept.writeBytes(ByteArray(peaks.size) { (peaks[it] * 255 / top).toByte() })
    return peaks.map { it.toDouble() / top }
  }

  /** A photo, upright, with its long side at most this many pixels. */
  fun photo(context: Context, uri: Uri, most: Int): Bitmap {
    if (Build.VERSION.SDK_INT >= 28) {
      return ImageDecoder.decodeBitmap(ImageDecoder.createSource(context.contentResolver, uri)) { decoder, info, _ ->
        val scale = minOf(1f, most.toFloat() / maxOf(info.size.width, info.size.height))
        decoder.setTargetSize((info.size.width * scale).toInt().coerceAtLeast(1), (info.size.height * scale).toInt().coerceAtLeast(1))
      }
    }
    val open = { context.contentResolver.openInputStream(uri) ?: throw LookFailedException("The photo could not be opened") }
    val size = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    open().use { BitmapFactory.decodeStream(it, null, size) }
    val options = BitmapFactory.Options().apply { inSampleSize = generateSequence(1) { it * 2 }.first { maxOf(size.outWidth, size.outHeight) / it <= most } }
    val picture = open().use { BitmapFactory.decodeStream(it, null, options) } ?: throw LookFailedException("The photo could not be opened")
    val turned = open().use { ExifInterface(it).rotationDegrees }
    return if (turned == 0) picture else Bitmap.createBitmap(picture, 0, 0, picture.width, picture.height, Matrix().apply { postRotate(turned.toFloat()) }, true)
  }

  private var recorder: MediaRecorder? = null
  private var recording: File? = null
  private var recordingSince = 0L

  @Synchronized fun startVoice(context: Context) {
    stopVoice(false)
    val file = File(folder(context), "voice-${UUID.randomUUID()}.m4a")
    @Suppress("DEPRECATION")
    val r = if (Build.VERSION.SDK_INT >= 31) MediaRecorder(context) else MediaRecorder()
    try {
      r.setAudioSource(MediaRecorder.AudioSource.MIC)
      r.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4)
      r.setAudioEncoder(MediaRecorder.AudioEncoder.AAC)
      r.setAudioSamplingRate(48_000)
      r.setAudioEncodingBitRate(128_000)
      r.setOutputFile(file.path)
      r.prepare()
      r.start()
    } catch (e: Exception) {
      r.release()
      file.delete()
      throw LookFailedException("The microphone could not be started. Check that the app may use it.", e)
    }
    recorder = r
    recording = file
    recordingSince = SystemClock.elapsedRealtime()
  }

  /** Ends the recording. Null when nothing useful was recorded, or when it should be thrown away. */
  @Synchronized fun stopVoice(use: Boolean): String? {
    val r = recorder ?: return null
    val file = recording
    recorder = null
    recording = null
    val good = runCatching { r.stop() }.isSuccess && SystemClock.elapsedRealtime() - recordingSince > 300
    r.release()
    if (good && use && file != null) return Uri.fromFile(file).toString()
    file?.delete()
    return null
  }

  /** How loud the recording is now, 0 to 1. */
  @Synchronized fun voiceLevel(): Double = runCatching { (recorder?.maxAmplitude ?: 0) / 32767.0 }.getOrDefault(0.0)
}
