package expo.modules.cameralooks

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Matrix
import android.graphics.PointF
import android.graphics.SurfaceTexture
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CaptureResult
import android.opengl.EGL14
import android.opengl.EGLConfig
import android.opengl.EGLContext
import android.opengl.EGLDisplay
import android.opengl.EGLExt
import android.opengl.EGLSurface
import android.opengl.GLES11Ext
import android.opengl.GLES20
import android.opengl.GLES30
import android.opengl.GLUtils
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.os.PerformanceHintManager
import android.os.Process
import android.os.SystemClock
import android.util.Log
import android.util.Size
import android.view.Surface
import androidx.camera.core.Preview
import androidx.camera.core.SurfaceRequest
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.segmentation.Segmenter
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.concurrent.Executor
import kotlin.math.abs
import kotlin.math.roundToInt

/** What the engine does to every frame. The same picture goes to the screen and into the file. */
class VideoLook(
  /** Android's 4x5 colour matrix (offsets 0 to 255), or null for the untouched picture. */
  val matrix: FloatArray? = null,
  /** Skin smoothing, 0 to 1. */
  val smooth: Float = 0f,
  val shape: ShapeAmounts? = null,
  /** An imported colour table, used before the matrix, and how much of it (0 to 1). */
  val lut: Lut? = null,
  val lutAmount: Float = 1f,
  /** The amounts of an effect, see Fx, or null for none. */
  val fx: FloatArray? = null,
  /** Width divided by height of the part that shows and is saved. An effect fills exactly this part. 0 is all. */
  val cut: Float = 0f,
  /** Lipstick and blush, or null for none. */
  val makeup: MakeupLook? = null,
)

/**
 * Helpers drawn only on the screen, never into the file. `peak` is the colour sharp edges get, as red, green, blue
 * from 0 to 1.
 */
class ProTools(
  val zebra: Boolean = false,
  val peaking: Boolean = false,
  val peak: FloatArray = floatArrayOf(1f, 0.23f, 0.19f),
  val histogram: Boolean = false,
) {
  val any get() = zebra || peaking || histogram
}

/**
 * Image Background: the camera sits in a shape on top of a picture. The place is the middle of the shape, as shares of
 * the whole 16:9 picture with y going down. `width` is a share of the picture's width.
 */
class VideoBox(
  val kind: String,
  val x: Float,
  val y: Float,
  val width: Float,
  /** Width divided by height. */
  val aspect: Float = if (kind == "box") 3f / 4 else 1f,
  /** How round the corners are, as a share of half the width. */
  val round: Float = when (kind) {
    "circle" -> 1f
    "box" -> 0.22f
    else -> 0.06f
  },
)

/**
 * Dual Video: one camera in `box`, the other in the area behind it. The area is given like the box (middle, width and
 * height as shares of the picture, y going down) with its corner roundness in pixels. `swap` puts the second camera in
 * the box.
 */
class DualLayout(val box: VideoBox, val backX: Float, val backY: Float, val backW: Float, val backH: Float, val backRound: Float, val swap: Boolean)

/**
 * The one place where video frames are changed. Camera frames come in, every step runs on the GPU, and the result is
 * drawn both on the screen and into the running recording.
 *
 * The camera can be swapped at any time: each camera gets its own input, and the recording only sees finished pictures.
 * All pictures inside are upright for a phone held normally, and mirrored for the front camera, as on the screen.
 */
class VideoEngine(private val app: Context) : Preview.SurfaceProvider {

  private val thread = HandlerThread("video-engine", Process.THREAD_PRIORITY_VIDEO).apply { start() }
  private val handler = Handler(thread.looper)
  /** Everything here runs on the engine's own thread. */
  val executor = Executor { handler.post(it) }

  @Volatile var look = VideoLook()
  /** Save the front camera as the screen shows it. When off, the file is turned back, so writing can be read. */
  @Volatile var mirrorFront = true
  /** The camera in a shape over `setBack`'s picture, or null for the normal full picture. */
  @Volatile var box: VideoBox? = null
  /** The watermark that goes into the file, or null for none. The screen shows its own. */
  @Volatile var stamp: String? = null
  /** Dual Video: both cameras in one picture. Null shows only the first camera. */
  @Volatile var dual: DualLayout? = null
  /** Dual Video: the second camera binds its preview here. */
  val secondCamera: Preview.SurfaceProvider = Preview.SurfaceProvider { request ->
    if (stopped) {
      request.willNotProvideSurface()
      return@SurfaceProvider
    }
    run {
      try {
        val new = open(request.resolution, !nextIsFront, asSecond = true)
        request.provideSurface(new.surface, executor) { close(new) }
      } catch (e: Exception) {
        request.willNotProvideSurface()
        onError(e)
      }
    }
    Unit
  }
  /** Zebra, focus peaking and the histogram: screen only. */
  @Volatile var tools = ProTools()
  /**
   * Before and after: the screen left of this share of its width shows the camera with no look at all. 0 is off.
   * The file never has it.
   */
  @Volatile var compare = 0f
  /** Called on the engine's thread about 8 times a second with 64 counts, dark to bright, while the histogram is on. */
  var onHistogram: (IntArray) -> Unit = {}
  /** Stabilization: the share of the picture cut away on each side to make room for it. 0 turns it off. */
  @Volatile var steady = 0f
  /** Blur behind a person, 0 to 1. Null turns the person finder off. */
  @Volatile var blur: Float? = null
  /** Called on the engine's thread with the first picture of each camera. */
  var onFirstFrame: () -> Unit = {}
  /** Called on the engine's thread when a person comes into view or leaves (only while `blur` is set). */
  var onPerson: (Boolean) -> Unit = {}
  /** Called on the engine's thread when the GPU fails. */
  var onError: (Exception) -> Unit = {}

  private var display: EGLDisplay = EGL14.EGL_NO_DISPLAY
  private var context: EGLContext = EGL14.EGL_NO_CONTEXT
  private var config: EGLConfig? = null
  private var idle: EGLSurface = EGL14.EGL_NO_SURFACE
  private var screen: Output? = null
  private var file: Output? = null
  private var clip: ClipWriter? = null
  private var input: Input? = null
  private var other: Input? = null // Dual Video's second camera
  private var otherPicture: Canvas? = null
  private var stopped = false
  private var skipped = false
  private var hint: PerformanceHintManager.Session? = null

  private var size = Size(1080, 1920) // upright
  private var first: Canvas? = null
  private var second: Canvas? = null
  private var small: Canvas? = null
  private lateinit var cameraStep: Program
  private lateinit var smoothStep: Program
  private lateinit var copyStep: Program
  private lateinit var maskStep: Program
  private lateinit var discStep: Program
  private lateinit var toolStep: Program
  private lateinit var calmStep: Program
  private var seen: Canvas? = null // a copy of what the screen shows, for the screen-only helpers
  private var tiny: Canvas? = null // the screen made very small, to count brightness
  private var toolFrames = 0

  private class Output(val surface: EGLSurface, val width: Int, val height: Int)
  private class Canvas(val texture: Int, val frame: Int, val width: Int, val height: Int)
  private class Input(val texture: Int, val source: SurfaceTexture, val surface: Surface, val size: Size, val front: Boolean) {
    val turn = FloatArray(16)
    var clockGap = Long.MIN_VALUE
    var frames = 0
  }

  // ---------------------------------------------------------------- called from outside

  /** Set just before a camera is bound: whether the next input is the front camera. */
  @Volatile var nextIsFront = false

  /** The size of the finished picture, given as the long and the short side. */
  fun setSize(long: Int, short: Int) = run {
    if (size.width == short && size.height == long) return@run
    size = Size(short, long)
    dropCanvases()
  }

  fun setScreen(surface: SurfaceTexture, width: Int, height: Int) = run {
    ready()
    dropScreen()
    screen = Output(window(surface), width, height)
  }

  /** Waits, because the surface is destroyed as soon as this returns. */
  fun clearScreen() {
    if (!thread.isAlive) return
    val done = java.util.concurrent.CountDownLatch(1)
    handler.post {
      runCatching { dropScreen() }
      done.countDown()
    }
    done.await(500, java.util.concurrent.TimeUnit.MILLISECONDS)
  }

  /** From the next frame on, everything is also written to this clip. Its shape cuts the middle out of the picture. */
  fun record(writer: ClipWriter) = run {
    ready()
    file = Output(window(writer.surface), writer.width, writer.height)
    val shape = writer.height.toFloat() / writer.width // the file lies on its side
    val whole = size.width.toFloat() / size.height
    cutX = minOf(1f, shape / whole)
    cutY = minOf(1f, whole / shape)
    clip = writer
    // Asks the phone to keep its speed up for this thread. Without it the clock drops between frames.
    if (Build.VERSION.SDK_INT >= 31 && hint == null) hint = runCatching {
      app.getSystemService(PerformanceHintManager::class.java)?.createHintSession(intArrayOf(Process.myTid()), 16_000_000L)
    }.getOrNull()
  }

  /** No more frames go to the clip. `then` runs once the last one has been handed over. */
  fun endRecord(then: () -> Unit) = run {
    clip = null
    file?.let {
      idleNow()
      EGL14.eglDestroySurface(display, it.surface)
    }
    file = null
    then()
  }

  private var cutX = 1f
  private var cutY = 1f

  // ---------------------------------------------------------------- stabilization

  private val shake = ShakePath()
  private val sensors by lazy { app.getSystemService(SensorManager::class.java) }
  private var feeling = false // whether the gyroscope is on
  private var gyroGap = Long.MIN_VALUE
  /** The corrections for the newest picture of the first camera, or null when stabilization is off. */
  private var fixes: FloatArray? = null
  /** The newest picture, for a clip that is made steady on the computer. Null when nothing is known about it. */
  private var shot: Shot? = null

  /** What the lens and the sensor of a camera are like. `wide` is its widest zoom: 1, or less with an ultra-wide lens. */
  private class Lens(val focal: Double, val shape: Double, val width: Int, val wide: Double)
  @Volatile private var lens: Lens? = null
  @Volatile private var exposure = 0L
  @Volatile private var skew = 0L
  @Volatile private var iso = 0
  @Volatile private var zoom = 1.0

  /** Call this before a camera is bound, or its pictures cannot be stabilized. */
  fun setLens(camera: (CameraCharacteristics.Key<*>) -> Any?) {
    val focal = (camera(CameraCharacteristics.LENS_INFO_AVAILABLE_FOCAL_LENGTHS) as? FloatArray)?.firstOrNull()
    val chip = camera(CameraCharacteristics.SENSOR_INFO_PHYSICAL_SIZE) as? android.util.SizeF
    val area = camera(CameraCharacteristics.SENSOR_INFO_ACTIVE_ARRAY_SIZE) as? android.graphics.Rect
    // Android 11 and newer say how far below 1x the camera goes. There its ultra-wide lens is seen whole.
    val wide = if (Build.VERSION.SDK_INT >= 30) (camera(CameraCharacteristics.CONTROL_ZOOM_RATIO_RANGE) as? android.util.Range<*>)?.lower as? Float else null
    zoom = 1.0
    lens = if (focal == null || chip == null || area == null) null
      else Lens(focal.toDouble() / chip.width, area.height().toDouble() / area.width(), area.width(), (wide ?: 1f).toDouble().coerceIn(0.3, 1.0))
  }

