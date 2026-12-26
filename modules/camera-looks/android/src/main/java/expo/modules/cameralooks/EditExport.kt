package expo.modules.cameralooks

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Matrix
import android.graphics.Paint
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.text.Layout
import android.text.StaticLayout
import android.text.TextPaint
import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.Effect
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.OverlaySettings
import androidx.media3.common.audio.GainProcessor
import androidx.media3.common.audio.SpeedChangingAudioProcessor
import androidx.media3.common.audio.SpeedProvider
import androidx.media3.common.util.UnstableApi
import androidx.media3.effect.BitmapOverlay
import androidx.media3.effect.DefaultVideoFrameProcessor
import androidx.media3.effect.FrameDropEffect
import androidx.media3.effect.MatrixTransformation
import androidx.media3.effect.OverlayEffect
import androidx.media3.effect.Presentation
import androidx.media3.effect.RgbMatrix
import androidx.media3.effect.SingleColorLut
import androidx.media3.effect.SpeedChangeEffect
import androidx.media3.effect.StaticOverlaySettings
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
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import java.io.File
import java.util.UUID
import kotlin.math.ceil
import kotlin.math.roundToInt

/** Makes one video file of a video editor project. One at a time. Call it on the main thread. */
@OptIn(UnstableApi::class)
object EditExport {
  const val FOLDER = "studio-export"

  private var running: Transformer? = null
  private var cancel: (() -> Unit)? = null

  fun cancel() {
    cancel?.invoke()
  }

  /** How the file is made. `short` is the length of the short side in pixels, `fps` the most pictures a second. */
  class Options : Record {
    @Field val short: Int = 1080
    @Field val fps: Int = 30
    @Field val bitrate: Int = 12_000_000
    @Field val small: Boolean = false // HEVC in place of H.264
    @Field val soundOnly: Boolean = false
    @Field val name: String = ""
  }

  fun start(context: Context, plan: EditPlan, options: Options, onPercent: (Int) -> Unit, onDone: (Result<String>) -> Unit) {
    if (running != null) return onDone(Result.failure(LookFailedException("Another video is still being made")))
    if (plan.clips.isEmpty()) return onDone(Result.failure(LookFailedException("There are no clips yet")))
    val short = options.short
    val bitrate = if (options.soundOnly) 192_000 else options.bitrate
    val width = even(if (plan.shape >= 1) short * plan.shape else short.toFloat())
    val height = even(if (plan.shape >= 1) short.toFloat() else short / plan.shape)
    // About one and a half times the expected size, so the phone is not left full.
    if (plan.length * bitrate / 8 * 1.5 + 50_000_000 > context.cacheDir.usableSpace) return onDone(Result.failure(LookFailedException("Not enough free space on the phone")))

    // Say which file is missing, before any work is done.
    fun opens(uri: Uri) = runCatching { context.contentResolver.openAssetFileDescriptor(uri, "r")!!.close() }.isSuccess
    plan.clips.indexOfFirst { !opens(it.uri) }.let { if (it >= 0) return onDone(Result.failure(LookFailedException("The file of clip ${it + 1} is missing. Delete the clip and try again."))) }
    if (plan.layers.any { !opens(it.clip.uri) }) return onDone(Result.failure(LookFailedException("The file of a video layer is missing. Delete the layer and try again.")))
    if (plan.sounds.any { !opens(it.uri) }) return onDone(Result.failure(LookFailedException("The file of a sound is missing. Delete the sound and try again.")))

    val output = newFile(context, options)
    val main = Handler(Looper.getMainLooper())
    fun finish(result: Result<String>) {
      running = null
      cancel = null
      if (result.isFailure) output.delete()
      onDone(result)
    }
    try {
      // ORIGINAL keeps the colours as they are shown in the preview, the same as for the camera's filters.
      val frames = DefaultVideoFrameProcessor.Factory.Builder().setSdrWorkingColorSpace(DefaultVideoFrameProcessor.WORKING_COLOR_SPACE_ORIGINAL).build()
      val encoder = DefaultEncoderFactory.Builder(context).setRequestedVideoEncoderSettings(VideoEncoderSettings.Builder().setBitrate(bitrate).build()).build()
      val transformer = Transformer.Builder(context)
        .setVideoMimeType(if (options.small) MimeTypes.VIDEO_H265 else MimeTypes.VIDEO_H264)
        .setAudioMimeType(MimeTypes.AUDIO_AAC)
        .setVideoFrameProcessorFactory(frames)
        .setEncoderFactory(encoder)
        .addListener(object : Transformer.Listener {
          override fun onCompleted(composition: Composition, exportResult: ExportResult) = finish(Result.success(Uri.fromFile(output).toString()))
          override fun onError(composition: Composition, exportResult: ExportResult, exportException: ExportException) {
            android.util.Log.w("EditExport", "failed", exportException)
            finish(Result.failure(LookFailedException("The video could not be made: ${exportException.errorCodeName}", exportException)))
          }
        })
        .build()
      running = transformer
      cancel = {
        transformer.cancel()
        finish(Result.failure(LookFailedException("Cancelled")))
      }
      transformer.start(if (options.soundOnly) soundOnly(context, plan) else compose(context, plan, width, height, options.fps), output.path)
      val holder = ProgressHolder()
      var last = -1
      main.post(object : Runnable {
        override fun run() {
          if (running !== transformer) return
          if (transformer.getProgress(holder) == Transformer.PROGRESS_STATE_AVAILABLE && holder.progress != last) {
            last = holder.progress
            onPercent(last)
          }
          main.postDelayed(this, 250)
        }
      })
    } catch (e: OutOfMemoryError) {
      finish(Result.failure(LookFailedException("The phone has not enough memory for this video. Try a lower quality.")))
    } catch (e: LookFailedException) {
      finish(Result.failure(e))
    } catch (e: Exception) {
      finish(Result.failure(LookFailedException("The video could not be made: ${e.message}", e)))
    }
  }

