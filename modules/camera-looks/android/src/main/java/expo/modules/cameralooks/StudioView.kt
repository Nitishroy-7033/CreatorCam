package expo.modules.cameralooks

import android.annotation.SuppressLint
import android.app.KeyguardManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.PointF
import android.graphics.SurfaceTexture
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.hardware.camera2.CameraCaptureSession
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CameraDevice
import android.hardware.camera2.CameraMetadata
import android.hardware.camera2.CaptureRequest
import android.hardware.camera2.CaptureResult
import android.hardware.camera2.TotalCaptureResult
import android.media.MediaActionSound
import android.net.Uri
import android.os.PowerManager
import android.util.Range
import android.util.Size
import android.view.OrientationEventListener
import android.view.TextureView
import androidx.camera.camera2.interop.Camera2CameraControl
import androidx.camera.camera2.interop.Camera2CameraInfo
import androidx.camera.camera2.interop.Camera2Interop
import androidx.camera.camera2.interop.CaptureRequestOptions
import androidx.camera.camera2.interop.ExperimentalCamera2Interop
import androidx.camera.core.AspectRatio
import androidx.camera.core.Camera
import androidx.camera.core.CameraSelector
import androidx.camera.core.CompositionSettings
import androidx.camera.core.DisplayOrientedMeteringPointFactory
import androidx.camera.core.ConcurrentCamera.SingleCameraConfig
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.ImageCapture
import androidx.camera.core.ImageCaptureException
import androidx.camera.core.ImageProxy
import androidx.camera.core.MeteringPoint
import androidx.camera.core.MirrorMode
import androidx.camera.core.Preview
import androidx.camera.core.UseCase
import androidx.camera.core.UseCaseGroup
import androidx.camera.core.resolutionselector.AspectRatioStrategy
import androidx.camera.core.resolutionselector.ResolutionSelector
import androidx.camera.core.resolutionselector.ResolutionStrategy
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.video.FallbackStrategy
import androidx.camera.video.FileOutputOptions
import androidx.camera.video.Quality
import androidx.camera.video.QualitySelector
import androidx.camera.video.Recorder
import androidx.camera.video.Recording
import androidx.camera.video.VideoCapture
import androidx.camera.video.VideoRecordEvent
import androidx.camera.view.PreviewView
import androidx.camera.extensions.ExtensionMode
import androidx.camera.extensions.ExtensionsManager
import androidx.core.content.ContextCompat
import androidx.lifecycle.LifecycleOwner
import com.google.mlkit.vision.barcode.BarcodeScanning
import com.google.mlkit.vision.common.InputImage
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.Promise
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import java.io.File
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.math.abs
import kotlin.math.hypot
import kotlin.math.roundToInt
import kotlin.math.sqrt
import org.opencv.android.Utils
import org.opencv.core.Core
import org.opencv.core.CvType
import org.opencv.core.Mat
import org.opencv.imgproc.Imgproc

/**
 * The live camera for the modes the normal camera view cannot do: hand controls, stacked photos, sweeps, scans and
 * two cameras at once. One view shows one mode; React makes a new one when the mode changes.
 */