  /** Call this with every result of the first camera. */
  fun taken(result: CaptureResult) {
    result.get(CaptureResult.SENSOR_EXPOSURE_TIME)?.let { exposure = it }
    result.get(CaptureResult.SENSOR_ROLLING_SHUTTER_SKEW)?.let { skew = it }
    result.get(CaptureResult.SENSOR_SENSITIVITY)?.let { iso = it * (result.get(CaptureResult.CONTROL_POST_RAW_SENSITIVITY_BOOST) ?: 100) / 100 }
    val part = result.get(CaptureResult.SCALER_CROP_REGION)?.width() ?: return
    val ratio = if (Build.VERSION.SDK_INT >= 30) result.get(CaptureResult.CONTROL_ZOOM_RATIO) ?: 1f else 1f
    val seen = ratio.toDouble() * (lens?.width ?: part) / part
    // Below 1 only when the camera itself says so: then it looks through its ultra-wide lens, and a turn of the
    // phone moves the picture less. A cut that is a little larger than the sensor must not count as that.
    zoom = if (ratio < 0.99f) seen.coerceIn(0.3, 1.0) else maxOf(1.0, seen)
  }

  private val gyroscope = object : SensorEventListener {
    override fun onSensorChanged(e: SensorEvent) {
      val now = System.nanoTime()
      if (gyroGap == Long.MIN_VALUE) gyroGap = clockGap(e.timestamp, now)
      shake.turned(e.timestamp - gyroGap, e.values[0], e.values[1], e.values[2])
    }

    override fun onAccuracyChanged(s: Sensor?, a: Int) = Unit
  }

  /** The gyroscope goes off by itself when no pictures come any more. */
  private val restGyro = Runnable { feel(false) }

  private fun feel(on: Boolean) {
    if (on == feeling) return
    feeling = on
    if (on) sensors.getDefaultSensor(Sensor.TYPE_GYROSCOPE)?.let { sensors.registerListener(gyroscope, it, 5000, handler) }
    else sensors.unregisterListener(gyroscope)
    shake.forget()
  }

  /** Works out how the picture taken at `time` has to be moved. */
  private fun steadyFrame(from: Input, time: Long) {
    val lens = lens
    // A clip without stabilization keeps how the phone moved, so it can be made steady later.
    val keeps = steady <= 0f && clip != null
    shot = null
    if ((steady <= 0f && !keeps) || dual != null || lens == null) {
      fixes = null
      handler.removeCallbacks(restGyro)
      feel(false)
      return
    }
    feel(true)
    handler.removeCallbacks(restGyro)
    handler.postDelayed(restGyro, 2000)
    val short = from.size.height.toDouble() / from.size.width
    // Video uses only the middle lines of the sensor, and fewer when zoomed in. Below 1x the sensor is the one of
    // the ultra-wide lens, and that one is seen whole at the widest zoom.
    val whole = if (zoom < 1.0) lens.wide else 1.0
    val part = minOf(1.0, short / lens.shape) * minOf(1.0, whole / zoom)
    val turn = from.turn
    val now = Shot(
      time + shift, exposure, (skew * part).toLong(), (skew * (1 - part) / 2).toLong(), lens.focal * zoom, short, from.front,
      turn[1].toDouble(), turn[5].toDouble(), turn[13].toDouble(),
    )
    shot = now
    if (keeps) {
      fixes = null
      return
    }
    shake.margin = steady.toDouble()
    fixes = shake.correct(now)
  }

  /** Remembers for the clip how the phone was turned at this picture. `at` is its time in the clip. */
  private fun keepTurn(writer: ClipWriter, from: Input?, at: Long) {
    if (dual != null || fixes != null || box != null) {
      writer.trail?.spoil()
      return
    }
    val now = shot ?: return
    if (from == null) return // a held picture while the camera is swapped
    // The part of the camera picture that is in the file, for an upright phone.
    val want = size.width.toDouble() / size.height
    val trail = writer.trail
      ?: TurnTrail(writer.held, !mirrorFront, now.short * minOf(1.0, want / now.short) * cutX, minOf(1.0, now.short / want) * cutY).also { writer.trail = it }
    shake.turnOf(now)?.let { trail.add(at, lastTime, it, now.focal, now.front) }
  }

  /** For tests: moves the time of the pictures against the gyroscope, in nanoseconds. */
  @Volatile internal var shift = 0L
  /** For tests: when a picture went to the stream, and when it was taken. */
  @Volatile internal var onStreamed: ((Long, Long) -> Unit)? = null

  private fun setFixes(step: Program, from: Input?) {
    val list = fixes?.takeIf { from != null && from === input }
    GLES20.glUniform1i(step["uSteady"], if (list == null) 0 else 1)
    if (list != null) GLES20.glUniformMatrix3fv(step["uFixes"], ShakePath.LINES, false, list, 0)
  }

  // ---------------------------------------------------------------- less grain

  /** Off only in tests, to compare. */
  @Volatile internal var calms = true
  /** The largest video, by its short side, that is cleaned. */
  @Volatile internal var calmLimit = 1080
  private var clean: Canvas? = null // the newest camera picture with less grain, before any look
  private var cleanBefore: Canvas? = null
  private var glowIn: Canvas? = null // the camera very small, and that made soft: what shines in an effect
  private var glow: Canvas? = null
  private var glowReady = false
  // For the effects: how this picture is held, when it was taken, and which middle part of it they fill.
  private var fxHeld = 0
  private var fxTime = 0f
  private var fxX = 1f
  private var fxY = 1f
  private var cleanOf: Input? = null // the camera `clean` came from. Null when it is not in use.

  /**
   * In dim light every picture is full of grain, but the grain is different in each one while the scene is not. So the
   * new picture is mixed with the ones before it, wherever nothing moved. In good light there is no grain to remove and
   * this step is left out. Also left out above 1080p, where it takes too long for 30 pictures a second.
   */
  private fun calm(from: Input) {
    val grain = iso
    if (!calms || grain < LEAST_GRAIN || dual != null || size.width > calmLimit) {
      cleanOf = null
      return
    }
    val old = clean
    val target = cleanBefore ?: canvas(size.width, size.height, fine = true)
    into(target)
    val step = calmStep
    step.use()
    step.texture(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, from.texture)
    step.extra("uBefore", 1, old?.texture ?: 0)
    val share = ((grain - LEAST_GRAIN).toFloat() / (MUCH_GRAIN - LEAST_GRAIN)).coerceIn(0f, 1f)
    GLES20.glUniform1f(step["uKeep"], if (old == null || cleanOf !== from) 0f else 0.5f + 0.32f * share)
    // Measured on the TECNO LJ7: about 3.7 of 255 at ISO 6000. It grows with the root of the ISO.
    GLES20.glUniform1f(step["uGrain"], 3.7f / 255 * kotlin.math.sqrt(minOf(grain, 12800) / 6000f))
    GLES20.glUniformMatrix4fv(step["uTurn"], 1, false, from.turn, 0)
    val have = from.size.height.toFloat() / from.size.width
    val want = size.width.toFloat() / size.height
    GLES20.glUniform2f(step["uPart"], minOf(1f, want / have), minOf(1f, have / want))
    setFixes(step, from)
    // The calm path moves too, when the camera follows something. Without stabilization this is not known.
    GLES20.glUniformMatrix3fv(step["uMoved"], 1, false, shake.moved?.takeIf { fixes != null } ?: STAYS, 0)
    GLES20.glUniform2f(step["uTexel"], 1f / size.width, 1f / size.height)
    step.draw()
    clean = target
    cleanBefore = old ?: canvas(size.width, size.height, fine = true)
    cleanOf = from
  }

  // ---------------------------------------------------------------- live stream (OBS)

  private var stream: Output? = null
  private var streamGapNs = 33_333_333L
  private var streamNext = 0L
  /** How the phone is held, 0, 90, 180 or 270, for the stream's picture. Changes while streaming. */
  @Volatile var streamHeld = 0

  /**
   * From the next frame on, the finished picture (looks, beauty, filters; no buttons) is also drawn into `surface`
   * at most `fps` times a second. It lies on its side like a clip: `width` is the long side. Null stops it.
   */
  fun stream(surface: Any?, width: Int, height: Int, fps: Int) = run {
    stream?.let {
      idleNow()
      EGL14.eglDestroySurface(display, it.surface)
    }
    stream = null
    if (surface == null) return@run
    ready()
    stream = Output(window(surface), width, height)
    streamGapNs = 1_000_000_000L / fps
    streamNext = 0L
  }

  private fun drawStream(boxed: Input?, done: Canvas?, simple: Boolean, front: Boolean) {
    val out = stream ?: return
    if (StreamOut.paused) return
    val now = System.nanoTime()
    if (now < streamNext) return
    // Keeps the pace even when frames come a little early or late.
    streamNext = if (now - streamNext > streamGapNs) now + streamGapNs - 2_000_000 else streamNext + streamGapNs
    // Same middle cut as a clip of this shape.
    val shape = out.height.toFloat() / out.width
    val whole = size.width.toFloat() / size.height
    val keepX = cutX
    val keepY = cutY
    cutX = minOf(1f, shape / whole)
    cutY = minOf(1f, whole / shape)
    try {
      current(out)
      val held = streamHeld
      fxX = cutX
      fxY = cutY
      fxHeld = held
      val unmirror = front && !mirrorFront
      if (simple && size.width <= 1080) copy(done!!, out, cut(fileTurn(held, unmirror)), size.height.toFloat())
      else drawCamera(boxed, Draw(out.width, out.height, cut(fileTurn(held, false)), size.height.toFloat(), done,
        flipX = unmirror && held % 180 == 0, flipY = unmirror && held % 180 != 0))
      EGLExt.eglPresentationTimeANDROID(display, out.surface, now)
      onStreamed?.invoke(now, lastTime)
      EGL14.eglSwapBuffers(display, out.surface)
    } finally {
      cutX = keepX
      cutY = keepY
    }
  }

  /** The effects fill what the screen shows, which is also what a clip saves. */
  private fun aimEffects(look: VideoLook, time: Long) {
    val whole = size.width.toFloat() / size.height
    val shape = if (look.cut > 0f) look.cut else whole
    fxX = minOf(1f, shape / whole)
    fxY = minOf(1f, whole / shape)
    fxHeld = clip?.held ?: 0
    fxTime = Fx.time(time)
  }

  /** The soft copy of the camera that shines in an effect. While a camera is swapped, the last one stays. */
  private fun shine(from: Input) {
    val w = size.width / 8
    val h = size.height / 8
    val sharp = glowIn ?: canvas(w, h).also { glowIn = it }
    into(sharp)
    drawCamera(from, Draw(w, h, plain = true))
    val soft = glow ?: canvas(w, h).also { glow = it }
    into(soft)
    disc(sharp, null, Fx.GLOW_SIZE * 1.3f * w)
    glowReady = true
  }