  private fun even(v: Float) = (v / 2).roundToInt() * 2

  /** Only what is heard. A clip without sound is a silent gap. */
  private fun soundOnly(context: Context, plan: EditPlan): Composition {
    val rows = sounds(context, plan)
    val heard = plan.clips.map { !it.photo && it.volume > 0 && EditMedia.hasSound(context, it.uri) }
    if (rows.isEmpty() && heard.none { it }) throw LookFailedException("This project has no sound")
    val main = EditedMediaItemSequence.Builder(setOf(C.TRACK_TYPE_AUDIO))
    plan.clips.forEachIndexed { i, clip ->
      if (!heard[i]) return@forEachIndexed Unit.also { main.addGap((clip.length * 1_000_000).toLong()) }
      main.addItem(
        EditedMediaItem.Builder(MediaItem.Builder().setUri(clip.uri).setClippingConfiguration(part(clip.start, clip.end)).build())
          .setRemoveVideo(true).setEffects(Effects(voice(clip.speed) { clip.volume }, emptyList())).build(),
      )
    }
    return Composition.Builder(listOf(main.build()) + rows).build()
  }

  private fun voice(speed: Float, loud: (Double) -> Float) = listOfNotNull(if (speed == 1f) null else SpeedChangingAudioProcessor(steady(speed)), gain(loud))

  /** Every sound gets its own row: quiet until its time, then the sound. The rows are mixed. */
  private fun sounds(context: Context, plan: EditPlan): List<EditedMediaItemSequence> {
    val layers = plan.layers.filter { !it.clip.photo && it.clip.volume > 0 }.map { l -> l.clip.let { EditPlan.Sound(it.uri, l.at, it.start, it.end, it.volume, 0.0, 0.0, it.speed) } }
    return (plan.sounds + layers).mapNotNull { sound ->
      val length = minOf(sound.length, plan.length - sound.at)
      if (length < 0.05 || !EditMedia.hasSound(context, sound.uri)) return@mapNotNull null
      val row = EditedMediaItemSequence.Builder(setOf(C.TRACK_TYPE_AUDIO))
      if (sound.at > 0.001) row.addGap((sound.at * 1_000_000).toLong())
      row.addItem(
        EditedMediaItem.Builder(MediaItem.Builder().setUri(sound.uri).setClippingConfiguration(part(sound.start, sound.start + length * sound.speed)).build())
          .setRemoveVideo(true)
          .setEffects(Effects(voice(sound.speed) { sound.gain(it) }, emptyList()))
          .build(),
      ).build()
    }
  }

  private fun compose(context: Context, plan: EditPlan, width: Int, height: Int, fps: Int): Composition {
    val pictures = EditedMediaItemSequence.withAudioAndVideoFrom(plan.clips.map { item(it, width, height, fps) })
    return Composition.Builder(listOf(pictures) + sounds(context, plan))
      .setEffects(Effects(emptyList(), overAll(context, plan, width, height)))
      .setHdrMode(Composition.HDR_MODE_TONE_MAP_HDR_TO_SDR_USING_OPEN_GL)
      .build()
  }

