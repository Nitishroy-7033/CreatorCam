package expo.modules.cameralooks

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.ColorMatrixColorFilter
import android.graphics.ImageFormat
import android.graphics.Paint
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CameraManager
import android.media.AudioManager
import android.media.MediaMetadataRetriever
import android.view.HapticFeedbackConstants
import android.view.WindowManager
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.os.StatFs
import androidx.annotation.OptIn
import androidx.exifinterface.media.ExifInterface
import androidx.media3.common.Effect
import androidx.media3.common.MediaItem
import androidx.media3.common.util.UnstableApi
import androidx.media3.effect.DefaultVideoFrameProcessor
import androidx.media3.effect.RgbMatrix
import androidx.media3.effect.SingleColorLut
import androidx.media3.transformer.Composition
import androidx.media3.transformer.DefaultEncoderFactory
import androidx.media3.transformer.EditedMediaItem
import androidx.media3.transformer.Effects
import androidx.media3.transformer.ExportException
import androidx.media3.transformer.ExportResult
import androidx.media3.transformer.Transformer
import androidx.media3.transformer.VideoEncoderSettings
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.activityresult.AppContextActivityResultLauncher
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import java.io.File
import java.io.FileOutputStream
import java.util.UUID
import kotlin.concurrent.thread
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.opencv.android.OpenCVLoader

class LookFailedException(message: String, cause: Throwable? = null) : CodedException("ERR_LOOK_FAILED", message, cause)

/** What Video mode does to the picture while it records, and how the file is made. */
class VideoValues : Record {
  /** The short side: 720, 1080, 1440 or 2160. */
  @Field val size: Int = 1080
  /** Stabilization: "Off", "Standard" or "Cinematic". */
  @Field val stabilize: String = "Standard"
  @Field val mirrorFront: Boolean = true
  @Field val matrix: FloatArray? = null
  @Field val smooth: Float = 0f
  @Field val shape: FloatArray? = null
  /** Lipstick and blush, see MakeupLook. */
  @Field val makeup: FloatArray? = null
  /** The amounts of an effect, see Fx. */
  @Field val fx: FloatArray? = null
  /** An imported colour table and how much of it, 0 to 1. */
  @Field val lut: String? = null
  @Field val lutAmount: Float = 1f
  /** Width divided by height of the saved picture. 0 keeps the whole 16:9 picture. */
  @Field val cut: Float = 0f
  @Field val hevc: Boolean = false
  /** 1 is the phone maker's own bitrate. */
  @Field val quality: Float = 1f
  /** Bits per second, or 0 to use `quality`. */
  @Field val bitrate: Int = 0
  /** Image Background: "circle", "box" or "square", and the picture behind it. */
  @Field val box: String? = null
  @Field val back: String? = null
  /** Pictures per second. */
  @Field val fps: Int = 30
  /** A key from Microphones.list, or "auto". */
  @Field val mic: String = Microphones.AUTO
  @Field val gain: Float = 1f
  @Field val clean: Boolean = false
  @Field val stereo: Boolean = true
  /** The clip ends by itself after this many seconds. 0 means never. */
  @Field val limit: Int = 0
  /** Keep the screen on while recording. */
  @Field val awake: Boolean = true
  /** Go on recording when the screen is locked. */
  @Field val background: Boolean = false
}

/** Screen-only helpers for video. `peak` is "#RRGGBB". */
class ToolValues : Record {
  @Field val zebra: Boolean = false
  @Field val peaking: Boolean = false
  @Field val peak: String = "#FF3B30"
  @Field val histogram: Boolean = false
}

class ProValues : Record {
  @Field val iso: Int? = null
  @Field val shutter: Double? = null
  @Field val ev: Float = 0f
  @Field val white: String = "Auto"
}

/**
 * Applies one colour matrix to a photo or video file. The matrix is Android's 4x5 layout (rows R, G, B, A;
 * the last column is an offset from 0 to 255), the same one LookView uses, so files match the preview.
 */
class CameraLooksModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  // Running exports. Held here so they are not garbage collected before they finish.
  private val exports = mutableSetOf<Transformer>()
  private lateinit var picker: AppContextActivityResultLauncher<String, String?>
  private lateinit var mediaPicker: AppContextActivityResultLauncher<String, String?>

  /** While somebody sees the picture, the phone must not go to sleep: Android would close the camera, and the picture would stop. */
  private fun keepLit() {
    val on = StreamOut.state == "live" && !StreamOut.paused
    val window = appContext.currentActivity?.window ?: return
    window.decorView.post {
      if (on) window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON) else window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    }
  }

  private fun obsState() = mapOf(
    "state" to StreamOut.state,
    "link" to StreamOut.link,
    "code" to StreamOut.code,
    "message" to StreamOut.message,
    "width" to StreamOut.width,
    "height" to StreamOut.height,
    "fps" to StreamOut.fps,
    "sound" to StreamOut.sound,
    "viewers" to StreamOut.viewers,
    "computer" to StreamOut.toComputer,
    "id" to StreamOut.id,
  )

  private fun remoteMicState() = mapOf(
    "state" to RemoteMic.state,
    "code" to RemoteMic.code,
    "link" to RemoteMic.link,
    "device" to RemoteMic.label,
    "channels" to RemoteMic.channels,
    "message" to RemoteMic.message,
    "rtt" to RemoteMic.rttMs,
    "hidden" to RemoteMic.hidden,
    "muted" to RemoteMic.muted,
    "level" to RemoteMic.level.toDouble(),
    "copy" to RemoteMic.wantCopy,
    "remembered" to RemoteMic.remembered,
  )

  override fun definition() = ModuleDefinition {
    Name("CameraLooks")

    View(LookView::class) {
      Prop("matrix") { view: LookView, matrix: FloatArray? -> view.setMatrix(matrix) }
      Prop("smooth") { view: LookView, strength: Float -> view.setSmooth(strength) }
      Prop("lut") { view: LookView, path: String? -> view.setLut(path) }
      Prop("lutAmount") { view: LookView, amount: Float -> view.setLutAmount(amount) }
      Prop("shape") { view: LookView, values: FloatArray? -> view.setShape(values) }
      Prop("makeup") { view: LookView, values: FloatArray? -> view.setMakeup(values) }
      Prop("fx") { view: LookView, values: FloatArray? -> view.setFx(values) }
      Prop("compare") { view: LookView, share: Float -> view.setCompare(share) }

      AsyncFunction("zoomTo") { view: LookView, level: Float, seconds: Float ->
        view.zoomTo(level, seconds)
      }.runOnQueue(Queues.MAIN)

      AsyncFunction("focusAt") { view: LookView, x: Float, y: Float, lock: Boolean ->
        view.focusAt(x, y, lock)
      }.runOnQueue(Queues.MAIN)

      AsyncFunction("setBrightness") { view: LookView, amount: Float ->
        view.setBrightness(amount)
      }.runOnQueue(Queues.MAIN)

      AsyncFunction("resetFocus") { view: LookView ->
        view.resetFocus()
      }.runOnQueue(Queues.MAIN)

      AsyncFunction("setWhite") { view: LookView, name: String ->
        view.setWhite(name)
      }.runOnQueue(Queues.MAIN)
    }

    View(StudioView::class) {
      Name("Studio")
      Events("onStudio")
      Prop("mode") { view: StudioView, mode: String -> view.mode = mode }
      Prop("blur") { view: StudioView, blur: Float -> view.blur = blur.coerceIn(0f, 1f) }
      Prop("front") { view: StudioView, front: Boolean -> view.front = front }
      Prop("photoSize") { view: StudioView, size: String? -> view.photoSize = size }
      Prop("raw") { view: StudioView, raw: Boolean -> view.raw = raw }
      Prop("hdr") { view: StudioView, on: Boolean -> view.hdr = on }
      Prop("shape") { view: StudioView, shape: Float -> view.shape = shape }
      Prop("compare") { view: StudioView, share: Float -> view.compare = share }
      Prop("quality") { view: StudioView, quality: Int -> view.quality = quality }
      Prop("recordSound") { view: StudioView, on: Boolean -> view.recordSound = on }
      Prop("clickSound") { view: StudioView, on: Boolean -> view.clickSound = on }
      // The watermark that goes into the video while it is recorded, or null for none.
      Prop("stamp") { view: StudioView, text: String? -> view.stamp = text }
      Prop("speed") { view: StudioView, speed: Int -> view.speed = speed }
      Prop("torch") { view: StudioView, on: Boolean -> view.setTorch(on) }
      Prop("flashAuto") { view: StudioView, on: Boolean -> view.setFlash(on) }
      Prop("pro") { view: StudioView, pro: ProValues? ->
        pro?.let { view.setPro(it.iso, it.shutter, it.ev, it.white) }
      }
      Prop("video") { view: StudioView, video: VideoValues? -> video?.let { view.setVideo(it) } }
      // Zebra, focus peaking and the histogram, shown on the screen only.
      Prop("tools") { view: StudioView, tools: ToolValues? -> view.setTools(tools) }
      OnViewDidUpdateProps { view: StudioView -> view.update() }
      OnViewDestroys { view: StudioView -> view.destroy() }
      AsyncFunction("take") { view: StudioView, promise: Promise -> view.take(promise) }.runOnQueue(Queues.MAIN)
      AsyncFunction("start") { view: StudioView, promise: Promise -> view.start(promise) }.runOnQueue(Queues.MAIN)
      AsyncFunction("stop") { view: StudioView, promise: Promise -> view.stop(promise) }.runOnQueue(Queues.MAIN)
      AsyncFunction("pause") { view: StudioView, on: Boolean -> view.pause(on) }.runOnQueue(Queues.MAIN)
      AsyncFunction("placeBox") { view: StudioView, x: Float, y: Float, width: Float -> view.placeBox(x, y, width) }.runOnQueue(Queues.MAIN)
      AsyncFunction("setDual") { view: StudioView, box: List<Double>, back: List<Double>, swap: Boolean -> view.setDual(box, back, swap) }.runOnQueue(Queues.MAIN)
    }

    View(ClipPlayer::class) {
      Name("ClipPlayer")
      Events("onEnd")
      Prop("uri") { view: ClipPlayer, uri: String -> view.uri = uri }
      Prop("playing") { view: ClipPlayer, on: Boolean -> view.playing = on }
      OnViewDidUpdateProps { view: ClipPlayer -> view.update() }
      OnViewDestroys { view: ClipPlayer -> view.close() }
    }

    // The live preview of the video editor.
    View(EditPlayer::class) {
      Name("EditPlayer")
      Events("onTick", "onEnded", "onFail")
      Prop("plan") { view: EditPlayer, json: String -> view.setPlan(json) }
      Prop("playing") { view: EditPlayer, on: Boolean -> view.playing = on }
      OnViewDestroys { view: EditPlayer -> view.close() }
      AsyncFunction("seek") { view: EditPlayer, seconds: Double -> view.seek(seconds) }.runOnQueue(Queues.MAIN)
    }

    Events("onSlowMotion", "onJoin", "onMicrophones", "onVolumeKey", "onTilt", "onRemoteMic", "onObs", "onEditExport", "onHandoff", "onUpdate", "onUpdateInstall")

    // Another phone as the microphone. Its state changes arrive as onRemoteMic; the list of microphones changes with it.
    OnStartObserving("onRemoteMic") {
      var wasConnected = RemoteMic.connected
      RemoteMic.onChange = {
        sendEvent("onRemoteMic", remoteMicState())
        if (RemoteMic.connected != wasConnected) {
          wasConnected = RemoteMic.connected
          sendEvent("onMicrophones", mapOf("list" to Microphones.list(context)))
        }
      }
    }
    OnStopObserving("onRemoteMic") { RemoteMic.onChange = null }
    // The camera picture live to a laptop (OBS Browser Source).
    OnStartObserving("onObs") {
      StreamOut.onChange = {
        sendEvent("onObs", obsState())
        keepLit()
      }
      StreamOut.onCommand = { text -> sendEvent("onObs", mapOf("command" to text)) }
    }
    OnStopObserving("onObs") {
      StreamOut.onChange = null
      StreamOut.onCommand = null
    }
    Function("obsStart") { long: Int, short: Int, fps: Int, held: Int, sound: Boolean -> StreamOut.start(context, long, short, fps, held, sound) }
    Function("obsComputer") { long: Int, short: Int, fps: Int, held: Int, link: String, mic: String, soundOnly: Boolean ->
      val device = if (mic.startsWith(Microphones.REMOTE) || mic == Microphones.AUTO) null else Microphones.find(context, mic)
      StreamOut.start(context, long, short, fps, held, true, link, device, soundOnly)
    }
    Function("obsSay") { json: String, keep: Boolean -> StreamOut.say(json, keep) }
    Function("obsStop") { StreamOut.stop() }
    Function("obsState") { StreamOut.load(context); obsState() }
    Function("obsQuality") { long: Int, short: Int, fps: Int -> StreamOut.quality(long, short, fps) }
    Function("obsReport") { json: String -> StreamOut.report(json) }
    Function("obsTurned") { degrees: Int -> StreamOut.turned(degrees) }
    Function("obsPause") { on: Boolean ->
      StreamOut.pause(on)
      keepLit()
    }
    Function("obsNewCode") { StreamOut.newCode(context) }
    Function("remoteMicStart") { name: String, stereo: Boolean, copy: Boolean -> RemoteMic.start(context, name, stereo, copy) }
    Function("remoteMicStop") { RemoteMic.stop() }
    Function("remoteMicState") { remoteMicState() }
    Function("remoteMicQr") { text: String -> RemoteMic.qrImage(text) }

    OnStartObserving("onMicrophones") {
      Microphones.watch(context) { sendEvent("onMicrophones", mapOf("list" to Microphones.list(context))) }
    }
    OnStopObserving("onMicrophones") { Microphones.unwatch(context) }

    OnStartObserving("onTilt") { Tilt.watch(context) { sendEvent("onTilt", mapOf("degrees" to it)) } }
    OnStopObserving("onTilt") { Tilt.unwatch(context) }

    // While on, the volume buttons send onVolumeKey and leave the volume alone.
    AsyncFunction("catchVolumeKeys") { on: Boolean ->
      VolumeKeys.catch(appContext.currentActivity, on) { up, held -> sendEvent("onVolumeKey", mapOf("up" to up, "held" to held)) }
    }.runOnQueue(Queues.MAIN)

    // Bytes that photos and videos can still use.
    Function("micLevel") { maxOf(ClipWriter.level, MicProbe.level).toDouble() }
    // One level per source for the Microphone page: the meter's microphone (and which one it is) and the other phone.
    Function("micLevels") {
      mapOf(
        "probe" to MicProbe.level.toDouble(),
        "probeKey" to (MicProbe.source?.let { Microphones.keyOf(it) } ?: "phone"),
        "remote" to (if (RemoteMic.connected) RemoteMic.level.toDouble() else 0.0),
      )
    }
    Function("micSource") { ClipWriter.remoteSource?.let { "Remote · $it" } ?: Microphones.labelOf(MicProbe.source ?: ClipWriter.source) }
    Function("probeMic") { on: Boolean -> if (on) MicProbe.start() else MicProbe.stop() }
    Function("muteMic") { on: Boolean ->
      ClipWriter.muted = on
      if (!on) ClipWriter.level = 0f
    }
    Function("freeSpace") { StatFs(Environment.getExternalStorageDirectory().path).availableBytes.toDouble() }

    // Looks where the phone is, for tagPlace.
    AsyncFunction("watchPlace") { on: Boolean -> if (on) Place.watch(context) else Place.unwatch(context) }.runOnQueue(Queues.MAIN)

    // Writes that place into a finished file. False when it is not known.
    AsyncFunction("tagPlace") Coroutine { uri: String, video: Boolean -> withContext(Dispatchers.IO) { Place.tag(uri, video) } }

    AsyncFunction("stampPhoto") Coroutine { uri: String, text: String, quality: Int -> withContext(Dispatchers.IO) { Stamp.photo(context, uri, text, quality) } }

    AsyncFunction("stampVideo") { uri: String, text: String, promise: Promise ->
      changeVideo(uri, listOf(StampVideo(text)), "add the watermark", promise)
    }.runOnQueue(Queues.MAIN)

    Function("canHeic") { Heic.isPossible }

    AsyncFunction("toHeic") Coroutine { uri: String, quality: Int -> withContext(Dispatchers.IO) { Heic.convert(context, uri, quality) } }

    Function("microphones") { Microphones.list(context) }

    // What this phone can do, so the app shows nothing else.
    Function("phoneSupport") { PhoneSupport.read(context) }

    // What the video settings can offer on this phone.
    Function("videoAbilities") {
      mapOf(
        "fps" to videoSpeeds(),
        "clean" to Microphones.canClean,
        "steady" to (appContext.reactContext?.let { VideoEngine.canSteady(it) } ?: false),
        "rates" to PhoneSupport.TIERS.associate { "$it" to ClipWriter.makerRate(it) },
      )
    }

    RegisterActivityContracts {
      picker = registerForActivityResult(PickFile()) { _, _ -> }
      mediaPicker = registerForActivityResult(PickMedia()) { _, _ -> }
    }

    // Lets the person pick a picture and keeps a copy inside the app. Null when nothing was picked.
    AsyncFunction("pickBackdrop") Coroutine { ->
      picker.launch("image")?.let { uri -> withContext(Dispatchers.IO) { Backdrops.keep(context, Uri.parse(uri)) } }
    }

    // Lets the person pick a .cube file. Null when nothing was picked.
    AsyncFunction("importLut") Coroutine { ->
      picker.launch("cube")?.let { uri ->
        withContext(Dispatchers.IO) { Lut.import(context, Uri.parse(uri)) }.let { mapOf("path" to it.first, "name" to it.second) }
      }
    }

    // Video editor. "media" picks videos and photos, "audio" one sound. Files that cannot be used are counted, not hidden.
    AsyncFunction("editPick") Coroutine { kind: String ->
      val picked = mediaPicker.launch(kind)?.split("\n") ?: emptyList()
      withContext(Dispatchers.IO) {
        val files = picked.map { runCatching {
          val kept = EditMedia.keep(context, Uri.parse(it))
          runCatching { EditMedia.probe(context, kept) }.onFailure { Vlog.drop(context, kept.toString()) }.getOrThrow()
        } }
        mapOf("files" to files.mapNotNull { it.getOrNull() }, "failed" to files.count { it.isFailure })
      }
    }
    AsyncFunction("editProbe") Coroutine { uri: String -> withContext(Dispatchers.IO) { EditMedia.probe(context, Uri.parse(uri)) } }
    AsyncFunction("editCover") Coroutine { uri: String, seconds: Double -> withContext(Dispatchers.IO) { EditMedia.cover(context, Uri.parse(uri), seconds) } }
    AsyncFunction("editFrames") Coroutine { uri: String -> withContext(Dispatchers.IO) { EditMedia.frames(context, Uri.parse(uri)) } }
    AsyncFunction("editWave") Coroutine { uri: String -> withContext(Dispatchers.IO) { EditMedia.wave(context, Uri.parse(uri)) } }
    AsyncFunction("editSync") Coroutine { a: String, b: String ->
      withContext(Dispatchers.Default) { EditSync.match(context, Uri.parse(a), Uri.parse(b)).let { mapOf("offset" to it.offset, "score" to it.score) } }
    }
    AsyncFunction("editSaveSound") Coroutine { uri: String, name: String -> withContext(Dispatchers.IO) { EditMedia.saveSound(context, Uri.parse(uri), name) } }
    AsyncFunction("editVoiceStart") { EditMedia.startVoice(context) }
    AsyncFunction("editVoiceStop") { use: Boolean -> EditMedia.stopVoice(use) }
    Function("editFonts") { EditFonts.register() }
    Function("editVoiceLevel") { EditMedia.voiceLevel() }
    // Opens a video or sound that is in the gallery in another app, or offers it to other apps.
    AsyncFunction("editOpen") { id: String, share: Boolean ->
      val video = if (id.startsWith("content:")) Uri.parse(id) else Uri.withAppendedPath(android.provider.MediaStore.Video.Media.EXTERNAL_CONTENT_URI, id)
      val type = context.contentResolver.getType(video) ?: "video/mp4"
      val intent = if (share) Intent(Intent.ACTION_SEND).setType(type).putExtra(Intent.EXTRA_STREAM, video) else Intent(Intent.ACTION_VIEW).setDataAndType(video, type)
      intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION).clipData = ClipData.newRawUri("", video)
      val activity = appContext.currentActivity ?: throw LookFailedException("The app is not open")
      runCatching { activity.startActivity(if (share) Intent.createChooser(intent, null) else intent) }
        .onFailure { throw LookFailedException("No app can open this file", it) }
      Unit
    }.runOnQueue(Queues.MAIN)
    Function("editCancel") { appContext.currentActivity?.runOnUiThread { EditExport.cancel() } }
    AsyncFunction("editExport") { plan: String, options: EditExport.Options, promise: Promise ->
      // Android stops an app soon after the screen goes dark, and the video with it.
      val screen = appContext.currentActivity?.window?.decorView
      screen?.keepScreenOn = true
      EditExport.start(context, EditPlan.parse(plan), options, { sendEvent("onEditExport", mapOf("percent" to it)) }) { result ->
        screen?.keepScreenOn = false
        result.fold({ promise.resolve(it) }, { promise.reject(it as? LookFailedException ?: LookFailedException("The video could not be made: ${it.message}", it)) })
      }
    }.runOnQueue(Queues.MAIN)

    // A studio project for OneClick on a computer.
    AsyncFunction("computerCheck") Coroutine { link: String -> withContext(Dispatchers.IO) { Handoff.check(link) } }
    AsyncFunction("computerAsk") Coroutine { link: String, what: String -> withContext(Dispatchers.IO) { Handoff.ask(link, what) } }
    AsyncFunction("computerSend") Coroutine { link: String, title: String, json: String, files: List<String>, luts: List<String> ->
      handoff { report -> Handoff.send(context, link, title, json, files, luts, report) }
    }
    AsyncFunction("computerSave") Coroutine { title: String, json: String, files: List<String>, luts: List<String> ->
      handoff { report -> Handoff.save(context, title, json, files, luts, report) }
    }
    AsyncFunction("computerLuts") Coroutine { link: String, have: List<String> -> withContext(Dispatchers.IO) { Handoff.luts(context, link, have) } }
    Function("computerCancel") { Handoff.cancel() }

    // A newer version of this app, from our own page.
    Function("appVersion") { AppUpdate.version(context) }
    Function("updateAllowed") { AppUpdate.allowed(context) }
    AsyncFunction("updateAllow") { AppUpdate.askAllowed(appContext.currentActivity ?: throw LookFailedException("The app is not in front")) }.runOnQueue(Queues.MAIN)
    AsyncFunction("updateDownload") Coroutine { url: String, name: String, size: Double, sha: String, wifiOnly: Boolean ->
      withContext(Dispatchers.IO) { AppUpdate.download(context, url, name, size.toLong(), sha, wifiOnly) { sendEvent("onUpdate", mapOf("percent" to it)) } }
    }
    Function("updateQuiet") { AppUpdate.canBeQuiet(context) }
    Function("updateLater") { path: String -> AppUpdate.later(context, path) }
    AsyncFunction("updateClean") Coroutine { -> withContext(Dispatchers.IO) { AppUpdate.clean(context) } }
    OnActivityEntersForeground { appContext.reactContext?.let { AppUpdate.front(it, true) } }
    OnActivityEntersBackground { appContext.reactContext?.let { AppUpdate.front(it, false) } }
    AsyncFunction("updateInstall") Coroutine { path: String ->
      withContext(Dispatchers.IO) { AppUpdate.install(context, path) { state, message -> sendEvent("onUpdateInstall", mapOf("state" to state, "message" to message)) } }
    }
    Function("updateCancel") { AppUpdate.cancel() }

    // The gallery page: the photos and videos of this app, and its photo editor.
    AsyncFunction("galleryList") Coroutine { -> withContext(Dispatchers.IO) { Gallery.list(context) } }
    AsyncFunction("galleryThumb") Coroutine { uri: String, changed: Double -> withContext(Dispatchers.IO) { Gallery.thumb(context, uri, changed.toLong()) } }
    AsyncFunction("galleryPart") Coroutine { uri: String, part: List<Double>, most: Int -> withContext(Dispatchers.IO) { Gallery.part(context, uri, part, most) } }
    AsyncFunction("gallerySwap") Coroutine { uri: String, old: String, next: String -> withContext(Dispatchers.IO) { Gallery.swap(context, uri, old, next) } }
    AsyncFunction("copyPlace") Coroutine { from: String, to: String -> withContext(Dispatchers.IO) { Gallery.copyPlace(from, to) } }
    AsyncFunction("improvePhoto") Coroutine { uri: String, quality: Int ->
      withContext(Dispatchers.IO) {
        try {
          Improve.photo(context, uri, quality)
        } catch (e: OutOfMemoryError) {
          throw LookFailedException("The photo is too big to improve on this phone", e)
        }
      }
    }
    AsyncFunction("galleryDelete") Coroutine { uris: List<String> -> withContext(Dispatchers.IO) { Gallery.delete(context, uris) } }
    AsyncFunction("galleryDetails") Coroutine { uri: String -> withContext(Dispatchers.IO) { Gallery.details(context, uri) } }
    AsyncFunction("galleryShare") { uris: List<String>, video: Boolean ->
      Gallery.share(appContext.currentActivity ?: throw LookFailedException("The app is not in front"), uris, video)
    }.runOnQueue(Queues.MAIN)
    AsyncFunction("galleryOfPhone") {
      Gallery.openPhoneGallery(appContext.currentActivity ?: throw LookFailedException("The app is not in front"))
    }.runOnQueue(Queues.MAIN)
    AsyncFunction("photoPreview") Coroutine { uri: String, recipe: String, side: Int -> withContext(Dispatchers.IO) { PhotoEdit.preview(context, uri, recipe, side) } }
    AsyncFunction("photoSave") Coroutine { uri: String, recipe: String, replace: Boolean, quality: Int ->
      withContext(Dispatchers.IO) {
        try {
          PhotoEdit.save(context, uri, recipe, replace, quality)
        } catch (e: OutOfMemoryError) {
          throw LookFailedException("The photo is too big to edit on this phone", e)
        }
      }
    }
    Function("photoForget") { PhotoEdit.forget() }

    AsyncFunction("deleteLut") { path: String -> Lut.delete(context, path) }

    AsyncFunction("lutPhoto") { uri: String, path: String, amount: Float, matrix: FloatArray?, quality: Int ->
      val lut = Lut.load(path) ?: throw LookFailedException("This LUT is no longer on the phone")
      val loaded = Pictures.load(uri)
      val picture = if (loaded.isMutable) loaded else loaded.copy(Bitmap.Config.ARGB_8888, true).also { loaded.recycle() }
      lut.paint(picture, amount, matrix)
      Pictures.save(context, picture, quality, uri).also { picture.recycle() }
    }

    AsyncFunction("keepClip") { uri: String -> Vlog.keep(context, uri) }
    AsyncFunction("dropClip") { uri: String -> Vlog.drop(context, uri) }

    // On its own thread: it takes a while and would hold up every other call.
    Function("cancelJoin") { Vlog.cancel() }

    AsyncFunction("joinClips") { uris: List<String>, promise: Promise ->
      // Android stops an app soon after the screen goes dark, and the video with it.
      val screen = appContext.currentActivity?.window?.decorView
      screen?.post { screen.keepScreenOn = true }
      thread(name = "vlog-export") {
        try {
          var last = -1
          promise.resolve(Vlog.join(context, uris) { done ->
            val percent = (done * 100).toInt().coerceIn(0, 100)
            if (percent != last) sendEvent("onJoin", mapOf("percent" to percent))
            last = percent
          })
        } catch (e: Throwable) {
          promise.reject(e as? LookFailedException ?: LookFailedException("The clips could not be joined: ${e.message}", e))
        } finally {
          screen?.post { screen.keepScreenOn = false }
        }
      }
    }

    OnCreate {
      OpenCVLoader.initLocal()
      appContext.reactContext?.let { AppUpdate.front(it, appContext.currentActivity != null) }
      appContext.reactContext?.let { RemoteMic.resume(it) } // the remembered phone can join again by itself
    }

    Function("photoSizes") { front: Boolean -> photoSizes(front) }

    Function("copyText") { text: String ->
      val clipboard = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
      clipboard.setPrimaryClip(ClipData.newPlainText("Code", text))
    }

    AsyncFunction("developPortrait") { uri: String, quality: Int, blur: Float ->
      Portrait.develop(context, uri, quality, blur.coerceIn(0f, 1f)).let { mapOf("uri" to it.first, "found" to it.second) }
    }

    AsyncFunction("developDocument") { uri: String, quality: Int ->
      Documents.develop(context, uri, quality).let { mapOf("uri" to it.first, "found" to it.second) }
    }

    // On its own thread: it takes many seconds and would hold up every other call.
    AsyncFunction("slowDown") { uri: String, factor: Int, matrix: FloatArray?, promise: Promise ->
      thread(name = "slow-motion-export") {
        try {
          var last = 0
          promise.resolve(SlowMotion(context, uri, factor, matrix) { done ->
            val percent = (done * 100).toInt()
            if (percent != last) sendEvent("onSlowMotion", mapOf("percent" to percent))
            last = percent
          }.run())
        } catch (e: Throwable) {
          promise.reject(LookFailedException("Could not slow the video down: ${e.message}", e))
        }
      }
    }

    // Screen brightness for this app only: 0 to 1, or below 0 to give it back to the phone's own setting.
    Function("screenLight") { level: Double ->
      val activity = appContext.currentActivity ?: return@Function null
      activity.runOnUiThread {
        val params = activity.window.attributes
        params.screenBrightness = if (level < 0) WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE else level.toFloat().coerceIn(0f, 1f)
        activity.window.attributes = params
      }
    }

    // A dial notch while dragging a slider: a light buzz and a soft click.
    Function("tick") {
      val view = appContext.currentActivity?.window?.decorView ?: return@Function null
      view.post {
        @Suppress("DEPRECATION")
        view.performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK, HapticFeedbackConstants.FLAG_IGNORE_VIEW_SETTING)
        (context.getSystemService(Context.AUDIO_SERVICE) as AudioManager).playSoundEffect(AudioManager.FX_KEY_CLICK, 0.3f)
      }
    }

    Function("maxZoom") { front: Boolean -> maxZoom(front) }

    AsyncFunction("applyToPhoto") { uri: String, matrix: FloatArray, quality: Int ->
      applyToPhoto(uri, matrix, quality)
    }

    AsyncFunction("shapePhoto") { uri: String, values: FloatArray, quality: Int ->
      FaceShape.shapePhoto(context, uri, ShapeAmounts(values), quality)
    }

    AsyncFunction("makeupPhoto") { uri: String, values: FloatArray, quality: Int ->
      Makeup.paintPhoto(context, uri, MakeupLook(values), quality)
    }

    AsyncFunction("smoothPhoto") { uri: String, strength: Float, quality: Int ->
      Beauty.smoothPhoto(context, uri, strength, quality)
    }

    AsyncFunction("fxPhoto") { uri: String, values: FloatArray, quality: Int ->
      Fx.photo(context, uri, values, quality)
    }

    // The centre part of a photo in the chosen ratio. The camera stream keeps one shape, so a ratio change needs no restart.
    AsyncFunction("cropPhoto") { uri: String, shape: Float, quality: Int ->
      val picture = Pictures.crop(Pictures.load(uri), shape)
      Pictures.save(context, picture, quality, uri).also { picture.recycle() }
    }

    AsyncFunction("applyToVideo") { uri: String, matrix: FloatArray?, smooth: Float, shape: FloatArray?, lut: String?, lutAmount: Float, fx: FloatArray?, promise: Promise ->
      applyToVideo(uri, matrix, smooth, shape?.let { ShapeAmounts(it) }, lut?.let { Lut.load(it) }, lutAmount, Fx.of(fx), promise)
    }.runOnQueue(Queues.MAIN)
  }

  /** Runs a transfer away from the screen thread. The screen stays on, because Android stops the app soon after it goes dark. */
  private suspend fun <T> handoff(run: ((Int) -> Unit) -> T): T {
    val screen = appContext.currentActivity?.window?.decorView
    withContext(Dispatchers.Main) { screen?.keepScreenOn = true }
    var told = -1
    try {
      return withContext(Dispatchers.IO) {
        run { percent ->
          if (percent != told) {
            told = percent
            sendEvent("onHandoff", mapOf("percent" to percent))
          }
        }
      }
    } finally {
      withContext(kotlinx.coroutines.NonCancellable + Dispatchers.Main) { screen?.keepScreenOn = false }
    }
  }

  /** Every photo size of the main back or front camera, as "4080x3060", with the full size of the sensor. */
  private fun photoSizes(front: Boolean): List<String> {
    val manager = context.getSystemService(Context.CAMERA_SERVICE) as CameraManager
    val facing = if (front) CameraCharacteristics.LENS_FACING_FRONT else CameraCharacteristics.LENS_FACING_BACK
    val info = manager.cameraIdList.map { manager.getCameraCharacteristics(it) }
      .firstOrNull { it.get(CameraCharacteristics.LENS_FACING) == facing } ?: return emptyList()
    val map = info.get(CameraCharacteristics.SCALER_STREAM_CONFIGURATION_MAP) ?: return emptyList()
    // A 50MP sensor lists its full size apart from the normal ones, as a "high resolution" size.
    val high = map.getHighResolutionOutputSizes(ImageFormat.JPEG).orEmpty()
    // Most phones keep the full size out of both lists; see HdPhoto.
    val hidden = listOfNotNull(HdPhoto.find(context, front)?.size)
    return (map.getOutputSizes(ImageFormat.JPEG).orEmpty().toList() + high.toList() + hidden).distinct().map { it.toString() }
  }

  /** The steady speeds of the main back camera. Faster than 30 is left out: the video engine is made for 30. */
  private fun videoSpeeds(): List<Int> {
    val manager = context.getSystemService(Context.CAMERA_SERVICE) as CameraManager
    val info = manager.cameraIdList.map { manager.getCameraCharacteristics(it) }
      .firstOrNull { it.get(CameraCharacteristics.LENS_FACING) == CameraCharacteristics.LENS_FACING_BACK } ?: return listOf(30)
    val steady = info.get(CameraCharacteristics.CONTROL_AE_AVAILABLE_TARGET_FPS_RANGES).orEmpty().filter { it.lower == it.upper }.map { it.upper }
    return (steady.filter { it in 20..29 } + 30).distinct().sortedDescending()
  }

  /** The strongest zoom of the main back or front camera, for example 15 for 15x. */
  private fun maxZoom(front: Boolean): Float {
    val manager = context.getSystemService(Context.CAMERA_SERVICE) as CameraManager
    val facing = if (front) CameraCharacteristics.LENS_FACING_FRONT else CameraCharacteristics.LENS_FACING_BACK
    val info = manager.cameraIdList.map { manager.getCameraCharacteristics(it) }
      .firstOrNull { it.get(CameraCharacteristics.LENS_FACING) == facing } ?: return 1f
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      info.get(CameraCharacteristics.CONTROL_ZOOM_RATIO_RANGE)?.let { return it.upper }
    }
    return info.get(CameraCharacteristics.SCALER_AVAILABLE_MAX_DIGITAL_ZOOM) ?: 1f
  }

  private fun newFile(extension: String) = File(context.cacheDir, "look-${UUID.randomUUID()}.$extension")

  private fun applyToPhoto(uri: String, matrix: FloatArray, quality: Int): String {
    val path = Uri.parse(uri).path ?: throw LookFailedException("Bad photo address")
    val source = BitmapFactory.decodeFile(path) ?: throw LookFailedException("Could not read the photo")
    val result = Bitmap.createBitmap(source.width, source.height, Bitmap.Config.ARGB_8888)
    val output = newFile("jpg")
    try {
      val paint = Paint().apply { colorFilter = ColorMatrixColorFilter(matrix) }
      Canvas(result).drawBitmap(source, 0f, 0f, paint)
      FileOutputStream(output).use { result.compress(Bitmap.CompressFormat.JPEG, quality, it) }
    } finally {
      source.recycle()
      result.recycle()
    }
    copyExif(path, output.path)
    return Uri.fromFile(output).toString()
  }

  // A new JPEG has no camera details. Orientation matters most: without it the photo turns sideways.
  private fun copyExif(from: String, to: String) {
    val old = ExifInterface(from)
    val new = ExifInterface(to)
    for (tag in EXIF_TAGS) old.getAttribute(tag)?.let { new.setAttribute(tag, it) }
    new.saveAttributes()
  }

  @OptIn(UnstableApi::class)
  /** The colour matrix first, then skin smoothing (0 to 1), the same order as the preview. */
  private fun applyToVideo(uri: String, matrix: FloatArray?, smooth: Float, shape: ShapeAmounts?, lut: Lut?, lutAmount: Float, fx: FloatArray?, promise: Promise) {
    val look = matrix?.let { toOpenGl(it) }
    val effects = listOfNotNull(
      lut?.let { SingleColorLut.createFromCube(it.cube(lutAmount)) },
      look?.let { RgbMatrix { _, _ -> it } },
      if (shape?.any == true) ShapeVideo(shape, videoRotation(uri)) else null,
      if (smooth > 0f) SmoothVideo(smooth) else null,
      fx?.let { FxVideo(it, videoRotation(uri)) },
    )
    changeVideo(uri, effects, "apply the filter", promise)
  }

  /** Saves a copy of a video with these effects on every picture. */
  @OptIn(UnstableApi::class)
  private fun changeVideo(uri: String, effects: List<Effect>, what: String, promise: Promise) {
    val output = newFile("mp4")
    val item = EditedMediaItem.Builder(MediaItem.fromUri(uri))
      .setEffects(Effects(emptyList(), effects))
      .build()
    // ORIGINAL keeps the colours as they are shown on screen. The default converts to linear light first,
    // which would make the same matrix look different from the preview.
    val frames = DefaultVideoFrameProcessor.Factory.Builder()
      .setSdrWorkingColorSpace(DefaultVideoFrameProcessor.WORKING_COLOR_SPACE_ORIGINAL)
      .build()

    lateinit var transformer: Transformer
    transformer = Transformer.Builder(context)
      .setVideoFrameProcessorFactory(frames)
      .setEncoderFactory(sameQualityEncoder(uri))
      .addListener(object : Transformer.Listener {
        override fun onCompleted(composition: Composition, exportResult: ExportResult) {
          exports.remove(transformer)
          promise.resolve(Uri.fromFile(output).toString())
        }

        override fun onError(composition: Composition, exportResult: ExportResult, exportException: ExportException) {
          exports.remove(transformer)
          output.delete()
          promise.reject(LookFailedException("Could not $what: ${exportException.errorCodeName}", exportException))
        }
      })
      .build()
    exports.add(transformer)
    transformer.start(item, output.path)
  }

  /** How far the clip is turned when played (0, 90, 180 or 270), so faces can be found upright. */
  private fun videoRotation(uri: String): Int {
    val reader = MediaMetadataRetriever()
    return try {
      reader.setDataSource(context, Uri.parse(uri))
      reader.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_ROTATION)?.toIntOrNull() ?: 0
    } catch (e: Exception) {
      0
    } finally {
      reader.release()
    }
  }

  /** Encodes with the bitrate of the source clip. The default is far lower and loses detail. */
  @OptIn(UnstableApi::class)
  private fun sameQualityEncoder(uri: String): DefaultEncoderFactory {
    val builder = DefaultEncoderFactory.Builder(context)
    val reader = MediaMetadataRetriever()
    try {
      reader.setDataSource(context, Uri.parse(uri))
      reader.extractMetadata(MediaMetadataRetriever.METADATA_KEY_BITRATE)?.toIntOrNull()?.let {
        builder.setRequestedVideoEncoderSettings(VideoEncoderSettings.Builder().setBitrate(it).build())
      }
    } finally {
      reader.release()
    }
    return builder.build()
  }

  /** Android's row-major 4x5 (offsets 0-255) to OpenGL's column-major 4x4 (offsets 0-1). */
  private fun toOpenGl(m: FloatArray) = floatArrayOf(
    m[0], m[5], m[10], 0f,
    m[1], m[6], m[11], 0f,
    m[2], m[7], m[12], 0f,
    m[4] / 255f, m[9] / 255f, m[14] / 255f, 1f
  )

  companion object {
    private val EXIF_TAGS = arrayOf(
      ExifInterface.TAG_ORIENTATION,
      ExifInterface.TAG_DATETIME,
      ExifInterface.TAG_DATETIME_ORIGINAL,
      ExifInterface.TAG_DATETIME_DIGITIZED,
      ExifInterface.TAG_SUBSEC_TIME_ORIGINAL,
      ExifInterface.TAG_OFFSET_TIME_ORIGINAL,
      ExifInterface.TAG_MAKE,
      ExifInterface.TAG_MODEL,
      ExifInterface.TAG_EXPOSURE_TIME,
      ExifInterface.TAG_F_NUMBER,
      ExifInterface.TAG_PHOTOGRAPHIC_SENSITIVITY,
      ExifInterface.TAG_FOCAL_LENGTH,
      ExifInterface.TAG_FLASH,
      ExifInterface.TAG_WHITE_BALANCE
    )
  }
}
