package expo.modules.cameralooks

import android.content.Context
import android.graphics.Bitmap
import android.media.MediaCodec
import android.media.MediaExtractor
import android.media.MediaFormat
import android.media.MediaMetadataRetriever
import android.media.MediaMuxer
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.util.Log
import androidx.annotation.OptIn
import androidx.media3.common.MediaItem
import androidx.media3.common.util.UnstableApi
import androidx.media3.effect.Presentation
import androidx.media3.transformer.Composition
import androidx.media3.transformer.DefaultEncoderFactory
import androidx.media3.transformer.EditedMediaItem
import androidx.media3.transformer.EditedMediaItemSequence
import androidx.media3.transformer.Effects
import androidx.media3.transformer.ExportException
import androidx.media3.transformer.ExportResult
import androidx.media3.transformer.ProgressHolder
import androidx.media3.transformer.Transformer
import androidx.media3.transformer.VideoEncoderSettings
import java.io.File
import java.io.FileOutputStream
import java.nio.ByteBuffer
import java.util.concurrent.CompletableFuture
import java.util.concurrent.ExecutionException

/** The clips of a vlog: kept inside the app until they are joined into one video. */
object Vlog {
  private const val TAG = "Vlog"

  /** Set by cancel(); the running join stops at its next step and deletes its half-made file. */
  @Volatile private var cancelled = false

  fun cancel() {
    cancelled = true
  }

  private fun stopIfCancelled() {
    if (cancelled) throw LookFailedException("Cancelled")
  }

  private fun folder(context: Context) = File(context.filesDir, "vlog").apply { mkdirs() }