  private fun part(start: Double, end: Double) =
    MediaItem.ClippingConfiguration.Builder().setStartPositionMs((start * 1000).toLong()).setEndPositionMs((end * 1000).toLong()).build()

  private fun item(clip: EditPlan.Clip, width: Int, height: Int, fps: Int): EditedMediaItem {
    // Not EditedMediaItem.setSpeed: Media3 1.9.0 then also scales where the clip starts, so its pictures land inside the clip before it.
    val speed = clip.speed.takeIf { it != 1f && !clip.photo }
    val looks = listOfNotNull<Effect>(
      speed?.let { SpeedChangeEffect(it) },
      clip.lut?.let { Lut.load(it) }?.let { SingleColorLut.createFromCube(it.cube(clip.lutAmount)) },
      clip.matrix?.let { m ->
        val gl = floatArrayOf(m[0], m[5], m[10], 0f, m[1], m[6], m[11], 0f, m[2], m[7], m[12], 0f, m[4] / 255f, m[9] / 255f, m[14] / 255f, 1f)
        RgbMatrix { _, _ -> gl }
      },
      Presentation.createForWidthAndHeight(width, height, if (clip.fill) Presentation.LAYOUT_SCALE_TO_FIT_WITH_CROP else Presentation.LAYOUT_SCALE_TO_FIT),
      if (clip.photo) null else FrameDropEffect.createDefaultFrameDropEffect(fps.toFloat()),
    )
    val media = MediaItem.Builder().setUri(clip.uri)
    if (clip.photo) media.setImageDurationMs(((clip.end - clip.start) * 1000).toLong()) else media.setClippingConfiguration(part(clip.start, clip.end))
    val item = EditedMediaItem.Builder(media.build())
      .setEffects(Effects(listOfNotNull(speed?.let { SpeedChangingAudioProcessor(steady(it)) }, if (clip.photo || clip.volume >= 0.999f) null else gain { clip.volume }), looks))
    if (clip.photo) item.setFrameRate(fps).setDurationUs(((clip.end - clip.start) * 1_000_000).toLong())
    return item.build()
  }

  private fun steady(speed: Float) = object : SpeedProvider {
    override fun getSpeed(timeUs: Long) = speed
    override fun getNextSpeedChangeTimeUs(timeUs: Long) = C.TIME_UNSET
  }

  /** Exports wait in their own folder until they are in the gallery. What an earlier one left behind goes now. */
  private fun newFile(context: Context, options: Options): File {
    val folder = File(context.cacheDir, FOLDER).apply { mkdirs() }
    folder.listFiles()?.forEach { it.delete() }
    // The gallery takes over this name.
    val name = options.name.replace(Regex("[\\\\/:*?\"<>|\\p{Cntrl}]"), " ").trim().trimStart('.').take(60).ifEmpty { "studio-${UUID.randomUUID()}" }
    return File(folder, name + if (options.soundOnly) ".m4a" else ".mp4")
  }

  private fun gain(at: (Double) -> Float) = GainProcessor(object : GainProcessor.GainProvider {
    override fun getGainFactorAtSamplePosition(position: Long, rate: Int) = at(position.toDouble() / rate).let { if (it == 1f) 0.99999f else it } // exactly 1 makes GainProcessor ask for the end of the unchanged part
    override fun isUnityUntil(position: Long, rate: Int) = C.TIME_UNSET
  })

  /** Transitions, video layers and texts, in this order from low to high. They use the time of the whole video, not of one clip. */
  private fun overAll(context: Context, plan: EditPlan, width: Int, height: Int): List<Effect> {
    val all = ArrayList<Effect>()
    if (plan.clips.drop(1).any { it.change != null }) {
      all += MatrixTransformation { time ->
        val m = plan.moment(time / 1_000_000.0)
        Matrix().apply {
          setScale(m.scale, m.scale)
          postTranslate(2 * m.slide, 0f)
        }
      }
      all += OverlayEffect(listOf(Cover(plan, width, height)))
    }
    // The items of one row are never there at the same time, so they share one place in the effect.
    if (plan.layers.isNotEmpty()) all += OverlayEffect(plan.layers.groupBy { it.row }.toSortedMap().values.map { LayerPicture(context, it, width, height) })
    val texts = plan.texts.filter { it.text.isNotBlank() }
    // One overlay effect takes 15 pictures at most.
    texts.chunked(8).forEach { part -> all += OverlayEffect(part.map { TextPicture(it, width, height) }) }
    return all
  }