  /**
   * Call this just before the camera is swapped. The last picture stays, going softly out of focus, on the screen and
   * in the running clip until the next camera delivers.
   */
  fun hold() = run {
    val from = input ?: return@run
    if (from.frames == 0) return@run
    idleNow()
    val w = (size.width * minOf(1f, 1080f / size.width)).toInt()
    val h = w * size.height / size.width
    val sharp = still ?: canvas(w, h).also { still = it }
    into(sharp)
    drawCamera(from, Draw(w, h, plain = true))
    val little = stillSmall ?: canvas(w / 6, h / 6).also { stillSmall = it }
    into(little)
    copy(sharp, Output(idle, little.width, little.height), SAME, little.height.toFloat())
    val soft = stillSoft ?: canvas(w / 6, h / 6).also { stillSoft = it }
    into(soft)
    disc(little, null, 0.05f * little.width)
    input = null
    heldFront = from.front
    heldSince = System.nanoTime()
    lag = heldSince - lastTime
    fadeSince = 0L
    mask = null
    handler.removeCallbacks(holding)
    handler.post(holding)
  }

  private var still: Canvas? = null
  private var stillSmall: Canvas? = null
  private var stillSoft: Canvas? = null
  private var heldFront = false
  private var lastTime = 0L // when the newest camera picture was taken
  private var lag = 0L // pictures reach us this long after that. Held ones keep it, so times go on evenly.
  private var heldSince = 0L // 0 when nothing is held
  private var fadeSince = 0L // when the next camera's first picture came

  /** Draws the held picture at the normal speed, so the clip has no hole. */
  private val holding = object : Runnable {
    override fun run() {
      if (stopped || heldSince == 0L || fadeSince != 0L) return
      handler.postDelayed(this, 33)
      try {
        show(null, System.nanoTime() - lag)
      } catch (e: Exception) {
        heldSince = 0L
        onError(e)
      }
    }
  }

  fun release() {
    if (latest === this) latest = null
    handler.post {
      handler.removeCallbacks(restGyro)
      feel(false)
      stopped = true
      segmenter?.close()
      segmenter = null
      if (Build.VERSION.SDK_INT >= 31) hint?.close()
      runCatching { dropScreen() }
      runCatching { stream?.let { EGL14.eglDestroySurface(display, it.surface) }; stream = null }
      runCatching { dropCanvases() }
      if (display != EGL14.EGL_NO_DISPLAY) {
        EGL14.eglMakeCurrent(display, EGL14.EGL_NO_SURFACE, EGL14.EGL_NO_SURFACE, EGL14.EGL_NO_CONTEXT)
        EGL14.eglDestroySurface(display, idle)
        EGL14.eglDestroyContext(display, context)
        EGL14.eglReleaseThread()
        display = EGL14.EGL_NO_DISPLAY
      }
      // The camera may still give its surface back a little later, so the thread stays for a moment.
      handler.postDelayed({ thread.quitSafely() }, 3000)
    }
  }

  /** Runs on the engine's thread. A GPU failure is reported and never crashes the app. */
  private fun run(block: () -> Unit) {
    handler.post {
      if (stopped) return@post
      try {
        block()
      } catch (e: Exception) {
        Log.e(TAG, "The video engine failed", e)
        onError(e)
      }
    }
  }

  // ---------------------------------------------------------------- camera in

  override fun onSurfaceRequested(request: SurfaceRequest) {
    if (stopped) {
      request.willNotProvideSurface()
      return
    }
    try {
      val new = open(request.resolution, nextIsFront)
      request.provideSurface(new.surface, executor) { close(new) }
    } catch (e: Exception) {
      request.willNotProvideSurface()
      onError(e)
    }
  }

  /** A new source of pictures. They lie on their side, as camera pictures do. Engine thread only. */
  private fun open(resolution: Size, front: Boolean, asSecond: Boolean = false): Input {
    ready()
    val ids = IntArray(1)
    GLES20.glGenTextures(1, ids, 0)
    GLES20.glBindTexture(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, ids[0])
    smoothEdges(GLES11Ext.GL_TEXTURE_EXTERNAL_OES)
    val source = SurfaceTexture(ids[0])
    source.setDefaultBufferSize(resolution.width, resolution.height)
    val new = Input(ids[0], source, Surface(source), resolution, front)
    source.setOnFrameAvailableListener({ run { frame(new) } }, handler)
    if (asSecond) other = new else input = new
    Log.i(TAG, "camera input $resolution, front=$front")
    return new
  }

  private fun close(old: Input) {
    if (input === old) input = null
    if (other === old) other = null
    old.source.setOnFrameAvailableListener(null)
    old.surface.release()
    old.source.release()
    if (!stopped) GLES20.glDeleteTextures(1, intArrayOf(old.texture), 0)
  }

  /** For tests: a surface that takes pictures from something other than a camera. */
  fun openSource(resolution: Size, front: Boolean, ready: (Surface) -> Unit) = run { ready(open(resolution, front).surface) }

  private fun frame(from: Input) {
    if (from === other) {
      // The second camera only keeps its newest picture. The first one decides when a picture is made.
      from.source.updateTexImage()
      from.source.getTransformMatrix(from.turn)
      if (from.frames++ == 0) Log.i(TAG, "second camera: first picture")
      return
    }
    if (from !== input) return // a camera that was just swapped out
    idleNow()
    from.source.updateTexImage()
    from.source.getTransformMatrix(from.turn)
    val now = System.nanoTime()
    // Some cameras count time while the phone sleeps and some do not. Sound uses System.nanoTime, so frames must too.
    if (from.clockGap == Long.MIN_VALUE) from.clockGap = clockGap(from.source.timestamp, now)
    if (from.frames++ == 0) {
      Log.i(TAG, "first camera: first picture, dual=${dual != null}")
      if (heldSince != 0L) {
        Log.i(TAG, "camera swapped in ${(now - heldSince) / 1_000_000} ms")
        fadeSince = now
      }
      shake.forget()
      onFirstFrame()
    }
    lastTime = from.source.timestamp - from.clockGap
    steadyFrame(from, lastTime)
    show(from, lastTime)
  }

  /** What to take off a time stamp to get System.nanoTime. */
  private fun clockGap(stamp: Long, now: Long): Long {
    val other = SystemClock.elapsedRealtimeNanos() - now
    return if (abs(stamp - now) <= abs(stamp - other - now)) 0L else other
  }

  /** One picture for the file and the screen. Without a camera (`from` is null) it is the held one. */
  private fun show(from: Input?, time: Long) {
    val began = System.nanoTime()
    idleNow()
    if (fadeSince != 0L && began - fadeSince > FADE) {
      fadeSince = 0L
      heldSince = 0L
    }
    val look = look
    val shape = look.shape?.takeIf { it.any }
    if (from != null) {
      calm(from)
      if (shape != null || look.makeup != null) lookForFace(from) else faces = null
      if (blur != null) lookForPerson(from) else person = 0f
    }
    // Smoothing needs the finished colours around each point, so it works from a stored picture. Without it the
    // camera is drawn straight to the file and the screen: a stored 4K picture costs too much time per frame.
    // Dual Video: the camera behind is drawn first into a stored picture, the boxed one goes through every step.
    val pair = dual?.takeIf { from != null && (other?.frames ?: 0) > 0 }
    val boxed = if (pair != null && pair.swap) other!! else from
    if (pair != null) paintBehind(if (pair.swap) from!! else other!!)
    dualNow = pair
    aimEffects(look, time)
    if (look.fx != null && look.fx[Fx.GLOW] > 0f && boxed != null) shine(boxed)
    val done = if (look.smooth > 0f) paint(boxed) else null
    val simple = done != null && look.fx == null && box == null && pair == null && person == 0f
    val front = boxed?.front ?: heldFront
    val writer = clip
    val out = file
    if (writer != null && out != null) {
      val at = writer.timeOf(time, true)
      if (at != null) {
        current(out)
        val unmirror = front && !mirrorFront
        if (simple && size.width <= 1080) copy(done!!, out, cut(fileTurn(writer.held, unmirror)), size.height.toFloat())
        else drawCamera(boxed, Draw(out.width, out.height, cut(fileTurn(writer.held, false)), size.height.toFloat(), done,
          flipX = unmirror && writer.held % 180 == 0, flipY = unmirror && writer.held % 180 != 0))
        stamp?.takeIf { it.isNotBlank() }?.let { drawStamp(it, out, (90 + writer.held) % 360) }
        EGLExt.eglPresentationTimeANDROID(display, out.surface, at)
        EGL14.eglSwapBuffers(display, out.surface)
        writer.frameSent(at)
        keepTurn(writer, from, at)
      }
    }
    drawStream(boxed, done, simple, front)
    aimEffects(look, time)
    // The file comes first. When it took most of this frame's time, the screen skips one, but never two in a row.
    val skip = writer != null && !skipped && System.nanoTime() - began > 18_000_000
    skipped = skip
    if (!skip) screen?.let {
      current(it)
      EGL14.eglSwapInterval(display, 0) // a busy screen must never hold up the recording
      val turn = fill(it)
      val compare = compare
      if (simple && compare <= 0f && it.width <= done!!.height) copy(done, it, turn, it.height / turn[5])
      else drawCamera(boxed, Draw(it.width, it.height, turn, it.height / turn[5], done, compare = compare))
      val tools = tools
      if (tools.any) drawTools(it, tools)
      EGL14.eglSwapBuffers(display, it.surface)
    }
    if (Build.VERSION.SDK_INT >= 31) hint?.reportActualWorkDuration(System.nanoTime() - began)
    if (TIMING) {
      spent += System.nanoTime() - began
      if (++shown % 60 == 0) {
        Log.i(TAG, "each picture took ${spent / 60_000} us")
        spent = 0
      }
    }
  }

  /**
   * The screen-only helpers. What was just drawn on the screen is copied, then zebra stripes and edge colour are laid
   * over it. The file was already written above, so nothing here can get into it.
   */
  private fun drawTools(to: Output, tools: ProTools) {
    // Not `run {}` here: in this class that name posts the block to the engine thread.
    var copy = seen
    if (copy == null || copy.width != to.width || copy.height != to.height) {
      copy?.let { old ->
        GLES20.glDeleteFramebuffers(1, intArrayOf(old.frame), 0)
        GLES20.glDeleteTextures(1, intArrayOf(old.texture), 0)
      }
      copy = canvas(to.width, to.height)
      seen = copy
    }
    GLES20.glBindFramebuffer(GLES20.GL_FRAMEBUFFER, 0)
    GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, copy.texture)
    GLES20.glCopyTexSubImage2D(GLES20.GL_TEXTURE_2D, 0, 0, 0, 0, 0, to.width, to.height)

    if (tools.zebra || tools.peaking) {
      GLES20.glViewport(0, 0, to.width, to.height)
      GLES20.glEnable(GLES20.GL_BLEND)
      GLES20.glBlendFunc(GLES20.GL_SRC_ALPHA, GLES20.GL_ONE_MINUS_SRC_ALPHA)
      toolStep.use()
      toolStep.texture(GLES20.GL_TEXTURE_2D, copy.texture)
      GLES20.glUniform1i(toolStep["uZebra"], if (tools.zebra) 1 else 0)
      GLES20.glUniform1i(toolStep["uPeak"], if (tools.peaking) 1 else 0)
      GLES20.glUniform3f(toolStep["uPeakColor"], tools.peak[0], tools.peak[1], tools.peak[2])
      // Edges are looked for 1.5 screen pixels apart, so the check works at any screen size.
      GLES20.glUniform2f(toolStep["uTexel"], 1.5f / to.width, 1.5f / to.height)
      GLES20.glUniform1f(toolStep["uTime"], (System.nanoTime() / 1_000_000 % 100_000) / 1000f)
      toolStep.draw()
      GLES20.glDisable(GLES20.GL_BLEND)
    }