  /** Moves a new clip to a place Android never clears, and makes its small picture. */
  fun keep(context: Context, uri: String): Map<String, Any> {
    val from = File(Uri.parse(uri).path ?: throw LookFailedException("Bad clip address"))
    val clip = File(folder(context), from.name)
    if (!from.renameTo(clip)) {
      from.copyTo(clip, true)
      from.delete()
    }
    val reader = MediaMetadataRetriever()
    try {
      reader.setDataSource(clip.path)
      val seconds = (reader.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)?.toLongOrNull() ?: 0L) / 1000.0
      val picture = File(folder(context), "${clip.nameWithoutExtension}.jpg")
      // Android 8.0 and older cannot make the picture small while they read it, so there it stays large.
      val first = if (Build.VERSION.SDK_INT >= 27) reader.getScaledFrameAtTime(0, MediaMetadataRetriever.OPTION_CLOSEST_SYNC, 320, 320)
        else reader.getFrameAtTime(0, MediaMetadataRetriever.OPTION_CLOSEST_SYNC)
      first?.let { frame ->
        FileOutputStream(picture).use { frame.compress(Bitmap.CompressFormat.JPEG, 85, it) }
        frame.recycle()
      }
      return mapOf("uri" to Uri.fromFile(clip).toString(), "picture" to Uri.fromFile(picture).toString(), "seconds" to seconds)
    } finally {
      reader.release()
    }
  }

  /** Deletes a clip and its small picture. Only touches this folder. */
  fun drop(context: Context, uri: String) {
    val clip = File(Uri.parse(uri).path ?: return)
    if (clip.parentFile != folder(context) && clip.parentFile != File(context.filesDir, "studio") && clip.parentFile != File(context.cacheDir, EditExport.FOLDER)) return // only the app's own copies
    clip.delete()
    File(clip.parentFile, "${clip.nameWithoutExtension}.jpg").delete()
  }

  private class Clip(val path: String) {
    val picture = MediaExtractor()
    val sound = MediaExtractor()
    val pictureFormat: MediaFormat
    val soundFormat: MediaFormat?
    val turned: Int

    init {
      picture.setDataSource(path)
      sound.setDataSource(path)
      val kinds = (0 until picture.trackCount).map { picture.getTrackFormat(it) }
      val p = kinds.indexOfFirst { it.getString(MediaFormat.KEY_MIME)!!.startsWith("video/") }
      val s = kinds.indexOfFirst { it.getString(MediaFormat.KEY_MIME)!!.startsWith("audio/") }
      if (p < 0) throw LookFailedException("One clip has no picture")
      picture.selectTrack(p)
      pictureFormat = kinds[p]
      soundFormat = if (s >= 0) kinds[s] else null
      if (s >= 0) sound.selectTrack(s)
      turned = if (pictureFormat.containsKey(MediaFormat.KEY_ROTATION)) pictureFormat.getInteger(MediaFormat.KEY_ROTATION) else 0
    }

    /** Clips with the same signature can follow each other in one file as they are. */
    val signature = listOf(
      pictureFormat.getString(MediaFormat.KEY_MIME), pictureFormat.getInteger(MediaFormat.KEY_WIDTH), pictureFormat.getInteger(MediaFormat.KEY_HEIGHT),
      turned, start(pictureFormat, "csd-0"), start(pictureFormat, "csd-1"),
    )
    val soundSignature = soundFormat?.let {
      listOf(it.getString(MediaFormat.KEY_MIME), it.getInteger(MediaFormat.KEY_SAMPLE_RATE), it.getInteger(MediaFormat.KEY_CHANNEL_COUNT), start(it, "csd-0"))
    }

    private fun start(format: MediaFormat, key: String) = format.getByteBuffer(key)?.duplicate()?.let { b -> ByteArray(b.remaining()).also { b.get(it) }.toList() }

    fun close() {
      picture.release()
      sound.release()
    }
  }

  /** Joins the clips in this order and returns the new file. Waits; never call it on the main thread. */
  fun join(context: Context, uris: List<String>, progress: (Float) -> Unit): String {
    if (uris.isEmpty()) throw LookFailedException("There are no clips yet")
    val paths = uris.map { Uri.parse(it).path!! }
    paths.firstOrNull { !File(it).exists() }?.let { throw LookFailedException("One clip is missing on the phone") }
    val room = context.cacheDir.usableSpace
    if (paths.sumOf { File(it).length() } + 50_000_000 > room) throw LookFailedException("Not enough free space on the phone")
    if (paths.sumOf { File(it).length() } > 3_900_000_000L) throw LookFailedException("The clips are more than 4 GB together. Delete some, or make two vlogs.")
    cancelled = false
    val output = Pictures.newFile(context, "mp4")
    val clips = ArrayList<Clip>()
    try {
      paths.forEach { clips += Clip(it) }
      val same = clips.map { it.signature }.distinct().size == 1 && clips.mapNotNull { it.soundSignature }.distinct().size <= 1 &&
        clips.all { it.soundFormat == null || it.soundSignature!![2] == 2 }
      Log.i(TAG, "${clips.size} clips, ${if (same) "joined as they are" else "encoded again"}")
      if (same) copy(clips, output, progress)
    } catch (e: Throwable) {
      output.delete()
      throw e
    } finally {
      clips.forEach { it.close() }
    }
    stopIfCancelled()
    if (!output.exists() || output.length() == 0L) encode(context, paths, output, progress)
    return Uri.fromFile(output).toString()
  }

  // One AAC piece of silence, two channels.
  private val SILENCE = byteArrayOf(0x21, 0x10, 0x04, 0x60, 0x8C.toByte(), 0x1C)

  /** Puts the encoded pictures and sound behind each other. Nothing is encoded again, so nothing loses quality. */
  private fun copy(clips: List<Clip>, output: File, progress: (Float) -> Unit) {
    val muxer = MediaMuxer(output.path, MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4)
    var started = false
    try {
      muxer.setOrientationHint(clips[0].turned)
      val pictureTrack = muxer.addTrack(clips[0].pictureFormat)
      val soundFormat = clips.firstNotNullOfOrNull { it.soundFormat }
      val soundTrack = soundFormat?.let { muxer.addTrack(it) }
      val rate = soundFormat?.getInteger(MediaFormat.KEY_SAMPLE_RATE) ?: 48_000
      muxer.start()
      started = true
      val buffer = ByteBuffer.allocateDirect(8 * 1024 * 1024)
      val info = MediaCodec.BufferInfo()
      var base = 0L // where the current clip starts, in microseconds
      var pieces = 0L // sound pieces written. They follow each other without a gap, or players let the sound drift.
      val pieceTime = { n: Long -> n * 1024 * 1_000_000 / rate }

      fun quiet(until: Long) {
        while (soundTrack != null && pieceTime(pieces) + pieceTime(1) / 2 < until) {
          info.set(0, SILENCE.size, pieceTime(pieces++), MediaCodec.BUFFER_FLAG_KEY_FRAME)
          muxer.writeSampleData(soundTrack, ByteBuffer.wrap(SILENCE), info)
        }
      }

      clips.forEachIndexed { i, clip ->
        val p = clip.picture
        val s = clip.sound
        val first = p.sampleTime.coerceAtLeast(0)
        var last = 0L
        var gap = 33_333L
        while (true) {
          val at = p.sampleTime
          if (at < 0) break
          // Sound up to this picture goes first, so both can be read side by side.
          while (soundTrack != null && clip.soundFormat != null && s.sampleTime in 0..at) {
            val wanted = base - first + s.sampleTime
            // Left out when its place is already taken by the end of the clip before.
            if (wanted >= pieceTime(pieces) - pieceTime(1) / 2) {
              quiet(wanted)
              buffer.clear()
              val size = s.readSampleData(buffer, 0)
              if (size > 0) {
                info.set(0, size, pieceTime(pieces++), MediaCodec.BUFFER_FLAG_KEY_FRAME)
                muxer.writeSampleData(soundTrack, buffer, info)
              }
            }
            s.advance()
          }
          buffer.clear()
          val size = p.readSampleData(buffer, 0)
          if (size < 0) break
          if (at - first > last) gap = minOf(at - first - last, 100_000L)
          last = at - first
          info.set(0, size, base + last, if (p.sampleFlags and MediaExtractor.SAMPLE_FLAG_SYNC != 0) MediaCodec.BUFFER_FLAG_KEY_FRAME else 0)
          muxer.writeSampleData(pictureTrack, buffer, info)
          p.advance()
          stopIfCancelled()
        }
        base += last + gap
        quiet(base) // a clip without sound, or whose sound ends early
        progress((i + 1f) / clips.size)
      }
      muxer.stop()
    } finally {
      runCatching { muxer.release() }.onFailure { if (started) Log.w(TAG, "closing failed", it) }
    }
  }

  /** The sound of a clip runs a little longer than its picture. Without this the picture would stand still at every cut. */
  private fun upToLastPicture(path: String): MediaItem {
    val item = MediaItem.Builder().setUri(Uri.fromFile(File(path)))
    val reader = MediaExtractor()
    try {
      reader.setDataSource(path)
      val picture = (0 until reader.trackCount).map { reader.getTrackFormat(it) }.first { it.getString(MediaFormat.KEY_MIME)!!.startsWith("video/") }
      val end = if (picture.containsKey(MediaFormat.KEY_DURATION)) picture.getLong(MediaFormat.KEY_DURATION) / 1000 else 0
      if (end > 100) item.setClippingConfiguration(MediaItem.ClippingConfiguration.Builder().setEndPositionMs(end).build())
    } finally {
      reader.release()
    }
    return item.build()
  }

  /** For clips that differ, for example one held sideways: everything is fitted into the shape of the first clip. */
  @OptIn(UnstableApi::class)
  private fun encode(context: Context, paths: List<String>, output: File, progress: (Float) -> Unit) {
    var width = 1080
    var height = 1920
    var rate = 20_000_000
    MediaMetadataRetriever().apply {
      setDataSource(paths[0])
      val number = { key: Int -> extractMetadata(key)?.toIntOrNull() }
      width = number(MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH) ?: width
      height = number(MediaMetadataRetriever.METADATA_KEY_VIDEO_HEIGHT) ?: height
      rate = number(MediaMetadataRetriever.METADATA_KEY_BITRATE) ?: rate
      if ((number(MediaMetadataRetriever.METADATA_KEY_VIDEO_ROTATION) ?: 0) % 180 != 0) width = height.also { height = width }
      release()
    }
    val main = Handler(Looper.getMainLooper())
    val result = CompletableFuture<Unit>()
    main.post {
      try {
        val fit = Presentation.createForWidthAndHeight(width, height, Presentation.LAYOUT_SCALE_TO_FIT)
        val items = paths.map { EditedMediaItem.Builder(upToLastPicture(it)).setEffects(Effects(emptyList(), listOf(fit))).build() }
        val sequence = EditedMediaItemSequence.withAudioAndVideoFrom(items)
        val encoder = DefaultEncoderFactory.Builder(context).setRequestedVideoEncoderSettings(VideoEncoderSettings.Builder().setBitrate(rate).build()).build()
        val transformer = Transformer.Builder(context).setEncoderFactory(encoder).addListener(object : Transformer.Listener {
          override fun onCompleted(composition: Composition, exportResult: ExportResult) { result.complete(Unit) }
          override fun onError(composition: Composition, exportResult: ExportResult, exportException: ExportException) { result.completeExceptionally(exportException) }
        }).build()
        transformer.start(Composition.Builder(sequence).build(), output.path)
        val holder = ProgressHolder()
        val watch = object : Runnable {
          override fun run() {
            if (result.isDone) return
            if (cancelled) {
              transformer.cancel()
              result.completeExceptionally(LookFailedException("Cancelled"))
              return
            }
            if (transformer.getProgress(holder) == Transformer.PROGRESS_STATE_AVAILABLE) progress(holder.progress / 100f)
            main.postDelayed(this, 250)
          }
        }
        main.post(watch)
      } catch (e: Exception) {
        result.completeExceptionally(e)
      }
    }
    try {
      result.get()
    } catch (e: ExecutionException) {
      output.delete()
      if (cancelled) throw LookFailedException("Cancelled")
      throw LookFailedException("The clips could not be joined: ${e.cause?.message}", e.cause)
    }
  }
}