@androidx.annotation.OptIn(ExperimentalCamera2Interop::class)
@SuppressLint("ViewConstructor", "MissingPermission")
class StudioView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  /** `kind` says what happened; the other values depend on it. See StudioEvent in index.ts. */
  private val onStudio by EventDispatcher<Map<String, Any?>>()

  private val preview = PreviewView(context).apply {
    implementationMode = PreviewView.ImplementationMode.COMPATIBLE // drawn as a normal view, so filters reach it
    scaleType = PreviewView.ScaleType.FILL_CENTER
  }
  private val guide = GuideView(context)
  /** Only Video: every frame goes through the engine, which draws it on `glass` and into the file. */
  private var engine: VideoEngine? = null
  private var glass: TextureView? = null
  val usesEngine get() = engine != null
  private val main = ContextCompat.getMainExecutor(context)
  private val work = Executors.newSingleThreadExecutor()
  private val sound by lazy { MediaActionSound() }

  // Set by React before the camera starts; a change restarts it.
  var mode = "Pro"
  /** Portrait background blur, 0 to 1. */
  @Volatile var blur = 0.5f
    set(value) {
      field = value
      if (mode == "Video Portrait") engine?.blur = value
      setStockStrength()
    }
  /** The phone's own portrait (bokeh) pipeline, when the maker offers it to apps. Null until loaded. */
  private var extensions: ExtensionsManager? = null
  /** True while Portrait runs on the phone's own bokeh: our own blur then stays off. */
  private var stockBokeh = false
  var front = false
  var photoSize: String? = null
  var raw = false
  // These can change while the camera runs.
  var shape = 0f
  var quality = 95
  var recordSound = true
  var speed = 30
  var clickSound = true
  /** Photo mode: mix three photos of different brightness into one. */
  var hdr = false

  private var provider: ProcessCameraProvider? = null
  private var uses: List<UseCase> = emptyList()
  var camera: Camera? = null
    private set
  private var photo: ImageCapture? = null
  private var frames: ImageAnalysis? = null
  private var video: VideoCapture<Recorder>? = null
  private var recording: Recording? = null
  private var alive = false
  private var started = ""
  private var paired = false
  private var values = VideoValues()
  private var clip: ClipWriter? = null
  private var held = 0 // how far the phone is turned clockwise: 0, 90, 180 or 270
  private var torch = false
  private var flash = ImageCapture.FLASH_MODE_OFF

  /** What the camera really used for the newest frame. */
  @Volatile private var exposure = 0L
  @Volatile private var iso = 0
  @Volatile private var frameTime = 0L
  @Volatile private var lastFrame: TotalCaptureResult? = null

  init {
    setBackgroundColor(Color.BLACK)
    addView(preview)
    addView(guide)
  }

  // The camera adds its picture later, and only then asks for a layout, which React Native would ignore.
  override val shouldUseAndroidLayout = true

  // ExpoView is a LinearLayout; both children fill it.
  override fun onMeasure(w: Int, h: Int) {
    setMeasuredDimension(MeasureSpec.getSize(w), MeasureSpec.getSize(h))
    for (i in 0 until childCount) getChildAt(i).measure(exactly(measuredWidth), exactly(measuredHeight))
  }

  override fun onLayout(changed: Boolean, l: Int, t: Int, r: Int, b: Int) {
    for (i in 0 until childCount) getChildAt(i).layout(0, 0, r - l, b - t)
  }

  private fun exactly(size: Int) = MeasureSpec.makeMeasureSpec(size, MeasureSpec.EXACTLY)

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    alive = true
    if (provider != null) restart()
  }

  override fun onDetachedFromWindow() {
    alive = false
    stopEverything()
    super.onDetachedFromWindow()
  }

  /** Called after React has set all values. */
  fun update() {
    val wanted = if (mode in ENGINE_MODES) "$mode/$front/${values.size}/${values.fps}/${values.stabilize == "Off"}" else "$mode/$front/$photoSize/$raw"
    if (wanted == started) return
    if (engine != null && camera != null) {
      // Fast taps: the camera that is starting comes first. Only then the last wish counts.
      if (swapping) {
        swapAgain = true
        return
      }
      if (front != boundFront) engine?.hold()
    }
    started = wanted
    if (provider != null) return restart()
    val future = ProcessCameraProvider.getInstance(context)
    future.addListener({
      val loaded = future.get()
      // The phone's own camera modes (bokeh) load once; without them Portrait uses our own blur.
      val ext = ExtensionsManager.getInstanceAsync(context, loaded)
      ext.addListener({
        extensions = runCatching { ext.get() }.getOrNull()
        provider = loaded
        restart()
      }, main)
    }, main)
  }

  private fun restart() {
    // Later, so a camera view that is going away in the same update has let go of the camera first.
    post {
      if (!alive) return@post
      try {
        bind()
      } catch (e: Exception) {
        onStudio(mapOf("kind" to "error", "message" to "The camera could not start: ${e.message}"))
      }
    }
  }

  // ---------------------------------------------------------------- camera

  private fun sizes(
    ratio: AspectRatioStrategy,
    size: Size?,
    rule: Int = ResolutionStrategy.FALLBACK_RULE_CLOSEST_HIGHER_THEN_LOWER,
    highRes: Boolean = false,
  ) =
    ResolutionSelector.Builder()
      .setAspectRatioStrategy(ratio)
      .setResolutionStrategy(if (size == null) ResolutionStrategy.HIGHEST_AVAILABLE_STRATEGY else ResolutionStrategy(size, rule))
      // Big sensors (50MP and up) list their full size only as a "high resolution" size, which is slower to take.
      // Photos want it anyway; without this the camera stops at about 12MP.
      .also { if (highRes) it.setAllowedResolutionMode(ResolutionSelector.PREFER_HIGHER_RESOLUTION_OVER_CAPTURE_RATE) }
      .build()

  private fun bind() {
    val provider = provider ?: return
    val owner = appContext.currentActivity as? LifecycleOwner ?: return
    release()
    guide.mirrored = front
    if (mode == "Dual Video") return bindTwo(provider, ownerFor(owner))
    if (mode in ENGINE_MODES) return bindVideo(provider, ownerFor(owner))

    val wide = AspectRatioStrategy.RATIO_16_9_FALLBACK_AUTO_STRATEGY
    val normal = AspectRatioStrategy.RATIO_4_3_FALLBACK_AUTO_STRATEGY
    val screen = if (mode == "Time Lapse") sizes(wide, Size(1920, 1080)) else sizes(normal, Size(1440, 1080))
    val live = Preview.Builder().setResolutionSelector(screen).also { builder ->
      Camera2Interop.Extender(builder).setSessionCaptureCallback(object : CameraCaptureSession.CaptureCallback() {
        override fun onCaptureCompleted(session: CameraCaptureSession, request: CaptureRequest, result: TotalCaptureResult) {
          result.get(CaptureResult.SENSOR_EXPOSURE_TIME)?.let { exposure = it }
          result.get(CaptureResult.SENSOR_SENSITIVITY)?.let { iso = it }
          result.get(CaptureResult.SENSOR_TIMESTAMP)?.let { frameTime = it }
          lastFrame = result
        }
      })
    }.build()
    live.surfaceProvider = preview.surfaceProvider

    var selector = selector(front)
    // Portrait: use the phone's own bokeh, the same blur the stock camera makes, when the maker shares it.
    val ext = extensions
    stockBokeh = mode == "Portrait" && ext != null && runCatching { ext.isExtensionAvailable(selector, ExtensionMode.BOKEH) }.getOrDefault(false)
    if (stockBokeh) selector = ext!!.getExtensionEnabledCameraSelector(selector, ExtensionMode.BOKEH)
    val list = mutableListOf<UseCase>(live)
    if (mode in PHOTO_MODES) {
      turns.enable() // a 50MP photo (HdPhoto) sets its own turn, so it needs to know how the phone is held
      val size = photoSize?.let { runCatching { Size.parseSize(it) }.getOrNull() }
      val builder = ImageCapture.Builder()
        .setCaptureMode(ImageCapture.CAPTURE_MODE_MINIMIZE_LATENCY)
        .setJpegQuality(quality)
        .setFlashMode(flash)
        .setResolutionSelector(sizes(normal, size, ResolutionStrategy.FALLBACK_RULE_CLOSEST_LOWER_THEN_HIGHER, highRes = true))
      if (raw && canSaveRaw(provider.getCameraInfo(selector))) builder.setOutputFormat(ImageCapture.OUTPUT_FORMAT_RAW_JPEG)
      photo = builder.build().also { list += it }
    }
    // The stock bokeh blurs the preview itself, so our own live blur is not needed.
    if (!stockBokeh) analysis(normal, wide)?.let {
      frames = it
      list += it
    }
    uses = list
    camera = provider.bindToLifecycle(owner, selector, *list.toTypedArray())
    camera?.cameraControl?.enableTorch(torch)
    carried?.let { (zoom, brighter) ->
      camera?.cameraControl?.setZoomRatio(zoom)
      camera?.cameraControl?.setExposureCompensationIndex(brighter)
    }
    carried = null
    setStockStrength()
    joinPhotos()
    if (!stockBokeh) watchFrames() else guide.picture = null
    applyControls()
    onStudio(mapOf("kind" to "ready", "raw" to canSaveRaw(provider.getCameraInfo(selector)), "stockBokeh" to stockBokeh, "wide" to widest()))
  }

  /**
   * Less grain in dim light, see Tuning.join. Not with the flash, which lights only one picture, not for RAW, and not
   * for the phone's own bokeh, which does its own joining.
   */
  private fun joinPhotos() {
    val camera = camera ?: return
    Tuning.join(camera, mode in PHOTO_MODES && photo?.outputFormat == ImageCapture.OUTPUT_FORMAT_JPEG && !stockBokeh && flash == ImageCapture.FLASH_MODE_OFF)
  }

  /** Sends the blur slider to the stock bokeh, on phones that let apps set its strength. */
  private fun setStockStrength() {
    if (!stockBokeh) return
    val ext = extensions ?: return
    val cam = camera ?: return
    runCatching {
      if (ext.getCameraExtensionsInfo(cam.cameraInfo).isExtensionStrengthAvailable) {
        ext.getCameraExtensionsControl(cam.cameraControl)?.setExtensionStrength((blur * 100).toInt().coerceIn(0, 100))
      }
    }
  }

  private fun analysis(normal: AspectRatioStrategy, wide: AspectRatioStrategy): ImageAnalysis? {
    val builder = ImageAnalysis.Builder().setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
    val upright = { builder.setOutputImageFormat(ImageAnalysis.OUTPUT_IMAGE_FORMAT_RGBA_8888).setOutputImageRotationEnabled(true) }
    when (mode) {
      "Portrait", "Documents" -> upright().setResolutionSelector(sizes(normal, Size(640, 480)))
      "Scan" -> builder.setResolutionSelector(sizes(normal, Size(1440, 1080)))
      "Panorama", "Light Trails" -> upright().setResolutionSelector(sizes(normal, Size(1920, 1440)))
      "Night" -> builder.setResolutionSelector(sizes(normal, Size(4080, 3060)))
      "Time Lapse" -> builder.setResolutionSelector(sizes(wide, Size(1920, 1080)))
      else -> return null
    }
    return builder.build()
  }

  /** The widest zoom of the camera in use: 1, or less where the phone gives its ultra-wide lens to apps, such as 0.6. */
  private fun widest() = camera?.cameraInfo?.zoomState?.value?.minZoomRatio ?: 1f

  private fun selector(front: Boolean) = if (front) CameraSelector.DEFAULT_FRONT_CAMERA else CameraSelector.DEFAULT_BACK_CAMERA

  private fun canSaveRaw(info: androidx.camera.core.CameraInfo) =
    ImageCapture.OUTPUT_FORMAT_RAW_JPEG in ImageCapture.getImageCaptureCapabilities(info).supportedOutputFormats

  /**
   * Both cameras in one picture, through the video engine: it places them as `setDual` says, so the screen and the file
   * show the same. Each camera has its own preview; the engine joins them.
   */
  private fun bindTwo(provider: ProcessCameraProvider, owner: LifecycleOwner) {
    val pairs = provider.availableConcurrentCameraInfos
    if (pairs.isEmpty()) {
      onStudio(mapOf("kind" to "error", "message" to "This phone cannot use both cameras at the same time."))
      return
    }
    val engine = openEngine()
    // Two cameras at once: 1080p at most, so the phone keeps up.
    val short = minOf(values.size, 1080)
    engine.setSize(short * 16 / 9, short)
    engine.nextIsFront = front
    engine.dual = dualLayout
    boundFront = front
    swapping = true
    removeCallbacks(giveUp)
    postDelayed(giveUp, 1500)
    val selector = sizes(AspectRatioStrategy.RATIO_16_9_FALLBACK_AUTO_STRATEGY, Size(1920, 1080), ResolutionStrategy.FALLBACK_RULE_CLOSEST_LOWER_THEN_HIGHER)
    val first = Preview.Builder().setResolutionSelector(selector).build().also { it.setSurfaceProvider(engine.executor, engine) }
    val second = Preview.Builder().setResolutionSelector(selector).build().also { it.setSurfaceProvider(engine.executor, engine.secondCamera) }
    uses = listOf(first, second)
    // Android only pairs the cameras when neither is in use.
    provider.unbindAll()
    paired = true
    val pair = provider.bindToLifecycle(
      listOf(
        SingleCameraConfig(selector(front), UseCaseGroup.Builder().addUseCase(first).build(), owner),
        SingleCameraConfig(selector(!front), UseCaseGroup.Builder().addUseCase(second).build(), owner),
      )
    )
    camera = pair.cameras.firstOrNull()
    camera?.cameraControl?.enableTorch(torch)
    turns.enable()
    if (recordSound) Microphones.link(context, values.mic)
    onStudio(mapOf("kind" to "ready", "raw" to false))
  }

  private var dualLayout: DualLayout? = null

  /**
   * Dual Video: where each camera goes. `box` and `back` are middle x, middle y, width and height as shares of the
   * 16:9 picture (y going down), then how round the corners are, as a share of half the shorter side.
   */
  fun setDual(box: List<Double>, back: List<Double>, swap: Boolean) {
    val size = values.size.coerceAtMost(1080).toFloat()
    val w = size
    val h = size * 16 / 9
    val bw = (box[2] * w).toFloat()
    val bh = (box[3] * h).toFloat()
    val round = box[4].toFloat() * minOf(bw, bh) / bw
    val backW = (back[2] * w).toFloat()
    val backH = (back[3] * h).toFloat()
    val layout = DualLayout(
      VideoBox("dual", box[0].toFloat(), box[1].toFloat(), box[2].toFloat(), bw / bh, round),
      back[0].toFloat(), back[1].toFloat(), back[2].toFloat(), back[3].toFloat(),
      back[4].toFloat() * minOf(backW, backH) / 2, swap,
    )
    dualLayout = layout
    if (mode == "Dual Video") engine?.dual = layout
  }

  // ---------------------------------------------------------------- video

  /** Colours, smoothing and face shape change at once; a new size or stabilization restarts the camera in update(). */
  fun setVideo(new: VideoValues) {
    values = new
    applyVideo()
  }

  private var tools = ProTools()

  /** Zebra, focus peaking and the histogram. Drawn on the screen only. */
  fun setTools(values: ToolValues?) {
    val color = try {
      android.graphics.Color.parseColor(values?.peak ?: "#FF3B30")
    } catch (_: IllegalArgumentException) {
      android.graphics.Color.RED
    }
    tools = ProTools(
      zebra = values?.zebra ?: false,
      peaking = values?.peaking ?: false,
      peak = floatArrayOf(android.graphics.Color.red(color) / 255f, android.graphics.Color.green(color) / 255f, android.graphics.Color.blue(color) / 255f),
      histogram = values?.histogram ?: false,
    )
    engine?.tools = tools
  }

  /** Before and after in the liveLook modes: the left share of the screen that shows the camera with no look. */
  var compare = 0f
    set(new) {
      field = new
      engine?.compare = new
    }

  /** The watermark for videos, or null for none. */
  var stamp: String? = null
    set(new) {
      field = new
      engine?.stamp = new
    }

  private fun applyVideo() {
    val engine = engine ?: return
    val lut = values.lut?.let { Lut.load(it) }
    engine.look = VideoLook(values.matrix, values.smooth, values.shape?.let { ShapeAmounts(it) }, lut, values.lutAmount, Fx.of(values.fx), values.cut, Makeup.of(values.makeup))
    engine.mirrorFront = values.mirrorFront
    engine.stamp = stamp
    engine.tools = tools
    engine.compare = compare
    engine.blur = if (mode == "Video Portrait") blur else null
    engine.steady = when {
      !VideoEngine.canSteady(context) -> 0f
      values.stabilize == "Cinematic" -> 0.13f
      values.stabilize == "Standard" -> 0.08f
      else -> 0f
    }
    if (mode != "Image Background") return
    val kind = values.box ?: "circle"
    if (engine.box?.kind != kind) engine.box = VideoBox(kind, place[0], place[1], place[2])
    val wanted = values.back ?: ""
    if (wanted == backShown) return
    backShown = wanted
    work.execute {
      val picture = runCatching { Backdrops.load(wanted) }.getOrNull() ?: Backdrops.plain()
      if (backShown == wanted) engine.setBack(picture)
    }
  }

  @Volatile private var backShown: String? = null
  private var place = floatArrayOf(0.5f, 0.5f, 0.6f)

  /** Image Background: moves the shape. Called for every finger move, so it goes past React's own updates. */
  fun placeBox(x: Float, y: Float, width: Float) {
    place = floatArrayOf(x, y, width)
    val engine = engine ?: return
    if (mode == "Image Background") engine.box = VideoBox(values.box ?: "circle", x, y, width)
  }

  /** A camera is starting and has not given a picture yet. */
  private var swapping = false
  private var swapAgain = false
  private var boundFront = false

  private val swapped: Runnable = Runnable {
    removeCallbacks(giveUp)
    swapping = false
    if (!swapAgain) return@Runnable
    swapAgain = false
    update() // nothing happens when the taps ended on this same camera
  }
  private val giveUp: Runnable = Runnable { swapped.run() }

  private val turns = object : OrientationEventListener(context) {
    override fun onOrientationChanged(degrees: Int) {
      // Only well past the corner, so a phone held at an angle does not flip back and forth.
      if (degrees == ORIENTATION_UNKNOWN) return
      val near = (degrees + 45) / 90 * 90 % 360
      val away = abs(degrees - near).let { minOf(it, 360 - it) }
      if (away >= 35) return
      held = near
      // Told every time, not only on a change: a new camera screen starts at 0 while the stream may still think
      // the phone lies on its side from before, which showed a wide, cut picture for an upright phone.
      StreamOut.turned(near) // the laptop picture stands the same way as the phone

    }
  }

  // The camera stops when the app leaves the screen. End the clip there, or only its sound would go on.
  // With Background Recording, a locked screen does not count as leaving.
  private var cameraOwner: CameraOwner? = null

  private fun ownerFor(activity: LifecycleOwner): CameraOwner {
    cameraOwner?.let { if (it.activity === activity) return it else it.close() }
    return CameraOwner(activity, stays = { goesOn() }, onLeave = { endClip() }).also { cameraOwner = it }
  }

  private fun goesOn(): Boolean {
    if (clip == null || !RecordService.running) return false
    return isLocked() || !context.getSystemService(PowerManager::class.java).isInteractive
  }

  /** Unlocked, but another app is in front: that is leaving after all. */
  private val unlocked = object : BroadcastReceiver() {
    override fun onReceive(c: Context, intent: Intent) {
      postDelayed({ if (cameraOwner?.holding == true && !isLocked()) endClip() }, 2000)
    }
  }
  private var listensForUnlock = false

  private fun isLocked() = context.getSystemService(KeyguardManager::class.java).isKeyguardLocked

  private fun stayBehindLock(on: Boolean) {
    if (on == listensForUnlock) return
    listensForUnlock = on
    if (!on) {
      context.unregisterReceiver(unlocked)
      RecordService.end(context)
      return
    }
    ContextCompat.registerReceiver(context, unlocked, IntentFilter(Intent.ACTION_USER_PRESENT), ContextCompat.RECEIVER_NOT_EXPORTED)
    runCatching { RecordService.start(context) { endClip() } }.onFailure {
      android.util.Log.w("StudioView", "no background recording", it)
      stayBehindLock(false)
      onStudio(mapOf("kind" to "notice", "message" to "Background recording could not start. Locking the screen ends this video."))
    }
  }

  private fun openEngine(): VideoEngine {
    engine?.let { return it }
    val made = VideoEngine(context.applicationContext)
    made.onFirstFrame = { main.execute(swapped) }
    made.onPerson = { seen -> main.execute { onStudio(mapOf("kind" to "hint", "message" to if (seen) "" else "Point the camera at a person")) } }
    made.onError = { e -> main.execute { onStudio(mapOf("kind" to "error", "message" to "The video picture failed: ${e.message}")) } }
    made.onHistogram = { bins -> main.execute { onStudio(mapOf("kind" to "histogram", "bins" to bins.toList())) } }
    engine = made
    backShown = null
    applyVideo()
    preview.visibility = GONE
    glass = TextureView(context).also { view ->
      view.surfaceTextureListener = object : TextureView.SurfaceTextureListener {
        override fun onSurfaceTextureAvailable(s: SurfaceTexture, w: Int, h: Int) = made.setScreen(s, w, h)
        override fun onSurfaceTextureSizeChanged(s: SurfaceTexture, w: Int, h: Int) = made.setScreen(s, w, h)
        override fun onSurfaceTextureUpdated(s: SurfaceTexture) = Unit
        override fun onSurfaceTextureDestroyed(s: SurfaceTexture): Boolean {
          made.clearScreen()
          return true
        }
      }
      addView(view, 0)
      // React Native ignores layout requests from inside, so the new view is placed by hand.
      view.measure(exactly(width), exactly(height))
      view.layout(0, 0, width, height)
    }
    return made
  }

  private fun bindVideo(provider: ProcessCameraProvider, owner: LifecycleOwner) {
    val engine = openEngine()
    val short = values.size
    val long = short * 16 / 9
    engine.setSize(long, short)
    engine.nextIsFront = front
    engine.dual = null // left over from Dual Video, it would keep stabilization off
    boundFront = front
    swapping = true
    removeCallbacks(giveUp)
    postDelayed(giveUp, 1500)
    val info = provider.getCameraInfo(selector(front))
    // The front camera may know fewer speeds than the back one. Every phone can do 30.
    val speeds = Camera2CameraInfo.from(info).getCameraCharacteristic(CameraCharacteristics.CONTROL_AE_AVAILABLE_TARGET_FPS_RANGES).orEmpty()
    val fps = if (Range(values.fps, values.fps) in speeds) values.fps else 30
    // Stabilization cuts the edges off. A camera picture one size larger makes up for that, so nothing gets softer.
    // 4K is the largest there is. 1440p asks for its own size too: a phone that stops there has no power for more.
    val steady = engine.steady > 0f
    val input = if (!steady) Size(long, short) else when (short) {
      720 -> Size(1920, 1080)
      1080 -> Size(2560, 1440)
      else -> Size(long, short)
    }
    val builder = Preview.Builder()
      .setTargetFrameRate(Range(fps, fps))
      .setResolutionSelector(sizes(AspectRatioStrategy.RATIO_16_9_FALLBACK_AUTO_STRATEGY, input, ResolutionStrategy.FALLBACK_RULE_CLOSEST_LOWER_THEN_HIGHER))
    // Video focus moves softly; the photo kind would jump.
    Camera2Interop.Extender(builder).setCaptureRequestTemplate(CameraDevice.TEMPLATE_RECORD)
    engine.setLens { Camera2CameraInfo.from(info).getCameraCharacteristic(it) }
    Camera2Interop.Extender(builder).setSessionCaptureCallback(object : CameraCaptureSession.CaptureCallback() {
      override fun onCaptureCompleted(session: CameraCaptureSession, request: CaptureRequest, result: TotalCaptureResult) = engine.taken(result)
    })
    // Without a gyroscope only the phone itself can do it. Never both, or they would work against each other.
    if (!steady && values.stabilize != "Off" && Preview.getPreviewCapabilities(info).isStabilizationSupported) builder.setPreviewStabilizationEnabled(true)
    val live = builder.build()
    live.setSurfaceProvider(engine.executor, engine)
    uses = listOf(live)
    camera = provider.bindToLifecycle(owner, selector(front), live)
    camera?.cameraControl?.enableTorch(torch)
    turns.enable()
    if (recordSound) Microphones.link(context, values.mic)
    onStudio(mapOf("kind" to "ready", "raw" to false, "wide" to widest()))
  }

  /** A place on the picture, given as shares of its width and height, for focus and brightness. */
  fun spot(x: Float, y: Float, camera: Camera): MeteringPoint =
    // Stabilization shows only the middle of the camera picture.
    (1 - 2 * (engine?.steady?.takeIf { mode != "Dual Video" } ?: 0f)).let { part ->
      DisplayOrientedMeteringPointFactory(display, camera.cameraInfo, width.toFloat(), height.toFloat())
        .createPoint((0.5f + (x - 0.5f) * part) * width, (0.5f + (y - 0.5f) * part) * height)
    }

  private fun startClip() {
    val engine = engine ?: throw LookFailedException("The camera is not ready yet")
    videoReady = null
    videoProblem = null
    val sound = recordSound && context.checkSelfPermission(android.Manifest.permission.RECORD_AUDIO) == android.content.pm.PackageManager.PERMISSION_GRANTED
    // The file has the shape the screen shows. Encoders want sides that divide by 16, or by 8 at the least.
    val short = values.size
    val long = short * 16 / 9
    val shape = if (values.cut > 0f) values.cut else short.toFloat() / long
    val even = { side: Float -> (side / 8).roundToInt() * 8 }
    val across = if (shape * long < short - 8) even(shape * long) else short
    val down = if (across == short && short / shape < long - 8) even(short / shape) else long
    val wantsRemote = values.mic.startsWith(Microphones.REMOTE)
    val remote = sound && wantsRemote && RemoteMic.connected
    val device = if (sound && !wantsRemote) Microphones.find(context, values.mic) else null
    if (sound && values.mic != Microphones.AUTO && device == null && !remote) {
      val what = if (wantsRemote) "The other phone is not connected" else "The chosen microphone is not connected"
      onStudio(mapOf("kind" to "notice", "message" to "$what. This video uses the phone's own."))
    }
    lateinit var made: ClipWriter
    made = ClipWriter(
      Pictures.newFile(context, "mp4"), down, across, short, values.hevc, values.quality, held, sound,
      SoundChoice(device, values.clean, values.stereo, values.gain, remote, shared = !wantsRemote), values.fps, values.limit,
      bitrate = values.bitrate,
      onFull = { main.execute { if (clip === made) endClip() } },
    ) { result ->
      engine.endRecord {} // also when it ended by itself, for example because the phone is full
      val id = made.copyId
      if (id == null) main.execute { clipDone(result.map { Uri.fromFile(it).toString() }) }
      else kotlin.concurrent.thread(name = "remote-copy") {
        result.getOrNull()?.let { betterSound(made, it, id) }
        main.execute { clipDone(result.map { Uri.fromFile(it).toString() }) }
      }
    }
    made.onBegun = { at -> main.execute { onStudio(mapOf("kind" to "begun", "at" to at / 1e6)) } }
    made.start()
    engine.record(made)
    clip = made
    StreamOut.recording = true
    emptyWaits = 0
    if (values.background) stayBehindLock(true)
    if (recordSound && !made.hasSound) onStudio(mapOf("kind" to "hint", "message" to "Recording without sound"))
  }

  private var emptyWaits = 0

  /**
   * Waits for the other phone's full-quality recording of this clip and puts it in place of the live sound.
   * When it does not come, the clip simply keeps the live sound.
   */
  private fun betterSound(made: ClipWriter, file: java.io.File, id: String) {
    if (made.lostRemote) { // the full-quality copy has a hole where the phone's own microphone took over
      RemoteMic.finishCopy(id, 0)?.delete()
      return
    }
    val began = RemoteMic.copyBeganAt(id)
    val seconds = made.frames / 30L
    val wavFile = RemoteMic.finishCopy(id, minOf(180L, 20L + seconds / 2)) ?: return
    try {
      if (made.wasPaused || began == null || made.startedAt == 0L) return // a pause breaks the line-up with the copy
      val wav = AudioSwap.readWav(wavFile) ?: return
      val trace = made.trace
      val live = trace.bins.copyOf(trace.count)
      val copy = AudioSwap.envelope(wavFile, wav, 20_000)
      val offset = AudioSwap.align(began - made.startedAt, live, made.traceStart, copy)
      // The new file has only picture and sound, so how the phone moved is written once more.
      if (AudioSwap.swap(file, wavFile, wav, offset)) made.trail?.addTo(file)
    } catch (e: Exception) {
      android.util.Log.e("StudioView", "full-quality sound not used", e)
    } finally {
      wavFile.delete()
    }
  }

  private fun endClip() {
    val last = clip ?: return
    // A very quick second tap: wait for the first picture, so there is something to save.
    if (last.frames == 0 && alive && emptyWaits++ < 15) {
      postDelayed({ if (clip === last) endClip() }, 100)
      return
    }
    clip = null
    ending = true
    engine?.endRecord { last.stop() }
  }

  private fun clipDone(result: Result<String>) {
    clip = null
    ending = false
    StreamOut.recording = false
    keepScreenOn = false
    cameraOwner?.letGo()
    stayBehindLock(false)
    val promise = videoDone
    videoDone = null
    if (promise != null) {
      result.fold({ promise.resolve(it) }, { promise.reject(it as? LookFailedException ?: LookFailedException("The video could not be saved: ${it.message}", it)) })
      return
    }
    // It ended by itself. JavaScript asks for it with stop().
    videoReady = result.getOrNull()
    videoProblem = result.exceptionOrNull()
    onStudio(mapOf("kind" to "full"))
  }

  fun pause(on: Boolean) {
    if (on) clip?.pause() else clip?.resume()
  }

  private fun release() {
    frames?.clearAnalyzer()
    clearControls()
    // Only this ends the pair; without it the next mode could not start a single camera.
    if (paired) provider?.unbindAll() else provider?.unbind(*uses.toTypedArray())
    paired = false
    uses = emptyList()
    camera = null
    photo = null
    frames = null
    video = null
    guide.picture = null
    guide.outline(null, 1f)
  }

  private fun stopEverything() {
    removeCallbacks(meter)
    removeCallbacks(giveUp)
    swapping = false
    swapAgain = false
    gyro(false)
    turns.disable()
    endClip()
    recording?.stop()
    recording = null
    // An unfinished clip or stack must not leave its promise or its memory behind.
    session?.let { s -> work.execute { s.cancel() } }
    session = null
    keepScreenOn = false
    Microphones.unlink(context)
    release()
    cameraOwner?.close()
    cameraOwner = null
    started = ""
  }

  /** The view is gone for good. */
  fun destroy() {
    alive = false
    stopEverything()
    engine?.release()
    engine = null
    work.execute {
      scanner?.close()
      segmenter?.close()
    }
    work.shutdown()
  }

  // ---------------------------------------------------------------- controls

  private var wantedIso: Int? = null
  private var wantedShutter: Long? = null
  private var brighter = 0f
  private var light = CameraMetadata.CONTROL_AWB_MODE_AUTO
  private var near = false

  fun setTorch(on: Boolean) {
    torch = on
    camera?.cameraControl?.enableTorch(on)
  }

  /** Only for single photos; stacked ones would flash many times. */
  fun setFlash(auto: Boolean) {
    flash = if (auto) ImageCapture.FLASH_MODE_AUTO else ImageCapture.FLASH_MODE_OFF
    photo?.flashMode = flash
    joinPhotos()
  }

  /** Null means automatic. Shutter is in seconds, `ev` in stops. */
  fun setPro(iso: Int?, shutter: Double?, ev: Float, white: String) {
    wantedIso = iso
    wantedShutter = shutter?.let { (it * 1e9).toLong() }
    brighter = ev
    light = Tuning.whiteFor(white)
    applyControls()
  }

  private fun <T : Any> read(key: CameraCharacteristics.Key<T>): T? =
    camera?.let { Camera2CameraInfo.from(it.cameraInfo).getCameraCharacteristic(key) }

  private val isoRange get() = read(CameraCharacteristics.SENSOR_INFO_SENSITIVITY_RANGE)
  private val shutterRange get() = read(CameraCharacteristics.SENSOR_INFO_EXPOSURE_TIME_RANGE)

  // Through Tuning, so the white balance and focus lock the person chose stay on top of what the mode sets.
  private fun send(build: CaptureRequestOptions.Builder.() -> Unit) {
    camera?.let { Tuning.send(it, build) }
  }

  private fun clearControls() {
    camera?.let { Tuning.send(it) {} }
  }

  private fun CaptureRequestOptions.Builder.byHand(time: Long, iso: Int) {
    val t = shutterRange?.clamp(time) ?: time
    setCaptureRequestOption(CaptureRequest.CONTROL_AE_MODE, CameraMetadata.CONTROL_AE_MODE_OFF)
    setCaptureRequestOption(CaptureRequest.SENSOR_EXPOSURE_TIME, t)
    setCaptureRequestOption(CaptureRequest.SENSOR_SENSITIVITY, isoRange?.clamp(iso) ?: iso)
    setCaptureRequestOption(CaptureRequest.SENSOR_FRAME_DURATION, maxOf(t, 33_333_333L))
  }

  private fun applyControls() {
    removeCallbacks(meter)
    val camera = camera ?: return
    if (mode == "Macro") {
      near = true
      return focusNear()
    }
    if (mode != "Pro") return
    val step = camera.cameraInfo.exposureState.exposureCompensationStep.toFloat()
    if (wantedIso == null && wantedShutter == null) {
      send { setCaptureRequestOption(CaptureRequest.CONTROL_AWB_MODE, light) }
      if (step > 0) camera.cameraControl.setExposureCompensationIndex(camera.cameraInfo.exposureState.exposureCompensationRange.clamp((brighter / step).toInt()))
      return
    }
    // Start from the brightness the automatic exposure had just found.
    val amount = exposure.coerceAtLeast(1_000_000L).toDouble() * iso.coerceAtLeast(100)
    val time = wantedShutter ?: (amount / wantedIso!!).toLong().coerceAtMost(LONGEST_AUTO)
    sendPro(time, wantedIso ?: (amount / time).toInt())
    if (wantedIso == null || wantedShutter == null) postDelayed(meter, 500)
  }

  private var proTime = 0L
  private var proIso = 0

  private fun sendPro(time: Long, iso: Int) {
    proTime = time
    proIso = isoRange?.clamp(iso) ?: iso
    send {
      byHand(time, iso)
      setCaptureRequestOption(CaptureRequest.CONTROL_AWB_MODE, light)
    }
  }

  // The camera is fully automatic or fully by hand. When only one value is set by hand, this keeps the other one right.
  private val meter = object : Runnable {
    override fun run() {
      val texture = preview.getChildAt(0) as? TextureView
      val sample = texture?.getBitmap(24, 32)
      if (sample != null) {
        val pixels = IntArray(sample.width * sample.height)
        sample.getPixels(pixels, 0, sample.width, 0, 0, sample.width, sample.height)
        sample.recycle()
        val average = pixels.sumOf { (Color.red(it) * 3 + Color.green(it) * 6 + Color.blue(it)) / 10.0 } / pixels.size
        val goal = (105.0 * Math.pow(2.0, brighter / 2.2)).coerceIn(25.0, 215.0)
        // The picture is not linear: twice the light gives about 1.37 times the value.
        val change = Math.pow(goal / average.coerceAtLeast(3.0), 2.2).coerceIn(0.4, 2.5)
        if (abs(change - 1) > 0.12) {
          val soft = sqrt(change)
          if (wantedIso == null) sendPro(proTime, (proIso * soft).toInt().coerceAtLeast(1))
          else sendPro((proTime * soft).toLong().coerceIn(100_000L, LONGEST_AUTO), proIso)
        }
      }
      postDelayed(this, 250L + proTime / 1_000_000)
    }
  }

  /** Focus as close as the lens can. The normal autofocus would keep jumping to the background. */
  private fun focusNear() {
    val closest = read(CameraCharacteristics.LENS_INFO_MINIMUM_FOCUS_DISTANCE) ?: 0f
    if (closest <= 0f) {
      onStudio(mapOf("kind" to "hint", "message" to "This camera cannot focus up close"))
      return
    }
    send {
      setCaptureRequestOption(CaptureRequest.CONTROL_AF_MODE, CameraMetadata.CONTROL_AF_MODE_OFF)
      setCaptureRequestOption(CaptureRequest.LENS_FOCUS_DISTANCE, closest)
    }
  }

  /** A tap: focus there. In Macro this lets go of the closest focus. */
  fun beforeFocus() {
    if (near) clearControls()
    near = false
  }

  val previewView get() = preview

  // ---------------------------------------------------------------- live pictures

  private var scanner: com.google.mlkit.vision.barcode.BarcodeScanner? = null
  private var segmenter: com.google.mlkit.vision.segmentation.Segmenter? = null
  private var lastCode = ""
  private var lastCodeAt = 0L
  private var lastPerson: Boolean? = null
  private var lastPage: Boolean? = null
  private var missed = 0
  private val busy = AtomicBoolean(false)

  private fun watchFrames() {
    when (mode) {
      "Scan" -> watch { scan(it) }
      "Portrait" -> watch { findPerson(it) }
      "Documents" -> watch { findPage(it) }
    }
  }

  /** Gives every frame to `use`, away from the screen thread. A frame that fails is skipped. */
  private fun watch(use: (ImageProxy) -> Unit) {
    frames?.setAnalyzer(work) { image ->
      try {
        image.use(use)
      } catch (e: Exception) {
        android.util.Log.w("StudioView", "$mode frame skipped", e)
      }
    }
  }

  @androidx.annotation.OptIn(androidx.camera.core.ExperimentalGetImage::class)
  private fun scan(image: ImageProxy) {
    val picture = image.image ?: return
    val turn = image.imageInfo.rotationDegrees
    val scanner = scanner ?: BarcodeScanning.getClient().also { scanner = it }
    val codes = com.google.android.gms.tasks.Tasks.await(scanner.process(InputImage.fromMediaImage(picture, turn)))
    val upright = if (turn % 180 == 0) image.width to image.height else image.height to image.width
    val code = codes.firstOrNull { !it.rawValue.isNullOrEmpty() }
    val corners = code?.cornerPoints?.map { PointF(it.x.toFloat() / upright.first, it.y.toFloat() / upright.second) }
    main.execute { guide.outline(corners?.toTypedArray(), upright.first.toFloat() / upright.second) }
    val text = code?.rawValue ?: return
    val now = System.currentTimeMillis()
    if (text == lastCode && now - lastCodeAt < 3000) {
      lastCodeAt = now
      return
    }
    lastCode = text
    lastCodeAt = now
    main.execute { onStudio(mapOf("kind" to "code", "text" to text)) }
  }

  private fun findPerson(image: ImageProxy) {
    val rgba = wrap(image)
    val picture = Bitmap.createBitmap(rgba.cols(), rgba.rows(), Bitmap.Config.ARGB_8888)
    Utils.matToBitmap(rgba, picture)
    val segmenter = segmenter ?: Portrait.segmenter(true).also { segmenter = it }
    val mask = Portrait.toMat(com.google.android.gms.tasks.Tasks.await(segmenter.process(InputImage.fromBitmap(picture, 0))))
    picture.recycle()
    val person = Portrait.hasPerson(mask)
    val blurred = if (person && blur > 0f) Portrait.livePreview(rgba, mask, blur) else null
    mask.release()
    main.execute { guide.picture = blurred }
    if (person != lastPerson) {
      lastPerson = person
      main.execute { onStudio(mapOf("kind" to "hint", "message" to if (person) "" else "Point the camera at a person")) }
    }
  }

  private fun findPage(image: ImageProxy) {
    val rgba = wrap(image)
    val corners = Documents.find(rgba)
    val shape = rgba.cols().toFloat() / rgba.rows()
    // One missed frame is not worth a flickering outline.
    missed = if (corners == null) missed + 1 else 0
    if (corners != null || missed > 5) {
      main.execute { guide.outline(corners?.map { PointF(it.x.toFloat(), it.y.toFloat()) }?.toTypedArray(), shape) }
      if ((corners != null) != lastPage) {
        lastPage = corners != null
        main.execute { onStudio(mapOf("kind" to "hint", "message" to if (corners != null) "" else "Fit the whole page in the picture")) }
      }
    }
  }

  private fun wrap(image: ImageProxy) = Mat(image.height, image.width, CvType.CV_8UC4, image.planes[0].buffer, image.planes[0].rowStride.toLong())

  // ---------------------------------------------------------------- photos

  fun take(promise: Promise) {
    if (camera == null || !busy.compareAndSet(false, true)) {
      return promise.reject(LookFailedException("The camera is not ready yet"))
    }
    val since = System.nanoTime()
    var waiting = true
    // The camera has what it needs: the next photo can be taken while this one is still being finished.
    val free = {
      main.execute {
        if (waiting) {
          waiting = false
          busy.set(false)
          android.util.Log.i("StudioView", "ready for the next photo after ${(System.nanoTime() - since) / 1_000_000} ms")
          onStudio(mapOf("kind" to "free"))
        }
      }
    }
    val done = { result: Result<List<String>> ->
      free()
      result.fold({ promise.resolve(it) }, { promise.reject(it as? LookFailedException ?: LookFailedException(it.message ?: "The photo failed", it)) })
    }
    // The flash wins in the dark: that is what it is for.
    val wantsHdr = hdr && mode == "Photo" && (flash == ImageCapture.FLASH_MODE_OFF || !isDark(amount()))
    if (mode == "Night") takeNight(done) else if (wantsHdr) takeHdr(free, done) else takeOne(free, done)
  }

  private fun click() {
    if (clickSound) sound.play(MediaActionSound.SHUTTER_CLICK)
  }

  private fun takeOne(free: () -> Unit, done: (Result<List<String>>) -> Unit) {
    val photo = photo ?: return done(Result.failure(LookFailedException("The camera is not ready yet")))
    val wanted = photoSize?.let { runCatching { Size.parseSize(it) }.getOrNull() }
    val hd = wanted?.let { w -> HdPhoto.find(context, front)?.takeIf { it.size == w } }
    val camera = camera
    if (hd != null && !raw && !stockBokeh && camera != null) {
      val zoom = camera.cameraInfo.zoomState.value?.zoomRatio ?: 1f
      if (HdPhoto.worthIt(isDark(amount()), zoom, torch, Tuning.isLocked(camera))) return takeHd(hd, camera, zoom, done)
      android.util.Log.i("StudioView", "normal size instead of ${hd.size}: light ${amount()}, zoom $zoom, torch $torch, locked ${Tuning.isLocked(camera)}")
    }
    click()
    val cut = cut()
    // Joining several pictures takes about a second.
    val slow = isDark(amount()) && camera != null && Tuning.joins(camera)
    if (slow) onStudio(mapOf("kind" to "hint", "message" to "Hold still"))
    val rest = { if (slow) onStudio(mapOf("kind" to "hint", "message" to "")) }
    val since = System.nanoTime()
    val file = Pictures.newFile(context, "jpg")
    val details = ImageCapture.Metadata().apply { isReversedHorizontal = front }
    val options = ImageCapture.OutputFileOptions.Builder(file).setMetadata(details).build()
    val negative = if (photo.outputFormat == ImageCapture.OUTPUT_FORMAT_RAW_JPEG) Pictures.newFile(context, "dng") else null
    var left = if (negative == null) 1 else 2
    val saved = object : ImageCapture.OnImageSavedCallback {
      override fun onImageSaved(result: ImageCapture.OutputFileResults) {
        if (--left > 0) return
        rest()
        free()
        android.util.Log.i("StudioView", "photo saved in ${(System.nanoTime() - since) / 1_000_000} ms")
        work.execute { done(runCatching { listOfNotNull(cropped(file, cut), negative?.let { Uri.fromFile(it).toString() }) }) }
      }

      override fun onError(e: ImageCaptureException) {
        rest()
        if (left > 0) done(Result.failure(e))
        left = -1
      }
    }
    if (negative == null) photo.takePicture(options, main, saved)
    else photo.takePicture(ImageCapture.OutputFileOptions.Builder(negative).build(), options, main, saved)
  }

  /** Zoom and brightness to set again after a full-size photo: a camera that starts anew forgets them. */
  private var carried: Pair<Float, Int>? = null

  /**
   * A photo at the full size of the sensor (see HdPhoto). CameraX cannot use that size, so it
   * lets go of the camera for about two seconds and starts again afterwards. The screen shows the last frame meanwhile.
   */
  private fun takeHd(full: HdPhoto.Full, camera: Camera, zoom: Float, done: (Result<List<String>>) -> Unit) {
    click()
    val since = System.nanoTime()
    val turn = held
    val cut = cut()
    val look = HdPhoto.Look.of(lastFrame)
    carried = zoom to camera.cameraInfo.exposureState.exposureCompensationIndex
    release()
    HdPhoto.take(context, full, quality, turn, look, Pictures.newFile(context, "jpg")) { result ->
      android.util.Log.i("StudioView", "full-size photo ${if (result.isSuccess) "saved" else "failed"} in ${(System.nanoTime() - since) / 1_000_000} ms")
      main.execute {
        restart()
        if (HdPhoto.find(context, front) == null) onStudio(mapOf("kind" to "sizes")) // the phone did not give it: offer it no longer
      }
      work.execute { done(result.mapCatching { listOf(cropped(it, cut, zoom)) }) }
    }
  }

  /**
   * The shape to cut a photo to, 0 for none: Documents is cropped later, it works on the whole photo. Read it at the
   * tap: while the photo is being finished, the person may already choose another shape.
   */
  private fun cut() = if (mode == "Documents") 0f else shape

  /** `zoom` is for photos the camera itself took without zoom. */
  private fun cropped(file: File, cut: Float, zoom: Float = 1f): String {
    val uri = Uri.fromFile(file).toString()
    val whole = cut <= 0f || abs(cut - 0.75f) < 0.01f
    if (whole && zoom <= 1.001f) return uri
    val picture = try {
      Pictures.crop(Pictures.load(uri), if (whole) 0f else cut, zoom)
    } catch (e: OutOfMemoryError) {
      android.util.Log.w("StudioView", "too large to cut, so the whole photo is kept", e)
      return uri
    }
    return Pictures.save(context, picture, quality, uri).also {
      picture.recycle()
      file.delete()
    }
  }

  /** Light per frame that the automatic exposure found, as exposure time times ISO. */
  private fun amount() = exposure.coerceAtLeast(1_000_000L).toDouble() * iso.coerceAtLeast(50)

  private fun isDark(amount: Double) = amount > 10e6 * 400

  /** The normal photo comes first, at the moment of the tap. If anything goes wrong after it, that photo is kept. */
  private fun takeHdr(free: () -> Unit, done: (Result<List<String>>) -> Unit) {
    val photo = photo ?: return done(Result.failure(LookFailedException("The camera is not ready yet")))
    val camera = camera ?: return done(Result.failure(LookFailedException("The camera is not ready yet")))
    val state = camera.cameraInfo.exposureState
    val normal = state.exposureCompensationIndex
    val range = state.exposureCompensationRange
    var turns = HdrStack.plan(normal, range.lower, range.upper, state.exposureCompensationStep.toFloat(), isDark(amount()))
    if (turns.isEmpty()) return takeOne(free, done)
    click()
    val cut = cut()
    onStudio(mapOf("kind" to "hint", "message" to "Hold still"))
    val since = System.nanoTime()
    val shots = ArrayList<File>()
    photo.flashMode = ImageCapture.FLASH_MODE_OFF
    send { setCaptureRequestOption(CaptureRequest.CONTROL_AWB_LOCK, true) }

    fun finish() {
      photo.flashMode = flash
      joinPhotos()
      clearControls()
      onStudio(mapOf("kind" to "hint", "message" to ""))
      if (shots.size == 1) {
        free()
      } else {
        // The next photo has to wait until the camera is back at the normal brightness.
        camera.cameraControl.setExposureCompensationIndex(normal).addListener(free, main)
        postDelayed(free, 1500)
      }
      android.util.Log.i("StudioView", "${shots.size} HDR photos in ${(System.nanoTime() - since) / 1_000_000} ms")
      work.execute {
        val made = runCatching { listOf(if (turns.isEmpty()) cropped(shots[0], cut) else mixed(shots, cut)) }.recoverCatching { e ->
          android.util.Log.w("StudioView", "HDR failed, the normal photo is kept", e)
          main.execute { onStudio(mapOf("kind" to "notice", "message" to "HDR did not work this time. The normal photo was saved.")) }
          listOf(cropped(shots[0], cut))
        }
        shots.drop(1).forEach { it.delete() }
        done(made)
      }
    }

    fun shoot(then: () -> Unit) {
      val file = Pictures.newFile(context, "jpg")
      val details = ImageCapture.Metadata().apply { isReversedHorizontal = front }
      val saved = object : ImageCapture.OnImageSavedCallback {
        override fun onImageSaved(result: ImageCapture.OutputFileResults) {
          shots += file
          then()
        }

        override fun onError(e: ImageCaptureException) {
          if (shots.isNotEmpty()) return finish()
          photo.flashMode = flash
          joinPhotos()
          clearControls()
          onStudio(mapOf("kind" to "hint", "message" to ""))
          done(Result.failure(e))
        }
      }
      photo.takePicture(ImageCapture.OutputFileOptions.Builder(file).setMetadata(details).build(), main, saved)
    }

    fun next() {
      val turn = turns.getOrNull(shots.size - 1) ?: return finish()
      // Only the first photo joins several pictures: it gives most of the result. More seconds would show every movement.
      Tuning.join(camera, false)
      var going = false
      val go = Runnable {
        if (!going) {
          going = true
          shoot { next() }
        }
      }
      // Done once the camera has reached the new brightness. It may never say so in a difficult scene.
      camera.cameraControl.setExposureCompensationIndex(turn).addListener(go, main)
      postDelayed(go, 1500)
    }
    shoot {
      // Most scenes have nothing too bright or too dark. More photos would only make the person wait.
      work.execute {
        val help = runCatching { HdrStack.help(shots[0].path) }.getOrDefault(true to true)
        main.execute {
          turns = turns.filter { if (it < normal) help.first else help.second }
          next()
        }
      }
    }
  }

  private fun mixed(shots: List<File>, cut: Float): String {
    if (shots.size < 2) throw LookFailedException("The camera gave only one photo")
    val picture = HdrStack.merge(shots.map { it.path })
    try {
      val part = picture.submat(Pictures.centre(picture.cols(), picture.rows(), cut))
      return Pictures.save(context, part, quality, Uri.fromFile(shots[0]).toString()).also { shots[0].delete() }
    } finally {
      picture.release()
    }
  }

  private fun takeNight(done: (Result<List<String>>) -> Unit) {
    val frames = frames ?: return done(Result.failure(LookFailedException("The camera is not ready yet")))
    val amount = amount()
    val dark = isDark(amount)
    // In the dark: longer frames at a lower ISO, and a bit brighter than the eye sees. In good light nothing changes.
    val time = if (dark) minOf(100_000_000L, (amount / 200).toLong()).coerceAtLeast(exposure) else exposure
    val gain = if (dark) 1.5 else 1.0
    val wanted = if (dark) 10 else 6
    send {
      byHand(time, (amount * gain / time).toInt())
      setCaptureRequestOption(CaptureRequest.CONTROL_AWB_LOCK, true)
    }
    onStudio(mapOf("kind" to "hint", "message" to "Hold still"))
    val stack = NightStack()
    val since = System.nanoTime()
    var over = false
    val finish = { ->
      over = true
      main.execute {
        frames.clearAnalyzer()
        clearControls()
        click()
        onStudio(mapOf("kind" to "hint", "message" to "Making the photo…"))
      }
      done(runCatching {
        val picture = stack.finish()
        val part = picture.submat(Pictures.centre(picture.cols(), picture.rows(), shape))
        if (front) Core.flip(part, part, 1)
        listOf(Pictures.save(context, part, quality)).also { picture.release() }
      }.onFailure { stack.release() })
      main.execute { onStudio(mapOf("kind" to "hint", "message" to "")) }
    }
    frames.setAnalyzer(work) { image ->
      image.use {
        if (over) return@use
        val waited = System.nanoTime() - since
        // The first frames still have the old exposure.
        val settled = abs(exposure - time) < time / 5 || waited > 1_500_000_000
        if (settled && waited > 250_000_000) {
          runCatching { stack.add(it) }.onFailure { e -> android.util.Log.w("StudioView", "Night frame skipped", e) }
          main.execute { onStudio(mapOf("kind" to "progress", "value" to stack.count.toDouble() / wanted)) }
        }
        if (stack.count >= wanted || (stack.count > 0 && waited > 6_000_000_000)) finish()
      }
    }
  }

  // ---------------------------------------------------------------- start and stop: sweeps, trails, time lapse, two cameras

  private interface Session {
    fun finish(): String
    fun cancel()
  }

  private var session: Session? = null

  fun start(promise: Promise) {
    if (camera == null || session != null || recording != null || clip != null || ending) return promise.reject(LookFailedException("The camera is not ready yet"))
    try {
      when (mode) {
        "Panorama" -> startSweep()
        "Light Trails" -> startTrails()
        "Time Lapse" -> startTimeLapse()
        in ENGINE_MODES -> startClip()
      }
    } catch (e: Exception) {
      frames?.clearAnalyzer()
      gyro(false)
      clearControls()
      guide.sweep = null
      session = null
      return promise.reject(LookFailedException("The camera could not start this mode: ${e.message}", e))
    }
    keepScreenOn = mode !in ENGINE_MODES || values.awake
    promise.resolve(null)
  }

  fun stop(promise: Promise) {
    keepScreenOn = false
    videoReady?.let {
      videoReady = null
      return promise.resolve(it)
    }
    videoProblem?.let {
      videoProblem = null
      return promise.reject(LookFailedException("The video could not be saved: ${it.message}", it))
    }
    if (clip != null || ending) {
      videoDone = promise
      endClip()
      return
    }
    recording?.let {
      videoDone = promise
      it.stop()
      recording = null
      return
    }
    val s = session ?: return promise.reject(LookFailedException("Nothing was recorded"))
    session = null
    frames?.clearAnalyzer()
    gyro(false)
    clearControls()
    // On the same thread as the frames, so the last one is finished first.
    work.execute {
      val result = runCatching { s.finish() }
      main.execute {
        guide.sweep = null
        guide.picture = null
        result.fold({ promise.resolve(it) }, { promise.reject(it as? LookFailedException ?: LookFailedException(it.message ?: "Could not save", it)) })
      }
    }
  }

  private var turned = 0.0
  private var lastTurn = 0L
  private var turnSpeed = 0.0
  private val turnReader = object : SensorEventListener {
    override fun onSensorChanged(e: SensorEvent) {
      // Turning an upright phone to the right is negative around its long side.
      if (lastTurn != 0L) synchronized(this) { turned -= e.values[1] * (e.timestamp - lastTurn) / 1e9 }
      turnSpeed = Math.toDegrees(hypot(e.values[0].toDouble(), e.values[1].toDouble()))
      lastTurn = e.timestamp
    }

    override fun onAccuracyChanged(s: Sensor?, a: Int) = Unit
  }

  private fun gyro(on: Boolean) {
    val sensors = context.getSystemService(Context.SENSOR_SERVICE) as SensorManager
    sensors.unregisterListener(turnReader)
    if (!on) return
    turned = 0.0
    lastTurn = 0
    turnSpeed = 0.0
    sensors.getDefaultSensor(Sensor.TYPE_GYROSCOPE)?.let { sensors.registerListener(turnReader, it, SensorManager.SENSOR_DELAY_GAME) }
  }

  private fun startSweep() {
    // One brightness and one white for the whole sweep, or the joins would show.
    send {
      setCaptureRequestOption(CaptureRequest.CONTROL_AE_LOCK, true)
      setCaptureRequestOption(CaptureRequest.CONTROL_AWB_LOCK, true)
    }
    val lens = read(CameraCharacteristics.LENS_INFO_AVAILABLE_FOCAL_LENGTHS)?.firstOrNull() ?: 4f
    val chip = read(CameraCharacteristics.SENSOR_INFO_PHYSICAL_SIZE)?.width ?: 5.2f
    gyro(true)
    var sweep: Panorama? = null
    val strip = Bitmap.createBitmap(1600, 160, Bitmap.Config.ARGB_8888)
    val canvas = android.graphics.Canvas(strip)
    var hint = ""
    guide.sweep = GuideView.Sweep(strip, 0.46f, 0.54f, 1, 0f)
    session = object : Session {
      override fun finish() = (sweep ?: throw LookFailedException("The camera gave no pictures")).let { s ->
        val picture = s.finish()
        Pictures.save(context, picture, quality).also { picture.release() }
      }

      override fun cancel() {
        sweep?.release()
      }
    }
    watch { image ->
      val frame = wrap(image)
      val s = sweep ?: Panorama(frame.cols(), frame.rows(), lens / chip * maxOf(frame.cols(), frame.rows()).toDouble()).also { sweep = it }
      if (s.isFull) return@watch
      val now = synchronized(turnReader) { turned }
      val kept = s.add(frame, now)
      if (kept != null) {
        synchronized(turnReader) { turned -= now }
        // The strip starts in the middle until the direction is known, then runs from one side to the other.
        val w = strip.width * 0.08f
        val at = if (s.count == 1) strip.width * 0.46f else if (s.direction > 0) (s.progress * (strip.width - w)).toFloat() else (strip.width - w - s.progress * (strip.width - w)).toFloat()
        if (s.count == 2) {
          val first = Bitmap.createBitmap(strip, (strip.width * 0.46f).toInt(), 0, w.toInt(), strip.height)
          strip.eraseColor(Color.TRANSPARENT)
          canvas.drawBitmap(first, if (s.direction > 0) 0f else strip.width - w, 0f, null)
        }
        val small = Mat()
        Imgproc.resize(kept, small, org.opencv.core.Size(w.toDouble(), strip.height.toDouble()), 0.0, 0.0, Imgproc.INTER_AREA)
        Imgproc.cvtColor(small, small, Imgproc.COLOR_BGR2RGBA)
        val piece = Bitmap.createBitmap(small.cols(), small.rows(), Bitmap.Config.ARGB_8888)
        Utils.matToBitmap(small, piece)
        small.release()
        canvas.drawBitmap(piece, at, 0f, null)
      }
      val end = (0.08 + s.progress * 0.92).toFloat()
      val shown = when {
        s.count < 2 -> GuideView.Sweep(strip, 0.46f, 0.54f, 1, s.drift.toFloat())
        s.direction > 0 -> GuideView.Sweep(strip, 0f, end, 1, s.drift.toFloat())
        else -> GuideView.Sweep(strip, 1 - end, 1f, -1, s.drift.toFloat())
      }
      val message = when {
        turnSpeed > 45 -> "Slower"
        s.drift > 0.08 -> "Point a little higher"
        s.drift < -0.08 -> "Point a little lower"
        s.count < 2 -> "Turn slowly to the left or right"
        else -> "Keep going"
      }
      main.execute {
        if (session == null) return@execute
        guide.sweep = shown
        if (message != hint) onStudio(mapOf("kind" to "hint", "message" to message))
        hint = message
        if (s.isFull) onStudio(mapOf("kind" to "full"))
      }
    }
  }

  private fun startTrails() {
    // Long frames close to each other, so a moving light draws a line and not a row of dots.
    val amount = exposure.coerceAtLeast(1_000_000L).toDouble() * iso.coerceAtLeast(50)
    val lowest = isoRange?.lower ?: 100
    val time = (amount * 0.6 / lowest).toLong().coerceIn(100_000L, 400_000_000L)
    send {
      byHand(time, (amount * 0.6 / time).toInt().coerceAtLeast(lowest))
      setCaptureRequestOption(CaptureRequest.CONTROL_AWB_LOCK, true)
    }
    val since = System.nanoTime()
    var sum: Mat? = null
    session = object : Session {
      override fun finish(): String {
        val picture = sum ?: throw LookFailedException("Too short. Let the lights move for a few seconds.")
        val part = picture.submat(Pictures.centre(picture.cols(), picture.rows(), shape)).clone()
        if (front) Core.flip(part, part, 1)
        Imgproc.cvtColor(part, part, Imgproc.COLOR_RGBA2BGR)
        return Pictures.save(context, part, quality).also {
          part.release()
          picture.release()
        }
      }

      override fun cancel() {
        sum?.release()
      }
    }
    watch { image ->
      val waited = System.nanoTime() - since
      if (abs(exposure - time) > time / 5 && waited < 2_000_000_000 || waited < 300_000_000) return@watch
      val frame = wrap(image)
      val all = sum
      if (all == null) sum = frame.clone() else Core.max(all, frame, all)
      val small = Mat()
      Imgproc.resize(sum!!, small, org.opencv.core.Size(), 0.5, 0.5, Imgproc.INTER_AREA)
      val shown = Bitmap.createBitmap(small.cols(), small.rows(), Bitmap.Config.ARGB_8888)
      Utils.matToBitmap(small, shown)
      small.release()
      main.execute { if (session != null) guide.picture = shown }
    }
  }

  private fun startTimeLapse() {
    val file = Pictures.newFile(context, "mp4")
    var clip: TimeLapse? = null
    var next = 0L
    val gap = speed * 1_000_000_000L / TimeLapse.FPS
    session = object : Session {
      override fun finish(): String {
        if (clip?.finish() != true) throw LookFailedException("Too short. Record a little longer.")
        return Uri.fromFile(file).toString()
      }

      override fun cancel() {
        runCatching { clip?.finish() }
        file.delete()
      }
    }
    watch { image ->
      val now = image.imageInfo.timestamp
      if (now < next) return@watch
      // Counted from the plan and not from this frame, so small delays do not add up.
      next = if (next == 0L || now - next > gap) now + gap else next + gap
      val c = clip ?: TimeLapse(file, image).also { clip = it }
      c.add(image)
      val length = c.frames.toDouble() / TimeLapse.FPS
      main.execute { if (session != null) onStudio(mapOf("kind" to "length", "value" to length)) }
    }
  }

  private var videoDone: Promise? = null
  /** A clip that ended by itself, for example because the app went to the background. */
  private var videoReady: String? = null
  private var videoProblem: Throwable? = null
  /** The clip is being closed but is not complete yet. */
  private var ending = false

  companion object {
    /** These run on the video engine. */
    private val ENGINE_MODES = setOf("Video", "Vlog", "Video Portrait", "Image Background", "Dual Video")
    private val PHOTO_MODES = setOf("Photo", "Pro", "Macro", "Portrait", "Documents")
    /** Automatic shutter in Pro never gets slower than this, so photos from the hand stay sharp. */
    private const val LONGEST_AUTO = 66_000_000L
  }
}
