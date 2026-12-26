package expo.modules.cameralooks

import android.annotation.SuppressLint
import android.app.Activity
import android.graphics.SurfaceTexture
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.VibrationEffect
import android.os.Vibrator
import android.util.Log
import android.util.Range
import android.util.Size
import android.view.TextureView
import android.view.WindowManager
import android.widget.FrameLayout
import androidx.camera.core.AspectRatio
import androidx.camera.core.Camera
import androidx.camera.core.CameraSelector
import androidx.camera.core.Preview
import androidx.camera.core.resolutionselector.AspectRatioStrategy
import androidx.camera.core.resolutionselector.ResolutionSelector
import androidx.camera.core.resolutionselector.ResolutionStrategy
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.video.ExperimentalPersistentRecording
import androidx.camera.video.FileOutputOptions
import androidx.camera.video.Quality
import androidx.camera.video.QualitySelector
import androidx.camera.video.Recorder
import androidx.camera.video.Recording
import androidx.camera.video.VideoCapture
import androidx.camera.video.VideoRecordEvent
import androidx.camera.view.PreviewView
import androidx.core.content.ContextCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.LifecycleRegistry
import java.io.File

/**
 * Debug builds only. Records one clip while swapping cameras, with recorder A (CameraX) or B (our own engine).
 *
 * adb shell am start -n com.creatorcamera.app/expo.modules.cameralooks.RecorderTestActivity --es kind B --ei swaps 10
 *
 * With `--ez marks true` the light and the vibration motor go on together five times at the start and at the end. Both can be found in the
 * file, so the distance between them shows whether picture and sound drifted apart in between.
 */
@SuppressLint("MissingPermission")
@androidx.annotation.OptIn(ExperimentalPersistentRecording::class)
class RecorderTestActivity : Activity(), LifecycleOwner {
  override val lifecycle = LifecycleRegistry(this)
  private val main = Handler(Looper.getMainLooper())
  private val executor by lazy { ContextCompat.getMainExecutor(this) }
  private lateinit var provider: ProcessCameraProvider
  private var camera: Camera? = null
  private var front = false

  private var engine: VideoEngine? = null
  private var writer: ClipWriter? = null
  private var recording: Recording? = null
  private var preview: Preview? = null
  private var capture: VideoCapture<Recorder>? = null

  override fun onCreate(state: Bundle?) {
    super.onCreate(state)
    window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    lifecycle.currentState = Lifecycle.State.RESUMED
    val own = intent.getStringExtra("kind") != "A"
    val swaps = intent.getIntExtra("swaps", 10)
    val hold = intent.getIntExtra("seconds", 0)
    val tall = intent.getIntExtra("size", 1080)
    val file = File(getExternalFilesDir(null), "test-${if (own) "B" else "A"}.mp4").apply { delete() }
    val frame = FrameLayout(this)
    setContentView(frame)
    val future = ProcessCameraProvider.getInstance(this)
    future.addListener({
      provider = future.get()
      if (own) prepareOwn(frame, tall) else prepareCameraX(frame, tall)
      bind()
      main.postDelayed({
        if (own) startOwn(file, tall) else startCameraX(file)
        run(swaps, hold)
      }, 2500)
    }, executor)
  }

  private fun run(swaps: Int, hold: Int) {
    var at = 1500L
    fun later(wait: Long, block: () -> Unit) { main.postDelayed(block, at); at += wait }
    fun marks() = repeat(5) {
      later(300) { mark(true) }
      later(900) { mark(false) }
    }
    marks()
    repeat(swaps) { later(1500) { front = !front; Log.i(TAG, "swap front=$front"); bind() } }
    if (swaps % 2 == 1) later(1500) { front = false; bind() }
    at += hold * 1000L + 1000
    marks()
    later(0) { stop() }
  }

  /** Off unless asked for with `--ez marks true`, so a normal test never fires the light. */
  private fun mark(on: Boolean) {
    if (!intent.getBooleanExtra("marks", false)) return
    camera?.cameraControl?.enableTorch(on)
    if (on) (getSystemService(VIBRATOR_SERVICE) as Vibrator).vibrate(VibrationEffect.createOneShot(250, 255))
  }

  private fun bind() {
    provider.unbindAll()
    val selector = if (front) CameraSelector.DEFAULT_FRONT_CAMERA else CameraSelector.DEFAULT_BACK_CAMERA
    engine?.nextIsFront = front
    camera = provider.bindToLifecycle(this, selector, *listOfNotNull(preview, capture).toTypedArray())
  }

  private fun prepareOwn(frame: FrameLayout, tall: Int) {
    val engine = VideoEngine(applicationContext).also { engine = it }
    engine.setSize(tall * 16 / 9, tall)
    engine.onError = { Log.e(TAG, "ENGINE ERROR", it) }
    frame.addView(TextureView(this).apply {
      surfaceTextureListener = object : TextureView.SurfaceTextureListener {
        override fun onSurfaceTextureAvailable(s: SurfaceTexture, w: Int, h: Int) = engine.setScreen(s, w, h)
        override fun onSurfaceTextureSizeChanged(s: SurfaceTexture, w: Int, h: Int) = engine.setScreen(s, w, h)
        override fun onSurfaceTextureUpdated(s: SurfaceTexture) = Unit
        override fun onSurfaceTextureDestroyed(s: SurfaceTexture): Boolean { engine.clearScreen(); return true }
      }
    })
    preview = Preview.Builder()
      .setTargetFrameRate(Range(30, 30))
      .setResolutionSelector(
        ResolutionSelector.Builder()
          .setAspectRatioStrategy(AspectRatioStrategy(AspectRatio.RATIO_16_9, AspectRatioStrategy.FALLBACK_RULE_AUTO))
          .setResolutionStrategy(ResolutionStrategy(Size(tall * 16 / 9, tall), ResolutionStrategy.FALLBACK_RULE_CLOSEST_LOWER_THEN_HIGHER))
          .build()
      ).build().also { it.setSurfaceProvider(engine.executor, engine) }
  }

  private fun startOwn(file: File, tall: Int) {
    val clip = ClipWriter(file, tall * 16 / 9, tall, tall, true, 1f, 0, true) { Log.i(TAG, "DONE $it"); main.post { finish() } }
    writer = clip
    clip.start()
    engine!!.record(clip)
  }

  private fun prepareCameraX(frame: FrameLayout, tall: Int) {
    val view = PreviewView(this).apply { implementationMode = PreviewView.ImplementationMode.COMPATIBLE }
    frame.addView(view)
    preview = Preview.Builder().build().also { it.surfaceProvider = view.surfaceProvider }
    val quality = if (tall >= 2160) Quality.UHD else Quality.FHD
    capture = VideoCapture.withOutput(Recorder.Builder().setQualitySelector(QualitySelector.from(quality)).build())
  }

  private fun startCameraX(file: File) {
    recording = capture!!.output.prepareRecording(this, FileOutputOptions.Builder(file).build())
      .withAudioEnabled().asPersistentRecording().start(executor) {
        if (it is VideoRecordEvent.Finalize) {
          Log.i(TAG, "DONE error=${it.error} ${it.cause}")
          finish()
        }
      }
  }

  private fun stop() {
    recording?.stop()
    writer?.let { clip -> engine!!.endRecord { clip.stop() } }
  }

  override fun onDestroy() {
    lifecycle.currentState = Lifecycle.State.DESTROYED
    engine?.release()
    super.onDestroy()
  }

  private companion object { const val TAG = "RecorderTest" }
}