    // The histogram reads back a 64 x 36 picture, which costs almost nothing, every fourth frame.
    if (tools.histogram && ++toolFrames % 4 == 0) {
      val small = tiny ?: canvas(HIST_W, HIST_H).also { tiny = it }
      into(small)
      copyStep.use()
      copyStep.texture(GLES20.GL_TEXTURE_2D, copy.texture)
      GLES20.glUniformMatrix4fv(copyStep["uTurn"], 1, false, SAME, 0)
      GLES20.glUniform2f(copyStep["uSpread"], 0f, 0f)
      copyStep.draw()
      val pixels = ByteBuffer.allocateDirect(HIST_W * HIST_H * 4).order(ByteOrder.nativeOrder())
      GLES20.glReadPixels(0, 0, HIST_W, HIST_H, GLES20.GL_RGBA, GLES20.GL_UNSIGNED_BYTE, pixels)
      val bins = IntArray(64)
      for (i in 0 until HIST_W * HIST_H) {
        val r = pixels.get(i * 4).toInt() and 0xFF
        val g = pixels.get(i * 4 + 1).toInt() and 0xFF
        val b = pixels.get(i * 4 + 2).toInt() and 0xFF
        bins[((r * 54 + g * 183 + b * 19) shr 8).coerceIn(0, 255) shr 2]++
      }
      GLES20.glBindFramebuffer(GLES20.GL_FRAMEBUFFER, 0)
      onHistogram(bins)
    }
  }

  private var mark = 0 // the texture with the watermark
  private var markOf: Pair<String, Int>? = null // the text and picture size it was made for
  private var markWidth = 0
  private var markHeight = 0

  private fun drawStamp(text: String, to: Output, turned: Int) {
    val short = minOf(to.width, to.height)
    if (markOf != text to short) {
      val picture = Stamp.draw(text, short)
      if (mark == 0) mark = IntArray(1).also { GLES20.glGenTextures(1, it, 0) }[0]
      GLES20.glActiveTexture(GLES20.GL_TEXTURE0)
      GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, mark)
      GLUtils.texImage2D(GLES20.GL_TEXTURE_2D, 0, picture, 0)
      smoothEdges(GLES20.GL_TEXTURE_2D)
      markWidth = picture.width
      markHeight = picture.height
      picture.recycle()
      markOf = text to short
    }
    val at = Stamp.spot(to.width, to.height, turned, markWidth, markHeight)
    GLES20.glViewport(at.x, at.y, at.width, at.height)
    copyStep.use()
    copyStep.texture(GLES20.GL_TEXTURE_2D, mark)
    GLES20.glUniformMatrix4fv(copyStep["uTurn"], 1, false, at.turn, 0)
    GLES20.glUniform2f(copyStep["uSpread"], 0f, 0f)
    GLES20.glEnable(GLES20.GL_BLEND)
    GLES20.glBlendFunc(GLES20.GL_ONE, GLES20.GL_ONE_MINUS_SRC_ALPHA)
    copyStep.draw()
    GLES20.glDisable(GLES20.GL_BLEND)
  }

  private var spent = 0L
  private var shown = 0
  private var dualNow: DualLayout? = null

  /** Dual Video: the camera behind the box, upright and without any look, at most 1080 wide. */
  private fun paintBehind(from: Input) {
    val scale = minOf(1f, 1080f / size.width)
    val w = (size.width * scale).toInt()
    val h = (size.height * scale).toInt()
    val target = otherPicture ?: canvas(w, h).also { otherPicture = it }
    into(target)
    drawCamera(from, Draw(w, h, plain = true))
  }

  private fun current(to: Output) {
    EGL14.eglMakeCurrent(display, to.surface, to.surface, context)
    GLES20.glBindFramebuffer(GLES20.GL_FRAMEBUFFER, 0)
  }

  // ---------------------------------------------------------------- the steps

  /**
   * Runs every step into a stored picture, at most 1080 wide. A 4K one is too slow for 30 pictures a second, so there
   * only the difference that smoothing makes is taken from here and added to the full camera picture.
   */
  private fun paint(from: Input?): Canvas {
    val scale = minOf(1f, 1080f / size.width)
    val w = (size.width * scale).toInt()
    val h = (size.height * scale).toInt()
    val target = first ?: canvas(w, h).also { first = it }
    into(target)
    drawCamera(from, Draw(w, h, alone = true))
    val soft = second ?: canvas(w, h).also { second = it }
    into(soft)
    smoothStep.use()
    smoothStep.texture(GLES20.GL_TEXTURE_2D, target.texture)
    GLES20.glUniformMatrix4fv(smoothStep["uTurn"], 1, false, SAME, 0)
    GLES20.glUniform2f(smoothStep["uTexel"], 1f / w, 1f / h)
    GLES20.glUniform1f(smoothStep["uStrength"], look.smooth.coerceIn(0f, 1f))
    GLES20.glUniform1f(smoothStep["uRadius"], (2f + 4f * look.smooth) * w / 400f)
    smoothStep.draw()
    return soft
  }

  /** How to draw the camera once. */
  private class Draw(
    val width: Int,
    val height: Int,
    /** Places the upright picture on what is drawn: turned for the file, cut to fit for the screen. */
    val turn: FloatArray = SAME,
    /** How many drawn pixels the whole picture's long side takes. */
    val long: Float = height.toFloat(),
    val soft: Canvas? = null,
    /** Only the camera as it comes, with no look at all. */
    val plain: Boolean = false,
    /** With colours and face shape, but without the box and the person blur. */
    val alone: Boolean = plain,
    /** Turn only the camera around, for a front camera that is saved unmirrored. */
    val flipX: Boolean = false,
    val flipY: Boolean = false,
    /** Left of this share of the width, only the camera as it comes. */
    val compare: Float = 0f,
  )

  private fun drawCamera(from: Input?, draw: Draw) {
    val look = look
    val step = cameraStep
    GLES20.glViewport(0, 0, draw.width, draw.height)
    step.use()
    // Samplers of different kinds may not share a place, so each has its own, also when it is not used.
    step.texture(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, from?.texture ?: 0)
    val soft = draw.soft
    step.extra("uBefore", 1, if (soft != null) first!!.texture else 0)
    step.extra("uSoft", 2, soft?.texture ?: 0)
    GLES20.glUniform1i(step["uSmooths"], if (soft != null) 1 else 0)
    GLES20.glUniformMatrix4fv(step["uTurn"], 1, false, from?.turn ?: SAME, 0)
    GLES20.glUniformMatrix4fv(step["uPlace"], 1, false, draw.turn, 0)
    GLES20.glUniform2f(step["uFlip"], if (draw.flipX) -1f else 1f, if (draw.flipY) -1f else 1f)
    GLES20.glUniform1f(step["uCompare"], draw.compare)

    // The camera's own picture lies on its side. Cut the middle out when its shape is not the wanted one.
    val have = if (from == null) 1f else from.size.height.toFloat() / from.size.width
    val want = if (from == null) 1f else size.width.toFloat() / size.height
    GLES20.glUniform2f(step["uPart"], minOf(1f, want / have), minOf(1f, have / want))

    // The picture held while the camera is swapped, and the fade to the new one.
    val now = System.nanoTime()
    val isHeld = heldSince != 0L && still != null && !draw.plain
    val stay = if (!isHeld) 0f else if (from == null || fadeSince == 0L) 1f else 1f - ((now - fadeSince).toFloat() / FADE).coerceIn(0f, 1f)
    GLES20.glUniform1f(step["uStay"], stay)
    GLES20.glUniform1f(step["uStayBlur"], if (isHeld) ((now - heldSince) / 180e6f).coerceIn(0f, 1f) else 0f)
    step.extra("uStill", 3, if (isHeld) still!!.texture else 0)
    step.extra("uStillSoft", 4, if (isHeld) stillSoft!!.texture else 0)

    // Image Background
    val pair = if (draw.alone) null else dualNow
    val box = if (draw.alone) null else pair?.box ?: box
    var long = draw.long
    GLES20.glUniform1i(step["uBoxed"], if (box == null) 0 else 1)
    if (box != null) {
      val halfW = box.width * size.width / 2
      val halfH = halfW / box.aspect
      val whole = size.width.toFloat() / size.height
      val partX = minOf(1f, box.aspect / whole)
      val partY = minOf(1f, whole / box.aspect)
      GLES20.glUniform4f(step["uBox"], box.x, 1 - box.y, halfW, halfH)
      GLES20.glUniform2f(step["uBoxPart"], partX, partY)
      GLES20.glUniform1f(step["uRound"], halfW * box.round)
      GLES20.glUniform1f(step["uEdge"], maxOf(1f, size.height / draw.long) * 1.5f)
      long *= 2 * halfH / size.height / partY
      if (pair == null) GLES20.glUniform2f(step["uBackPart"], minOf(1f, whole / backShape), minOf(1f, backShape / whole))
      else GLES20.glUniform2f(step["uBackPart"], 1f, 1f)
    }
    if (pair != null) {
      GLES20.glUniform4f(step["uBackArea"], pair.backX, 1 - pair.backY, pair.backW, pair.backH)
      GLES20.glUniform1f(step["uBackRound"], pair.backRound)
    } else {
      GLES20.glUniform4f(step["uBackArea"], 0.5f, 0.5f, 1f, 1f)
      GLES20.glUniform1f(step["uBackRound"], -1f)
    }
    // A stored picture lies the other way up from a loaded one.
    GLES20.glUniform1i(step["uBackUp"], if (pair != null) 1 else 0)
    step.extra("uBack", 5, if (pair != null) otherPicture!!.texture else back)

    // Person blur
    val blurs = !draw.alone && person > 0f && far != null
    GLES20.glUniform1f(step["uPerson"], if (blurs) person else 0f)
    step.extra("uMask", 6, if (blurs) fine!!.texture else 0)
    step.extra("uFar", 7, if (blurs) far!!.texture else 0)

    // Imported colours
    val table = if (draw.plain) null else look.lut
    if (table != null) load(table)
    GLES20.glActiveTexture(GLES20.GL_TEXTURE8)
    GLES20.glBindTexture(GLES30.GL_TEXTURE_3D, if (table != null) lutTexture else 0)
    GLES20.glUniform1i(step["uLut"], 8)
    GLES20.glActiveTexture(GLES20.GL_TEXTURE0)
    GLES20.glUniform1f(step["uLutAmount"], if (table != null) look.lutAmount.coerceIn(0f, 1f) else 0f)
    if (table != null) {
      GLES20.glUniform1f(step["uLutSize"], table.size.toFloat())
      GLES20.glUniform3fv(step["uLutFrom"], 1, table.from, 0)
      GLES20.glUniform3f(step["uLutScale"], 1 / (table.to[0] - table.from[0]), 1 / (table.to[1] - table.from[1]), 1 / (table.to[2] - table.from[2]))
    }

    setFixes(step, from)
    val shows = if (fixes != null && from === input) 1 - 2 * steady else 1f // the share of the camera picture that is left
    val calmed = clean?.takeIf { from != null && from === cleanOf && from === input }
    GLES20.glUniform1i(step["uCalmed"], if (calmed == null) 0 else 1)
    step.extra("uClean", 9, calmed?.texture ?: 0)
    val spread = if (from == null) 0f else if (calmed != null) spread(calmed.height / long)
      else spread(maxOf(from.size.width, from.size.height) * shows / long)
    if (calmed != null) GLES20.glUniform2f(step["uSpread"], spread / calmed.width, spread / calmed.height)
    else if (from != null) GLES20.glUniform2f(step["uSpread"], spread / from.size.height, spread / from.size.width)
    else GLES20.glUniform2f(step["uSpread"], 0f, 0f)
    val m = if (draw.plain) PLAIN else look.matrix ?: PLAIN
    GLES20.glUniformMatrix3fv(step["uColour"], 1, false, floatArrayOf(m[0], m[5], m[10], m[1], m[6], m[11], m[2], m[7], m[12]), 0)
    GLES20.glUniform3f(step["uAdd"], m[4] / 255f, m[9] / 255f, m[14] / 255f)
    val points = faces
    // Makeup: the map of where it goes lies over the camera picture, so the face warps move it with the face.
    val paint = look.makeup?.takeIf { !draw.plain && points != null }
    if (paint != null) loadMakeup(points!!, paint)
    step.extra("uMakeup", 11, if (paint != null) makeupTexture else 0)
    GLES20.glUniform1i(step["uMakeupOn"], if (paint == null) 0 else 1)
    if (paint != null) {
      GLES20.glUniform3fv(step["uLip"], 1, paint.lip, 0)
      GLES20.glUniform3fv(step["uLipSet"], 1, paint.lipSet, 0)
      GLES20.glUniform3fv(step["uBlush"], 1, paint.blush, 0)
      GLES20.glUniform1f(step["uBlushAmount"], paint.blushAmount)
    }
    val shape = look.shape?.takeIf { it.any && !draw.plain }
    // While a picture is held its face does not move, so the warps stay with it.
    val warps = if (shape != null && points != null) FaceShape.warps(points, shape) else null
    GLES20.glUniform1i(step["uWarps"], if (warps == null) 0 else 1)
    GLES20.glUniform2f(step["uSize"], size.width.toFloat(), size.height.toFloat())

    // Effects
    val fx = if (draw.alone) null else look.fx
    GLES20.glUniform1i(step["uFxOn"], if (fx == null) 0 else 1)
    val shines = fx != null && glowReady
    step.extra("uGlow", 10, if (shines) glow!!.texture else 0)
    if (fx != null) {
      val side = fxHeld % 180 != 0
      val w = size.width * fxX
      val h = size.height * fxY
      GLES20.glUniform1i(step["uFxSide"], if (side) 1 else 0)
      GLES20.glUniform2f(step["uFxPart"], fxX, fxY)
      GLES20.glUniform2f(step["uArea"], if (side) h else w, if (side) w else h)
      GLES20.glUniform1f(step["uTime"], fxTime)
      GLES20.glUniform4fv(step["uFxA"], 1, fx, 0)
      GLES20.glUniform4fv(step["uFxB"], 1, fx, 4)
      GLES20.glUniform4f(step["uFxC"], fx[8], fx[9], if (shines) fx[10] else 0f, fx[11])
    }
    if (warps != null) {
      GLES20.glUniform4fv(step["uCircles"], FaceShape.SLOTS, warps.first, 0)
      GLES20.glUniform4fv(step["uMoves"], FaceShape.SLOTS, warps.second, 0)
    }
    step.draw()
  }

  /** A 4K picture on a smaller screen skips pixels, which looks like noise. Four samples this far apart average them. */
  private fun spread(times: Float) = if (times > 1.2f) times / 4 else 0f

  /** `long` is how many drawn pixels the whole picture's long side takes. */
  private fun copy(from: Canvas, to: Output, turn: FloatArray, long: Float) {
    GLES20.glViewport(0, 0, to.width, to.height)
    copyStep.use()
    copyStep.texture(GLES20.GL_TEXTURE_2D, from.texture)
    GLES20.glUniformMatrix4fv(copyStep["uTurn"], 1, false, turn, 0)
    val spread = spread(maxOf(from.width, from.height) / long)
    GLES20.glUniform2f(copyStep["uSpread"], spread / from.width, spread / from.height)
    copyStep.draw()
  }

  /** A round blur, like a lens out of focus. What `keep` marks as a person does not leak into it. */
  private fun disc(from: Canvas, keep: Canvas?, radius: Float) {
    discStep.use()
    discStep.texture(GLES20.GL_TEXTURE_2D, from.texture)
    discStep.extra("uMask", 1, keep?.texture ?: 0)
    GLES20.glUniform1i(discStep["uMasked"], if (keep != null) 1 else 0)
    GLES20.glUniform2f(discStep["uRadius"], radius / from.width, radius / from.height)
    discStep.draw()
  }

  // ---------------------------------------------------------------- imported colours and the background picture

  private var lutTexture = 0
  private var lutLoaded: Lut? = null

  private fun load(table: Lut) {
    if (lutLoaded === table) return
    if (lutTexture == 0) lutTexture = IntArray(1).also { GLES20.glGenTextures(1, it, 0) }[0]
    GLES20.glActiveTexture(GLES20.GL_TEXTURE8)
    GLES20.glBindTexture(GLES30.GL_TEXTURE_3D, lutTexture)
    val n = table.size
    // Half floats, so soft gradients such as a sky do not break into steps.
    GLES30.glTexImage3D(GLES30.GL_TEXTURE_3D, 0, GLES30.GL_RGB16F, n, n, n, 0, GLES30.GL_RGB, GLES20.GL_FLOAT, table.buffer())
    smoothEdges(GLES30.GL_TEXTURE_3D)
    GLES20.glTexParameteri(GLES30.GL_TEXTURE_3D, GLES30.GL_TEXTURE_WRAP_R, GLES20.GL_CLAMP_TO_EDGE)
    GLES20.glActiveTexture(GLES20.GL_TEXTURE0)
    lutLoaded = table
  }

  private var makeupTexture = 0
  private var makeupOf: Any? = null // the faces and makeup the map was drawn for

  /** Draws the makeup map again when a face or the makeup changed. Faces come about 12 times a second. */
  private fun loadMakeup(points: List<Array<PointF>>, paint: MakeupLook) {
    val key = points to paint
    if (makeupOf == key) return
    makeupOf = key
    // The points count y upward, and so do the rows of an OpenGL picture, so the map needs no turning.
    val scale = 480f / maxOf(size.width, size.height)
    val map = Makeup.map(points, paint, (size.width * scale).toInt(), (size.height * scale).toInt(), scale)
    val fresh = makeupTexture == 0
    if (fresh) makeupTexture = IntArray(1).also { GLES20.glGenTextures(1, it, 0) }[0]
    GLES20.glActiveTexture(GLES20.GL_TEXTURE11)
    GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, makeupTexture)
    android.opengl.GLUtils.texImage2D(GLES20.GL_TEXTURE_2D, 0, map, 0)
    if (fresh) smoothEdges(GLES20.GL_TEXTURE_2D)
    GLES20.glActiveTexture(GLES20.GL_TEXTURE0)
    map.recycle()
  }

  private var back = 0
  private var backShape = 1f // width divided by height

  /** The picture behind the box. The engine recycles it. */
  fun setBack(picture: Bitmap) = run {
    ready()
    idleNow()
    if (back == 0) back = IntArray(1).also { GLES20.glGenTextures(1, it, 0) }[0]
    GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, back)
    GLUtils.texImage2D(GLES20.GL_TEXTURE_2D, 0, picture, 0)
    GLES20.glGenerateMipmap(GLES20.GL_TEXTURE_2D)
    smoothEdges(GLES20.GL_TEXTURE_2D)
    GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_MIN_FILTER, GLES20.GL_LINEAR_MIPMAP_LINEAR)
    backShape = picture.width.toFloat() / picture.height
    picture.recycle()
  }

  // ---------------------------------------------------------------- the person

  private var segmenter: Segmenter? = null
  private var asked: Canvas? = null // the picture the finder is working on
  private var seenIn: Canvas? = null // the picture the newest mask was made from
  private var rough = 0 // the newest mask, as a texture
  private var mask: FloatArray? = null
  private var fine: Canvas? = null // the mask pulled onto the edges of the newest picture
  private var low: Canvas? = null
  private var far: Canvas? = null // the blurred background
  private var farRough: Canvas? = null
  private var person = 0f // 0 to 1: fades the blur in and out as a person comes and goes
  private var wasPerson: Boolean? = null
  private var hasPerson = false
  private var searching = false
  private var maskCount = 0
  private var maskTime = 0L

  /** Finds the person in the newest picture and prepares the blurred background. */
  private fun lookForPerson(from: Input) {
    if (!searching) askForPerson(from)
    val goal = if (mask != null && hasPerson && (blur ?: 0f) > 0f) 1f else 0f
    person = if (goal > person) minOf(goal, person + 0.15f) else maxOf(goal, person - 0.15f)
    if (person == 0f || mask == null) {
      if (mask == null) person = 0f
      return
    }
    // The mask is small and one or two pictures old. Points of the new picture take the mask of nearby points with
    // the same colour in the old one, which puts the outline back on the real edge.
    val edge = fine ?: canvas(size.width / 2, size.height / 2).also { fine = it }
    into(edge)
    maskStep.use()
    maskStep.texture(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, from.texture)
    maskStep.extra("uMask", 1, rough)
    maskStep.extra("uGuide", 2, seenIn!!.texture)
    GLES20.glUniformMatrix4fv(maskStep["uTurn"], 1, false, from.turn, 0)
    val have = from.size.height.toFloat() / from.size.width
    val want = size.width.toFloat() / size.height
    GLES20.glUniform2f(maskStep["uPart"], minOf(1f, want / have), minOf(1f, have / want))
    setFixes(maskStep, from)
    GLES20.glUniform2f(maskStep["uTexel"], 1f / seenIn!!.width, 1f / seenIn!!.height)
    maskStep.draw()

    val w = size.width / 3
    val h = size.height / 3
    val little = low ?: canvas(w, h).also { low = it }
    into(little)
    drawCamera(from, Draw(w, h, plain = true))
    val amount = blur ?: 0f
    val firstPass = farRough ?: canvas(w, h).also { farRough = it }
    into(firstPass)
    disc(little, edge, maxOf(1.5f, w * (0.004f + 0.036f * amount)))
    // A second, small one takes away the dots of the first.
    val done = far ?: canvas(w, h).also { far = it }
    into(done)
    disc(firstPass, null, maxOf(1f, w * 0.006f * amount))
  }

  private fun askForPerson(from: Input) {
    val w = 256
    val h = (256 * size.height / size.width) / 2 * 2
    val target = asked ?: canvas(w, h)
    asked = null
    into(target)
    drawCamera(from, Draw(w, h, plain = true))
    val began = System.nanoTime()
    val picture = read(target)
    val finder = segmenter ?: Portrait.liveSegmenter().also { segmenter = it }
    searching = true
    val epoch = from
    finder.process(InputImage.fromBitmap(picture, 0)).addOnCompleteListener { task ->
      val result = if (task.isSuccessful) task.result else null // asking a failed task for its result throws
      val values = result?.let { FloatArray(it.width * it.height).also { all -> it.buffer.rewind(); it.buffer.asFloatBuffer().get(all) } }
      val across = result?.width ?: 0
      val down = result?.height ?: 0
      picture.recycle()
      handler.post {
        searching = false
        if (stopped) return@post
        if (values == null || input !== epoch) {
          asked = target
          return@post
        }
        try {
          idleNow()
          take(values, across, down)
          asked = seenIn
          seenIn = target
          maskTime += System.nanoTime() - began
          if (++maskCount % 60 == 0) {
            Log.i(TAG, "each mask took ${maskTime / 60_000_000} ms")
            maskTime = 0
          }
        } catch (e: Exception) {
          onError(e)
        }
      }
    }
  }

  private fun take(new: FloatArray, across: Int, down: Int) {
    val old = mask
    var sum = 0f
    val bytes = ByteBuffer.allocateDirect(new.size)
    for (i in new.indices) {
      // Small changes are noise and are softened. Large ones are movement and count at once.
      if (old != null && old.size == new.size) {
        val change = new[i] - old[i]
        new[i] = old[i] + change * minOf(1f, 0.35f + 2f * abs(change))
      }
      sum += new[i]
      bytes.put((new[i] * 255).roundToInt().coerceIn(0, 255).toByte())
    }
    bytes.position(0)
    if (rough == 0) rough = IntArray(1).also { GLES20.glGenTextures(1, it, 0) }[0]
    GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, rough)
    GLES20.glPixelStorei(GLES20.GL_UNPACK_ALIGNMENT, 1)
    GLES20.glTexImage2D(GLES20.GL_TEXTURE_2D, 0, GLES30.GL_R8, across, down, 0, GLES30.GL_RED, GLES20.GL_UNSIGNED_BYTE, bytes)
    GLES20.glPixelStorei(GLES20.GL_UNPACK_ALIGNMENT, 4)
    smoothEdges(GLES20.GL_TEXTURE_2D)
    mask = new
    // Two limits, so somebody at the edge of the picture does not switch the blur on and off.
    val share = sum / new.size
    hasPerson = share > if (hasPerson) 0.02f else 0.035f
    if (hasPerson != wasPerson) {
      wasPerson = hasPerson
      onPerson(hasPerson)
    }
  }

  /** The picture on a canvas as a normal upright bitmap. */
  private fun read(from: Canvas): Bitmap {
    val pixels = ByteBuffer.allocateDirect(from.width * from.height * 4).order(ByteOrder.nativeOrder())
    GLES20.glReadPixels(0, 0, from.width, from.height, GLES20.GL_RGBA, GLES20.GL_UNSIGNED_BYTE, pixels)
    val upsideDown = Bitmap.createBitmap(from.width, from.height, Bitmap.Config.ARGB_8888).apply { copyPixelsFromBuffer(pixels) }
    return Bitmap.createBitmap(upsideDown, 0, 0, from.width, from.height, Matrix().apply { postScale(1f, -1f) }, false).also { upsideDown.recycle() }
  }

  // ---------------------------------------------------------------- faces

  private var faces: List<Array<PointF>>? = null // in finished-picture pixels, y going up as OpenGL counts
  private var faceSeen = 0L
  private var faceAsked = 0L
  private var finding = false

  /** About 12 times a second a small copy goes to the face finder. The answer moves the warps a moment later. */
  private fun lookForFace(from: Input) {
    val now = SystemClock.uptimeMillis()
    if (finding || now - faceAsked < 80) return
    faceAsked = now
    val scale = 480f / size.height
    val w = (size.width * scale).toInt()
    val h = 480
    val target = small ?: canvas(w, h).also { small = it }
    into(target)
    drawCamera(from, Draw(w, h, plain = true)) // unchanged, or the finder would chase its own warps
    val picture = read(target)
    finding = true
    FaceShape.detectAsync(picture) { found ->
      picture.recycle()
      run {
        finding = false
        val seen = SystemClock.uptimeMillis()
        if (found != null) {
          found.forEach { face -> face.forEach { it.set(it.x / scale, (h - it.y) / scale) } }
          faces = FaceShape.follow(faces, found)
          faceSeen = seen
        } else if (seen - faceSeen > 500) faces = null
      }
    }
  }

  // ---------------------------------------------------------------- turning pictures

  /** The file lies on its side and carries a note how to turn it, as phones do. `held` is how the phone was held. */
  private fun fileTurn(held: Int, unmirror: Boolean): FloatArray {
    // u = y, v = 1 - x
    val m = floatArrayOf(0f, -1f, 0f, 0f, 1f, 0f, 0f, 0f, 0f, 0f, 1f, 0f, 0f, 1f, 0f, 1f)
    if (!unmirror) return m
    // Swap left and right as the viewer sees them, which is up and down of the screen when the phone lies on its side.
    val row = if (held % 180 == 0) 0 else 1
    for (col in 0..3) m[col * 4 + row] = -m[col * 4 + row]
    m[12 + row] += 1f
    return m
  }

  /** Keeps only the middle part that the file's shape has. */
  private fun cut(m: FloatArray): FloatArray {
    for (col in 0..3) {
      m[col * 4] *= cutX
      m[col * 4 + 1] *= cutY
    }
    m[12] += (1 - cutX) / 2
    m[13] += (1 - cutY) / 2
    return m
  }

  /** Fills the screen and cuts off what does not fit. */
  private fun fill(to: Output): FloatArray {
    val have = size.width.toFloat() / size.height
    val want = to.width.toFloat() / to.height
    val x = minOf(1f, want / have)
    val y = minOf(1f, have / want)
    return floatArrayOf(x, 0f, 0f, 0f, 0f, y, 0f, 0f, 0f, 0f, 1f, 0f, (1 - x) / 2, (1 - y) / 2, 0f, 1f)
  }

  // ---------------------------------------------------------------- OpenGL

  private fun ready() {
    if (display != EGL14.EGL_NO_DISPLAY) return
    val d = EGL14.eglGetDisplay(EGL14.EGL_DEFAULT_DISPLAY)
    val version = IntArray(2)
    check(EGL14.eglInitialize(d, version, 0, version, 1)) { "No EGL" }
    val found = arrayOfNulls<EGLConfig>(1)
    val count = IntArray(1)
    EGL14.eglChooseConfig(
      d,
      intArrayOf(
        EGL14.EGL_RED_SIZE, 8, EGL14.EGL_GREEN_SIZE, 8, EGL14.EGL_BLUE_SIZE, 8, EGL14.EGL_ALPHA_SIZE, 8,
        EGL14.EGL_RENDERABLE_TYPE, EGL14.EGL_OPENGL_ES2_BIT,
        EGL14.EGL_SURFACE_TYPE, EGL14.EGL_WINDOW_BIT or EGL14.EGL_PBUFFER_BIT,
        EGLExt.EGL_RECORDABLE_ANDROID, 1, EGL14.EGL_NONE,
      ),
      0, found, 0, 1, count, 0,
    )
    check(count[0] > 0) { "No recordable EGL config" }
    config = found[0]
    context = EGL14.eglCreateContext(d, config, EGL14.EGL_NO_CONTEXT, intArrayOf(EGL14.EGL_CONTEXT_CLIENT_VERSION, 3, EGL14.EGL_NONE), 0)
    check(context != EGL14.EGL_NO_CONTEXT) { "No OpenGL ES 3" }
    idle = EGL14.eglCreatePbufferSurface(d, config, intArrayOf(EGL14.EGL_WIDTH, 1, EGL14.EGL_HEIGHT, 1, EGL14.EGL_NONE), 0)
    display = d
    idleNow()
    cameraStep = Program(CAMERA)
    smoothStep = Program(SMOOTH)
    copyStep = Program(COPY)
    maskStep = Program(MASK)
    discStep = Program(DISC)
    toolStep = Program(TOOLS)
    calmStep = Program(CALM)
  }

  /** The context needs some surface to be current, also when there is no screen or file to draw on. */
  private fun idleNow() {
    check(EGL14.eglMakeCurrent(display, idle, idle, context)) { "OpenGL is gone (${EGL14.eglGetError()})" }
  }

  private fun window(surface: Any): EGLSurface {
    val made = EGL14.eglCreateWindowSurface(display, config, surface, intArrayOf(EGL14.EGL_NONE), 0)
    check(made != null && made != EGL14.EGL_NO_SURFACE) { "No drawing surface (${EGL14.eglGetError()})" }
    return made
  }

  private fun dropScreen() {
    val old = screen ?: return
    screen = null
    idleNow()
    EGL14.eglDestroySurface(display, old.surface)
  }

  private fun dropCanvases() {
    if (display == EGL14.EGL_NO_DISPLAY) return
    idleNow()
    for (c in listOfNotNull(seen, tiny, first, second, small, still, stillSmall, stillSoft, asked, seenIn, fine, low, far, farRough, otherPicture, clean, cleanBefore, glowIn, glow)) {
      GLES20.glDeleteFramebuffers(1, intArrayOf(c.frame), 0)
      GLES20.glDeleteTextures(1, intArrayOf(c.texture), 0)
    }
    seen = null
    glowIn = null
    glow = null
    glowReady = false
    clean = null
    cleanBefore = null
    cleanOf = null
    tiny = null
    first = null
    otherPicture = null
    second = null
    small = null
    still = null
    stillSmall = null
    stillSoft = null
    asked = null
    seenIn = null
    fine = null
    low = null
    far = null
    farRough = null
    mask = null
    person = 0f
    heldSince = 0L
    fadeSince = 0L
    faces = null
    makeupOf = null
  }

  /** `fine` keeps four times as many steps between dark and bright, for pictures that are mixed again and again. */
  private fun canvas(width: Int, height: Int, fine: Boolean = false): Canvas {
    val ids = IntArray(2)
    GLES20.glGenTextures(1, ids, 0)
    GLES20.glGenFramebuffers(1, ids, 1)
    GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, ids[0])
    if (fine) GLES20.glTexImage2D(GLES20.GL_TEXTURE_2D, 0, GLES30.GL_RGB10_A2, width, height, 0, GLES20.GL_RGBA, GLES30.GL_UNSIGNED_INT_2_10_10_10_REV, null)
    else GLES20.glTexImage2D(GLES20.GL_TEXTURE_2D, 0, GLES20.GL_RGBA, width, height, 0, GLES20.GL_RGBA, GLES20.GL_UNSIGNED_BYTE, null)
    smoothEdges(GLES20.GL_TEXTURE_2D)
    GLES20.glBindFramebuffer(GLES20.GL_FRAMEBUFFER, ids[1])
    GLES20.glFramebufferTexture2D(GLES20.GL_FRAMEBUFFER, GLES20.GL_COLOR_ATTACHMENT0, GLES20.GL_TEXTURE_2D, ids[0], 0)
    check(GLES20.glCheckFramebufferStatus(GLES20.GL_FRAMEBUFFER) == GLES20.GL_FRAMEBUFFER_COMPLETE) { "No room for a ${width}x$height picture" }
    return Canvas(ids[0], ids[1], width, height)
  }

  private fun into(target: Canvas) {
    GLES20.glBindFramebuffer(GLES20.GL_FRAMEBUFFER, target.frame)
    GLES20.glViewport(0, 0, target.width, target.height)
  }

  private fun smoothEdges(kind: Int) {
    GLES20.glTexParameteri(kind, GLES20.GL_TEXTURE_MIN_FILTER, GLES20.GL_LINEAR)
    GLES20.glTexParameteri(kind, GLES20.GL_TEXTURE_MAG_FILTER, GLES20.GL_LINEAR)
    GLES20.glTexParameteri(kind, GLES20.GL_TEXTURE_WRAP_S, GLES20.GL_CLAMP_TO_EDGE)
    GLES20.glTexParameteri(kind, GLES20.GL_TEXTURE_WRAP_T, GLES20.GL_CLAMP_TO_EDGE)
  }

  /** A shader pair that draws one full picture. */
  private class Program(fragment: String) {
    private val id = GLES20.glCreateProgram()
    private val places = HashMap<String, Int>()
    private val corner: Int
    private val quad = ByteBuffer.allocateDirect(32).order(ByteOrder.nativeOrder()).asFloatBuffer()
      .apply { put(floatArrayOf(-1f, -1f, 1f, -1f, -1f, 1f, 1f, 1f)).position(0) }

    init {
      GLES20.glAttachShader(id, compile(GLES20.GL_VERTEX_SHADER, VERTEX))
      GLES20.glAttachShader(id, compile(GLES20.GL_FRAGMENT_SHADER, fragment))
      GLES20.glLinkProgram(id)
      val ok = IntArray(1)
      GLES20.glGetProgramiv(id, GLES20.GL_LINK_STATUS, ok, 0)
      check(ok[0] != 0) { "Shader link failed: ${GLES20.glGetProgramInfoLog(id)}" }
      corner = GLES20.glGetAttribLocation(id, "aCorner")
    }

    operator fun get(name: String) = places.getOrPut(name) { GLES20.glGetUniformLocation(id, name) }

    fun use() = GLES20.glUseProgram(id)

    fun texture(kind: Int, texture: Int) {
      GLES20.glActiveTexture(GLES20.GL_TEXTURE0)
      GLES20.glBindTexture(kind, texture)
      GLES20.glUniform1i(this["uPicture"], 0)
    }

    fun extra(name: String, place: Int, texture: Int) {
      GLES20.glActiveTexture(GLES20.GL_TEXTURE0 + place)
      GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, texture)
      GLES20.glUniform1i(this[name], place)
      GLES20.glActiveTexture(GLES20.GL_TEXTURE0)
    }

    fun draw() {
      GLES20.glEnableVertexAttribArray(corner)
      GLES20.glVertexAttribPointer(corner, 2, GLES20.GL_FLOAT, false, 0, quad)
      GLES20.glDrawArrays(GLES20.GL_TRIANGLE_STRIP, 0, 4)
    }

    private fun compile(type: Int, source: String): Int {
      val shader = GLES20.glCreateShader(type)
      GLES20.glShaderSource(shader, source)
      GLES20.glCompileShader(shader)
      val ok = IntArray(1)
      GLES20.glGetShaderiv(shader, GLES20.GL_COMPILE_STATUS, ok, 0)
      check(ok[0] != 0) { "Shader failed: ${GLES20.glGetShaderInfoLog(shader)}" }
      return shader
    }
  }

  // Last in the class, so every field above is ready before a stream uses this engine.
  init {
    latest = this
    StreamOut.attach(this) // a stream that is on goes on with the new camera screen
  }

  companion object {
    /** The engine of the camera screen now open, for the live stream. */
    @Volatile var latest: VideoEngine? = null
      private set
    private const val TAG = "VideoEngine"

    /** Stabilization needs a gyroscope. */
    fun canSteady(context: Context) = context.getSystemService(SensorManager::class.java)?.getDefaultSensor(Sensor.TYPE_GYROSCOPE) != null
    val SAME = FloatArray(16) { if (it % 5 == 0) 1f else 0f }
    private val STAYS = FloatArray(9) { if (it % 4 == 0) 1f else 0f }
    /** Below this ISO the grain cannot be seen, and from MUCH_GRAIN on it is removed as strongly as possible. */
    private const val LEAST_GRAIN = 400
    private const val MUCH_GRAIN = 2000
    val PLAIN = FloatArray(20) { if (it % 6 == 0) 1f else 0f }

    const val HIST_W = 64
    const val HIST_H = 36

    /**
     * Zebra: moving stripes where the picture is almost white (luma over 95%), so lost detail shows. Peaking: the
     * peak colour where luma changes sharply, which is where the picture is in focus.
     */
    const val TOOLS = """#version 300 es
      precision highp float;
      uniform sampler2D uPicture;
      uniform int uZebra;
      uniform int uPeak;
      uniform vec3 uPeakColor;
      uniform vec2 uTexel;
      uniform float uTime;
      in vec2 vAt;
      out vec4 result;
      float luma(vec2 at) { return dot(texture(uPicture, at).rgb, vec3(0.2126, 0.7152, 0.0722)); }
      void main() {
        result = vec4(0.0);
        if (uPeak == 1) {
          // Grain fights peaking in low light. Each tap sits on the corner of four pixels, so linear filtering
          // averages them for free, and the taps are two pixels apart: same nine reads, but grain is smoothed out.
          vec2 c = vAt + 0.5 * uTexel;
          vec2 d = 2.0 * uTexel;
          float tl = luma(c + vec2(-d.x, d.y)), t = luma(c + vec2(0.0, d.y)), tr = luma(c + d);
          float l = luma(c - vec2(d.x, 0.0)), m = luma(c), r = luma(c + vec2(d.x, 0.0));
          float bl = luma(c - d), b = luma(c - vec2(0.0, d.y)), br = luma(c + vec2(d.x, -d.y));
          float gx = (tr + 2.0 * r + br) - (tl + 2.0 * l + bl);
          float gy = (tl + 2.0 * t + tr) - (bl + 2.0 * b + br);
          // Dark areas are mostly noise, so they need a stronger edge before they light up.
          float dark = 1.0 - smoothstep(0.08, 0.35, (tl + t + tr + l + m + r + bl + b + br) / 9.0);
          float lo = 0.35 + 0.3 * dark;
          float edge = smoothstep(lo, lo + 0.25, length(vec2(gx, gy)));
          if (edge > 0.0) result = vec4(uPeakColor, edge);
        }
        if (uZebra == 1 && luma(vAt) > 0.95) {
          float stripe = step(0.5, fract((gl_FragCoord.x + gl_FragCoord.y) * 0.08 - uTime * 1.5));
          result = mix(result, vec4(vec3(stripe), 0.85), 0.85);
        }
      }
    """

    /** How long the held picture takes to fade into the new camera, in nanoseconds. */
    const val FADE = 260_000_000L
    /** Logs how long each picture takes. */
    const val TIMING = false

    const val VERTEX = """#version 300 es
      in vec2 aCorner;
      out vec2 vAt;
      void main() {
        gl_Position = vec4(aCorner, 0.0, 1.0);
        vAt = aCorner * 0.5 + 0.5;
      }
    """

    /**
     * Stabilization: from a place in the finished picture to the one in the camera picture. The middle correction
     * tells which sensor line that is, and then that line's own correction is used.
     */
    const val STEADY = """
      uniform int uSteady;
      uniform mat3 uFixes[8];
      vec2 steady(vec2 at) {
        if (uSteady == 0) return at;
        vec3 p = vec3(at, 1.0);
        vec3 q = 0.5 * (uFixes[3] + uFixes[4]) * p;
        float line = clamp((uTurn * vec4(q.xy / q.z, 0.0, 1.0)).y, 0.0, 1.0) * 7.0;
        int i = int(min(line, 6.0));
        q = (uFixes[i] + (uFixes[i + 1] - uFixes[i]) * (line - float(i))) * p;
        return q.xy / q.z;
      }
    """

    /**
     * Draws the finished picture in one go. In order: where this point is in the camera picture (box, face warps), the
     * camera or the held picture there, the blurred background, imported colours, the colour matrix, skin smoothing,
     * the picture behind the box, and last the effect (see Fx) over everything.
     */
    const val CAMERA = """#version 300 es
      #extension GL_OES_EGL_image_external_essl3 : require
      precision highp float;
      precision highp sampler3D;
      uniform samplerExternalOES uPicture;
      uniform sampler2D uBefore;
      uniform sampler2D uSoft;
      uniform sampler2D uStill;
      uniform sampler2D uStillSoft;
      uniform sampler2D uBack;
      uniform sampler2D uMask;
      uniform sampler2D uFar;
      uniform sampler3D uLut;
      uniform sampler2D uClean;
      uniform int uCalmed;
      uniform int uSmooths;
      uniform mat4 uTurn;
      uniform mat4 uPlace;
      uniform vec2 uFlip;
      uniform vec2 uSpread;
      uniform vec2 uPart;
      uniform float uStay;
      uniform float uStayBlur;
      uniform int uBoxed;
      uniform vec4 uBox;
      uniform vec2 uBoxPart;
      uniform float uRound;
      uniform float uEdge;
      uniform vec2 uBackPart;
      uniform vec4 uBackArea;
      uniform float uBackRound;
      uniform int uBackUp;
      uniform float uPerson;
      uniform float uLutAmount;
      uniform float uLutSize;
      uniform vec3 uLutFrom;
      uniform vec3 uLutScale;
      uniform mat3 uColour;
      uniform vec3 uAdd;
      uniform int uWarps;
      uniform vec2 uSize;
      uniform vec4 uCircles[30];
      uniform vec4 uMoves[30];
      uniform float uCompare;
      uniform sampler2D uMakeup;
      uniform int uMakeupOn;
      uniform vec3 uLip;
      uniform vec3 uLipSet;
      uniform vec3 uBlush;
      uniform float uBlushAmount;
      uniform int uFxOn;
      uniform int uFxSide;
      uniform vec2 uFxPart;
      uniform sampler2D uGlow;
      in vec2 vAt;
      out vec4 result;

      $STEADY
      ${Fx.CORE}
      ${Makeup.PAINT}

      // From a place in the whole upright picture to one in the part the effect fills, seen as the phone is held.
      vec2 fxTo(vec2 place) {
        vec2 q = (place - 0.5) / uFxPart + 0.5;
        q.y = 1.0 - q.y;
        return uFxSide == 1 ? q.yx : q;
      }
      vec2 fxFrom(vec2 q) {
        if (uFxSide == 1) q = q.yx;
        q.y = 1.0 - q.y;
        return (q - 0.5) * uFxPart + 0.5;
      }
      // Before and after: true on the side of the screen that shows the camera with no look.
      bool bare = false;
      vec4 finish(vec3 rgb, vec2 q) { return vec4(uFxOn == 1 && !bare ? fxPaint(rgb, q) : rgb, 1.0); }

      vec3 camera(vec2 at) {
        if (uCalmed == 1) return texture(uClean, at).rgb;
        return texture(uPicture, (uTurn * vec4(at, 0.0, 1.0)).xy).rgb;
      }
      // The camera at a place of its upright picture, with the shaking taken out.
      vec3 take(vec2 at) {
        vec2 from = uCalmed == 1 ? at : steady((at - 0.5) * uPart + 0.5);
        if (uSpread.x == 0.0) return camera(from);
        vec2 other = vec2(uSpread.x, -uSpread.y);
        return 0.25 * (camera(from + uSpread) + camera(from - uSpread) + camera(from + other) + camera(from - other));
      }

      void main() {
        vec2 place = (uPlace * vec4(vAt, 0.0, 1.0)).xy;
        vec2 q = vec2(0.0);
        vec2 split = vec2(0.0);
        bare = vAt.x < uCompare;
        if (uFxOn == 1 && !bare) {
          q = fxTo(place);
          vec2 m = fxMove(q);
          place = fxFrom(m);
          split = fxFrom(m + vec2(fxSplit(), 0.0)) - place;
        }
        vec2 whole = place; // in the camera picture, before the face warps
        float inside = 1.0;
        vec3 behind = vec3(0.0);
        if (uBoxed == 1) {
          vec2 p = (place - uBox.xy) * uSize;
          vec2 e = abs(p) - uBox.zw + uRound;
          float d = length(max(e, 0.0)) + min(max(e.x, e.y), 0.0) - uRound;
          inside = clamp(0.5 - d / uEdge, 0.0, 1.0);
          // The picture behind fills its area, cut to fit like the box.
          vec2 rel = (place - uBackArea.xy) / uBackArea.zw;
          vec2 b = rel * (uBackArea.zw / max(uBackArea.z, uBackArea.w)) * uBackPart + 0.5;
          behind = texture(uBack, vec2(b.x, uBackUp == 1 ? b.y : 1.0 - b.y)).rgb;
          if (uBackRound >= 0.0) {
            vec2 pb = (place - uBackArea.xy) * uSize;
            vec2 qb = abs(pb) - uBackArea.zw * uSize * 0.5 + uBackRound;
            float db = length(max(qb, 0.0)) + min(max(qb.x, qb.y), 0.0) - uBackRound;
            behind *= clamp(0.5 - db / uEdge, 0.0, 1.0);
          }
          if (inside <= 0.0) { result = finish(behind, q); return; }
          whole = p / (2.0 * uBox.zw) * uBoxPart + 0.5;
        }
        whole = (whole - 0.5) * uFlip + 0.5;
        vec2 at = whole;
        if (uWarps == 1 && !bare) {
          vec2 p = at * uSize;
          vec2 off = vec2(0.0);
          for (int i = 0; i < 30; i++) {
            vec4 c = uCircles[i];
            if (c.z <= 0.0) break;
            vec2 d = p - c.xy;
            float w = max(0.0, 1.0 - dot(d, d) / (c.z * c.z));
            w *= w;
            off += uMoves[i].xy * w + d * uMoves[i].z * w;
          }
          at = (p - off) / uSize;
        }
        vec3 rgb = vec3(0.0);
        if (uStay < 1.0) {
          rgb = take(at);
          if (split != vec2(0.0)) {
            rgb.r = take(at + split).r;
            rgb.b = take(at - split).b;
          }
        }
        float near = 1.0;
        if (uPerson > 0.0) {
          near = mix(1.0, texture(uMask, at).r, uPerson);
          rgb = mix(texture(uFar, at).rgb, rgb, near);
        }
        if (uStay > 0.0) rgb = mix(rgb, mix(texture(uStill, at).rgb, texture(uStillSoft, at).rgb, uStayBlur), uStay);
        if (bare) { result = vec4(mix(behind, rgb, inside), 1.0); return; }
        if (uMakeupOn == 1) rgb = makeupPaint(rgb, texture(uMakeup, at).xy, uLip, uLipSet, uBlush, uBlushAmount);
        if (uLutAmount > 0.0) {
          vec3 c = clamp((rgb - uLutFrom) * uLutScale, 0.0, 1.0);
          rgb = mix(rgb, texture(uLut, (c * (uLutSize - 1.0) + 0.5) / uLutSize).rgb, uLutAmount);
        }
        rgb = clamp(uColour * rgb + uAdd, 0.0, 1.0);
        if (uSmooths == 1) rgb = clamp(rgb + (texture(uSoft, whole).rgb - texture(uBefore, whole).rgb) * near, 0.0, 1.0);
        if (uFxOn == 1 && uFxC.z > 0.0) rgb = fxGlow(rgb, clamp(uColour * texture(uGlow, whole).rgb + uAdd, 0.0, 1.0));
        result = finish(mix(behind, rgb, inside), q);
      }
    """

    /**
     * Mixes the new picture with the cleaned one before it. Whether something moved is judged by the average of nine
     * points around, because single points differ by their grain alone. What is taken from before may not leave the
     * range of colours the new picture has here, so fine patterns that move leave no trail.
     */
    const val CALM = """#version 300 es
      #extension GL_OES_EGL_image_external_essl3 : require
      precision highp float;
      uniform samplerExternalOES uPicture;
      uniform sampler2D uBefore;
      uniform mat4 uTurn;
      uniform vec2 uPart;
      uniform mat3 uMoved;
      uniform vec2 uTexel;
      uniform float uKeep;
      uniform float uGrain;
      in vec2 vAt;
      out vec4 result;
      $STEADY
      vec3 camera(vec2 at) {
        return texture(uPicture, (uTurn * vec4(steady((at - 0.5) * uPart + 0.5), 0.0, 1.0)).xy).rgb;
      }
      void main() {
        vec3 now = camera(vAt);
        result = vec4(now, 1.0);
        if (uKeep <= 0.0) return;
        vec3 q = uMoved * vec3(vAt, 1.0);
        vec2 old = q.xy / q.z;
        if (old != clamp(old, 0.0, 1.0)) return;
        vec3 before = texture(uBefore, old).rgb;
        vec3 low = now;
        vec3 high = now;
        vec3 change = now - before;
        for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
          if (x == 0 && y == 0) continue;
          vec2 off = vec2(x, y) * 2.5 * uTexel;
          vec3 c = camera(vAt + off);
          low = min(low, c);
          high = max(high, c);
          change += c - texture(uBefore, old + off).rgb;
        }
        change /= 9.0;
        float much = max(abs(dot(change, vec3(0.2126, 0.7152, 0.0722))), 0.5 * max(abs(change.r), max(abs(change.g), abs(change.b))));
        float still = 1.0 - smoothstep(uGrain, 2.5 * uGrain, much);
        before = clamp(before, low - 0.5 * uGrain, high + 0.5 * uGrain);
        result = vec4(mix(now, before, uKeep * still), 1.0);
      }
    """

    /** Pulls the small person mask onto the edges of the newest picture. */
    const val MASK = """#version 300 es
      #extension GL_OES_EGL_image_external_essl3 : require
      precision highp float;
      uniform samplerExternalOES uPicture;
      uniform sampler2D uMask;
      uniform sampler2D uGuide;
      uniform mat4 uTurn;
      uniform vec2 uPart;
      uniform vec2 uTexel;
      in vec2 vAt;
      out vec4 result;
      $STEADY
      void main() {
        vec2 at = steady((vAt - 0.5) * uPart + 0.5);
        vec3 here = texture(uPicture, (uTurn * vec4(at, 0.0, 1.0)).xy).rgb;
        float sum = 0.0;
        float total = 0.0;
        for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) {
          vec2 q = vAt + vec2(x, y) * uTexel * 1.6;
          vec3 d = texture(uGuide, q).rgb - here;
          float w = exp(-dot(d, d) * 40.0 - float(x * x + y * y) * 0.18) + 1e-5;
          sum += w * texture(uMask, vec2(q.x, 1.0 - q.y)).r;
          total += w;
        }
        result = vec4(vec3(smoothstep(0.25, 0.75, sum / total)), 1.0);
      }
    """

    /** 40 points spread evenly over a disc. Bright ones count more, as they do through a real lens. */
    const val DISC = """#version 300 es
      precision highp float;
      uniform sampler2D uPicture;
      uniform sampler2D uMask;
      uniform int uMasked;
      uniform vec2 uRadius;
      in vec2 vAt;
      out vec4 result;
      void main() {
        vec3 sum = vec3(0.0);
        float total = 0.0;
        for (int i = 0; i < 40; i++) {
          float a = float(i) * 2.39996;
          vec2 q = vAt + vec2(cos(a), sin(a)) * sqrt((float(i) + 0.5) / 40.0) * uRadius;
          float w = 1.0;
          if (uMasked == 1) { w = 1.0 - texture(uMask, q).r; w = w * w + 0.002; }
          vec3 c = texture(uPicture, q).rgb;
          sum += c * c * c * w;
          total += w;
        }
        result = vec4(pow(sum / total, vec3(1.0 / 3.0)), 1.0);
      }
    """

    const val COPY = """#version 300 es
      precision highp float;
      uniform sampler2D uPicture;
      uniform mat4 uTurn;
      uniform vec2 uSpread;
      in vec2 vAt;
      out vec4 result;
      void main() {
        vec2 at = (uTurn * vec4(vAt, 0.0, 1.0)).xy;
        if (uSpread.x == 0.0) { result = texture(uPicture, at); return; }
        vec2 other = vec2(uSpread.x, -uSpread.y);
        result = 0.25 * (texture(uPicture, at + uSpread) + texture(uPicture, at - uSpread)
                       + texture(uPicture, at + other) + texture(uPicture, at - other));
      }
    """

    /** The same skin-only blur as Beauty and SmoothVideo. */
    const val SMOOTH = """#version 300 es
      precision highp float;
      uniform sampler2D uPicture;
      uniform mat4 uTurn;
      uniform vec2 uTexel;
      uniform float uStrength;
      uniform float uRadius;
      in vec2 vAt;
      out vec4 result;

      void main() {
        vec2 at = (uTurn * vec4(vAt, 0.0, 1.0)).xy;
        vec3 rgb = texture(uPicture, at).rgb;
        float cb = 0.5 - 0.168736 * rgb.r - 0.331264 * rgb.g + 0.5 * rgb.b;
        float cr = 0.5 + 0.5 * rgb.r - 0.418688 * rgb.g - 0.081312 * rgb.b;
        float skin = (1.0 - smoothstep(0.0, 0.05, abs(cr - 0.60) - 0.08))
                   * (1.0 - smoothstep(0.0, 0.05, abs(cb - 0.40) - 0.10));
        if (skin < 0.01) { result = vec4(rgb, 1.0); return; }
        vec3 sum = rgb;
        float total = 1.0;
        for (int i = 0; i < 12; i++) {
          float a = float(i) * 0.5236;
          vec2 dir = vec2(cos(a), sin(a)) * uRadius * uTexel;
          for (int j = 1; j <= 2; j++) {
            vec3 s = texture(uPicture, at + dir * (float(j) * 0.5)).rgb;
            vec3 d = s - rgb;
            float w = exp(-dot(d, d) * 60.0);
            sum += s * w;
            total += w;
          }
        }
        result = vec4(mix(rgb, sum / total, uStrength * skin), 1.0);
      }
    """
  }
}