  /** The white or black that covers the whole canvas in the middle of a transition, also the bars beside a picture. */
  private class Cover(private val plan: EditPlan, private val width: Int, private val height: Int) : BitmapOverlay() {
    private val black = plain(android.graphics.Color.BLACK)
    private val white = plain(android.graphics.Color.WHITE)

    private fun plain(color: Int) = Bitmap.createBitmap(16, 16, Bitmap.Config.ARGB_8888).apply { eraseColor(color) }

    override fun getBitmap(time: Long): Bitmap = if (plan.moment(time / 1_000_000.0).white) white else black

    override fun getOverlaySettings(time: Long): OverlaySettings =
      StaticOverlaySettings.Builder().setScale(width / 16f, height / 16f).setAlphaScale(plan.moment(time / 1_000_000.0).cover).build()
  }

  private class TextPicture(private val text: EditPlan.Text, width: Int, height: Int) : BitmapOverlay() {
    private val drawn = draw(text, width, height)
    private val picture = drawn.first
    private val shown = settings(1f)
    private val hidden = settings(0f)

    // The place is given from -1 to 1 with up as plus, and turning goes the other way round.
    private fun settings(alpha: Float) = StaticOverlaySettings.Builder()
      .setBackgroundFrameAnchor(text.x * 2 - 1, 1 - text.y * 2)
      .setRotationDegrees(-text.turn)
      .setScale(1 / drawn.second, 1 / drawn.second)
      .setAlphaScale(alpha)
      .build()

    override fun getBitmap(time: Long): Bitmap = picture

    override fun getOverlaySettings(time: Long): OverlaySettings = (time / 1_000_000.0).let { if (it >= text.at && it < text.at + text.length) shown else hidden }
  }

  /**
   * Draws a text the way the editor shows it (PreviewTexts.tsx): letters are 0.08 of the short side of the canvas,
   * lines break at 0.9 of its width, and the space around it is 0.3 of a letter. Keep both the same.
   * Also gives how much smaller than asked it was drawn: a very large picture does not fit in the memory of the graphics chip.
   */
  internal fun draw(text: EditPlan.Text, width: Int, height: Int): Pair<Bitmap, Float> {
    val paint = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
      textSize = minOf(width, height) * 0.08f * text.scale
      color = text.color
      typeface = EditFonts.bold(text.font)
      if (text.back == null) setShadowLayer(textSize * 0.08f, 0f, textSize * 0.03f, 0x99000000.toInt())
    }
    val space = paint.textSize * 0.3f
    val align = when (text.align) {
      "left" -> Layout.Alignment.ALIGN_NORMAL
      "right" -> Layout.Alignment.ALIGN_OPPOSITE
      else -> Layout.Alignment.ALIGN_CENTER
    }
    val most = (width * 0.9f * text.scale - space * 2).coerceAtLeast(1f)
    val wide = text.text.split('\n').maxOf { paint.measureText(it) }
    fun lay(w: Float) = StaticLayout.Builder.obtain(text.text, 0, text.text.length, paint, ceil(w).toInt().coerceAtLeast(1)).setAlignment(align)
      .setBreakStrategy(Layout.BREAK_STRATEGY_HIGH_QUALITY).apply { if (Build.VERSION.SDK_INT >= 28) setUseLineSpacingFromFallbacks(true) }.build()
    var layout = lay(minOf(most, wide + 1))
    if (layout.lineCount > 1) layout = lay((0 until layout.lineCount).maxOf { layout.getLineWidth(it) } + 1)
    val w = layout.width + space * 2
    val h = layout.height + space * 2
    val small = minOf(1f, 3000 / maxOf(w, h))
    val picture = Bitmap.createBitmap(ceil(w * small).toInt(), ceil(h * small).toInt(), Bitmap.Config.ARGB_8888)
    val canvas = Canvas(picture)
    canvas.scale(small, small)
    text.back?.let { canvas.drawRoundRect(0f, 0f, w, h, space, space, Paint(Paint.ANTI_ALIAS_FLAG).apply { color = it }) }
    canvas.translate(space, space)
    layout.draw(canvas)
    return picture to small
  }
}
