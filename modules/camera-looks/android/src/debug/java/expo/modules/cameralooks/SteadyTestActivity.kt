package expo.modules.cameralooks

import android.annotation.SuppressLint
import android.app.Activity
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.SurfaceTexture
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.hardware.camera2.CameraCaptureSession
import android.hardware.camera2.CameraDevice
import android.hardware.camera2.CameraManager
import android.hardware.camera2.CaptureRequest
import android.hardware.camera2.CaptureResult
import android.hardware.camera2.TotalCaptureResult
import android.hardware.camera2.params.OutputConfiguration
import android.hardware.camera2.params.SessionConfiguration
import android.media.ImageReader
import android.os.Bundle
import android.os.Handler
import android.os.HandlerThread
import android.os.Looper
import android.os.SystemClock
import android.util.Log
import android.util.Range
import android.util.Size
import android.view.Gravity
import android.view.Surface
import android.view.TextureView
import android.view.WindowManager
import android.widget.FrameLayout
import android.widget.TextView
import java.io.File
import java.util.concurrent.Executor
import org.opencv.android.OpenCVLoader
import org.opencv.android.Utils
import org.opencv.calib3d.Calib3d
import org.opencv.core.Core
import org.opencv.core.Mat
import org.opencv.core.MatOfByte
import org.opencv.core.MatOfFloat
import org.opencv.core.MatOfPoint
import org.opencv.core.MatOfPoint2f
import org.opencv.imgproc.Imgproc
import org.opencv.video.Video

/**
 * Debug builds only. Measures what video stabilization needs (docs/stabilization-plan.md, stage 0). Flash stays off.
 *
 * Part "shake": the back camera runs once plain and once with each of the maker's stabilization keys. For every frame
 * it writes how far the picture moved, and next to it what the gyroscope felt. With working stabilization the picture
 * moves less than the gyroscope says. Hold the phone as if filming and shake it a little.
 * Part "load": records through the real engine with 1080p and 4K input, and counts the frames that got lost.
 *
 * Part "own": our own stabilization in the real engine, off, Standard and Cinematic, measured the same way.
 *
 * adb shell am start -n com.creatorcamera.app/expo.modules.cameralooks.SteadyTestActivity --es part shake [--ez tap true]
 */
@SuppressLint("MissingPermission")
class SteadyTestActivity : Activity() {
  private val main = Handler(Looper.getMainLooper())
  private val thread = HandlerThread("steady-test").apply { start() }
  private val back = Handler(thread.looper)
  private val executor = Executor { back.post(it) }
  private lateinit var view: TextureView
  private lateinit var text: TextView
  private lateinit var folder: File
  private var device: CameraDevice? = null
  private var session: CameraCaptureSession? = null
  private var engine: VideoEngine? = null
  private var gone = false

  /** The maker's keys to try, by name. */
  private class Try(val name: String, val keys: Map<String, Int>, val android: Boolean = false, val big: Boolean = false)
  private val all = listOf(
    Try("plain", emptyMap()),
    Try("eismode", mapOf(EIS to 1)),
    Try("previeweis", mapOf(PREVIEW_EIS to 1)),
    Try("eis-both", mapOf(EIS to 1, PREVIEW_EIS to 1, RECORD_STATE to 1)),
    Try("zoomeis", mapOf(ZOOM_EIS to 1)),
    Try("antivideo", mapOf(ANTI to 1)),
    Try("android", emptyMap(), android = true),
    Try("plain2", emptyMap()),
    Try("plain4k", emptyMap(), big = true),
    Try("antivideo4k", mapOf(ANTI to 1), big = true),
  )

  /** All of them, or the ones named with --es only plain,previeweis,plain (a name may come twice). */
  private val tries by lazy {
    val names = intent.getStringExtra("only")?.split(',') ?: return@lazy all
    names.mapIndexedNotNull { i, name -> all.find { it.name == name }?.let { Try("${i + 1}-$name", it.keys, it.android, it.big) } }
  }

  override fun onCreate(state: Bundle?) {
    super.onCreate(state)
    window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    OpenCVLoader.initLocal()
    folder = File(getExternalFilesDir(null), "steady").apply { mkdirs() }
    view = TextureView(this)
    text = TextView(this).apply {
      textSize = 22f
      setTextColor(Color.WHITE)
      setBackgroundColor(0xAA000000.toInt())
      setPadding(40, 120, 40, 40)
      gravity = Gravity.CENTER
    }
    val width = resources.displayMetrics.widthPixels
    setContentView(FrameLayout(this).apply {
      setBackgroundColor(Color.BLACK)
      addView(view, FrameLayout.LayoutParams(width, width * 16 / 9, Gravity.CENTER))
      addView(text, FrameLayout.LayoutParams(-1, -2, Gravity.TOP))
    })
    val go = {
      when (intent.getStringExtra("part")) {
        "load" -> load(0)
        "own" -> own(0)
        else -> shake(0)
      }
    }
    if (intent.getBooleanExtra("tap", false)) {
      text.text = "Tap to start.\nThen point at your computer screen from about 1 metre, and keep it in view.\nMake small, slow hand shakes until it says Done (about 1 minute)."
      text.setOnClickListener { text.setOnClickListener(null); go() }
    } else main.postDelayed({ go() }, 2500) // the app behind lets go of the camera first
  }

  // ---------------------------------------------------------------- shake

  private fun shake(index: Int) {
    if (gone) return
    val t = tries.getOrNull(index) ?: return done()
    val seconds = intent.getIntExtra("seconds", 8)
    text.text = "Shake gently: ${index + 1} of ${tries.size}"
    val frames = StringBuilder("time,dx,dy,sure,arrived,roll,grow\n")
    val gyro = StringBuilder("time,x,y,z,arrived\n")
    val results = StringBuilder("time,exposure,skew,crop,stab\n")
    val surface = view.surfaceTexture ?: return run { main.postDelayed({ shake(index) }, 300) }
    if (t.big) surface.setDefaultBufferSize(3840, 2160) else surface.setDefaultBufferSize(1920, 1080)
    val target = Surface(surface)
    val picture = Bitmap.createBitmap(W, H, Bitmap.Config.ARGB_8888)
    var last: Mat? = null
    var measuring = false
    view.surfaceTextureListener = object : TextureView.SurfaceTextureListener {
      override fun onSurfaceTextureUpdated(s: SurfaceTexture) {
        if (!measuring) return
        val arrived = SystemClock.elapsedRealtimeNanos()
        val time = s.timestamp
        view.getBitmap(picture)
        val rgba = Mat()
        Utils.bitmapToMat(picture, rgba)
        val gray = Mat()
        Imgproc.cvtColor(rgba, gray, Imgproc.COLOR_RGBA2GRAY)
        rgba.release()
        last?.let {
          val m = movement(it, gray)
          frames.append("$time,${m[0]},${m[1]},${m[2]},$arrived,${m[3]},${m[4]}\n")
          it.release()
        }
        last = gray
      }
      override fun onSurfaceTextureAvailable(s: SurfaceTexture, w: Int, h: Int) = Unit
      override fun onSurfaceTextureSizeChanged(s: SurfaceTexture, w: Int, h: Int) = Unit
      override fun onSurfaceTextureDestroyed(s: SurfaceTexture) = true
    }
    var speed = 0.0
    var told = 0L
    val listener = object : SensorEventListener {
      override fun onSensorChanged(e: SensorEvent) {
        speed = speed * 0.98 + 0.02 * Math.toDegrees(kotlin.math.hypot(kotlin.math.hypot(e.values[0].toDouble(), e.values[1].toDouble()), e.values[2].toDouble()))
        if (e.timestamp - told > 400_000_000) {
          told = e.timestamp
          val advice = when {
            speed > 30 -> "Too strong. Shake less."
            speed < 5 -> "Shake a little more."
            else -> "Good, keep going."
          }
          main.post { text.text = "${index + 1} of ${tries.size}\n$advice" }
        }
        gyro.append("${e.timestamp},${e.values[0]},${e.values[1]},${e.values[2]},${SystemClock.elapsedRealtimeNanos()}\n")
      }
      override fun onAccuracyChanged(s: Sensor?, a: Int) = Unit
    }
    val sensors = getSystemService(SENSOR_SERVICE) as SensorManager
    val next: (String) -> Unit = { note ->
      main.post {
        sensors.unregisterListener(listener)
        view.surfaceTextureListener = null
        closeCamera()
        back.post {
          File(folder, "${t.name}-frames.csv").writeText(frames.toString())
          File(folder, "${t.name}-gyro.csv").writeText(gyro.toString())
          File(folder, "${t.name}-results.csv").writeText(results.toString())
          Log.i(TAG, "${t.name}: $note")
          target.release()
        }
        last?.release()
        main.postDelayed({ shake(index + 1) }, 700)
      }
    }
    open(listOf(target), t, { r ->
      results.append("${r.get(CaptureResult.SENSOR_TIMESTAMP)},${r.get(CaptureResult.SENSOR_EXPOSURE_TIME)},${r.get(CaptureResult.SENSOR_ROLLING_SHUTTER_SKEW)},")
      results.append("${r.get(CaptureResult.SCALER_CROP_REGION)?.flattenToString()?.replace(' ', '/')},${r.get(CaptureResult.CONTROL_VIDEO_STABILIZATION_MODE)}\n")
    }) { problem ->
      if (problem != null) return@open next("REFUSED $problem")
      sensors.registerListener(listener, sensors.getDefaultSensor(Sensor.TYPE_GYROSCOPE), 5000, back)
      main.postDelayed({
        measuring = true
        view.getBitmap(540, 960)?.let { still -> back.post { File(folder, "${t.name}.jpg").outputStream().use { still.compress(Bitmap.CompressFormat.JPEG, 90, it) } } }
      }, 1200)
      main.postDelayed({ measuring = false; next("ok") }, 1200 + seconds * 1000L)
    }
  }

  // ---------------------------------------------------------------- our own

  private val margins = listOf(0f, 0.08f, 0.13f, 0f, 0.08f, 0.13f)

  private fun own(index: Int) {
    if (gone) return
    val margin = margins.getOrNull(index) ?: return done()
    val front = intent.getBooleanExtra("front", false)
    val name = "own${index + 1}-${if (margin == 0f) "off" else if (margin < 0.1f) "standard" else "cinematic"}"
    val frames = StringBuilder("time,dx,dy,sure,arrived,roll,grow\n")
    val gyro = StringBuilder("time,x,y,z,arrived\n")
    val gap = SystemClock.elapsedRealtimeNanos() - System.nanoTime()
    val made = VideoEngine(applicationContext).also { engine = it }
    made.setSize(1920, 1080)
    made.steady = margin
    made.onError = { Log.e(TAG, "$name: ENGINE ERROR", it) }
    view.surfaceTexture?.let { made.setScreen(it, view.width, view.height) }
    // The finished pictures come out small and lying on their side, as they do for a live stream.
    val reader = ImageReader.newInstance(H, W, PixelFormat.RGBA_8888, 4)
    val takenAt = java.util.concurrent.ConcurrentHashMap<Long, Long>()
    made.onStreamed = { at, time -> takenAt[at] = time + gap }
    var last: Mat? = null
    var measuring = false
    reader.setOnImageAvailableListener({ r ->
      val image = r.acquireNextImage() ?: return@setOnImageAvailableListener
      val time = takenAt.remove(image.timestamp)
      val plane = image.planes[0]
      val rgba = Mat(W, H, org.opencv.core.CvType.CV_8UC4, plane.buffer, plane.rowStride.toLong())
      val gray = Mat()
      Imgproc.cvtColor(rgba, gray, Imgproc.COLOR_RGBA2GRAY)
      Core.rotate(gray, gray, Core.ROTATE_90_CLOCKWISE)
      rgba.release()
      image.close()
      if (!measuring || time == null) return@setOnImageAvailableListener gray.release()
      last?.let {
        val m = movement(it, gray)
        frames.append("$time,${m[0]},${m[1]},${m[2]},$time,${m[3]},${m[4]}\n")
        it.release()
      }
      last = gray
    }, back)
    val listener = object : SensorEventListener {
      private var speed = 0.0
      private var told = 0L
      override fun onSensorChanged(e: SensorEvent) {
        gyro.append("${e.timestamp},${e.values[0]},${e.values[1]},${e.values[2]},${SystemClock.elapsedRealtimeNanos()}\n")
        speed = speed * 0.98 + 0.02 * Math.toDegrees(kotlin.math.hypot(kotlin.math.hypot(e.values[0].toDouble(), e.values[1].toDouble()), e.values[2].toDouble()))
        if (e.timestamp - told < 400_000_000) return
        told = e.timestamp
        val advice = if (speed > 30) "Too strong. Shake less." else if (speed < 5) "Shake a little more." else "Good, keep going."
        main.post { text.text = "${index + 1} of ${margins.size}\n$advice" }
      }
      override fun onAccuracyChanged(s: Sensor?, a: Int) = Unit
    }
    val sensors = getSystemService(SENSOR_SERVICE) as SensorManager
    val id = if (front) "1" else "0"
    val about = (getSystemService(CAMERA_SERVICE) as CameraManager).getCameraCharacteristics(id)
    made.setLens { about.get(it) }
    StreamOut.pause(false)
    made.stream(reader.surface, H, W, 60)
    made.openSource(Size(2560, 1440), front) { surface ->
      open(listOf(surface), all[0], { made.taken(it) }, id) { problem ->
        if (problem != null) Log.e(TAG, "$name: REFUSED $problem")
        sensors.registerListener(listener, sensors.getDefaultSensor(Sensor.TYPE_GYROSCOPE), 5000, back)
        main.postDelayed({ measuring = true }, 1200)
        main.postDelayed({
          measuring = false
          sensors.unregisterListener(listener)
          closeCamera()
          made.stream(null, 0, 0, 0)
          StreamOut.pause(true)
          made.clearScreen()
          made.release()
          engine = null
          back.post {
            File(folder, "$name-frames.csv").writeText(frames.toString())
            File(folder, "$name-gyro.csv").writeText(gyro.toString())
            Log.i(TAG, "$name: ok")
          }
          main.postDelayed({ reader.close(); own(index + 1) }, 900)
        }, 1200 + intent.getIntExtra("seconds", 8) * 1000L)
      }
    }
  }

  /** How the picture moved between two frames: right, down, how sure (0 to 1), roll in radians, growth. */
  private fun movement(from: Mat, to: Mat): DoubleArray {
    val none = doubleArrayOf(0.0, 0.0, 0.0, 0.0, 1.0)
    val corners = MatOfPoint()
    Imgproc.goodFeaturesToTrack(from, corners, 150, 0.01, 8.0)
    if (corners.rows() < 12) return none.also { corners.release() }
    val a = MatOfPoint2f(*corners.toArray())
    val b = MatOfPoint2f()
    val found = MatOfByte()
    val error = MatOfFloat()
    Video.calcOpticalFlowPyrLK(from, to, a, b, found, error, org.opencv.core.Size(21.0, 21.0), 4)
    val ok = found.toArray()
    val x = a.toArray().filterIndexed { i, _ -> ok[i].toInt() == 1 }
    val y = b.toArray().filterIndexed { i, _ -> ok[i].toInt() == 1 }
    listOf(corners, a, b, found, error).forEach { it.release() }
    if (x.size < 12) return none
    val p = MatOfPoint2f(*x.toTypedArray())
    val q = MatOfPoint2f(*y.toTypedArray())
    val inside = Mat()
    val m = Calib3d.estimateAffinePartial2D(p, q, inside, Calib3d.RANSAC, 1.5)
    val sure = Core.countNonZero(inside).toDouble() / x.size
    val result = if (m.empty()) none else {
      val c = m.get(0, 0)[0]
      val s = m.get(1, 0)[0]
      val cx = W / 2.0
      val cy = H / 2.0
      doubleArrayOf(c * cx - s * cy + m.get(0, 2)[0] - cx, s * cx + c * cy + m.get(1, 2)[0] - cy, sure, kotlin.math.atan2(s, c), kotlin.math.hypot(s, c))
    }
    listOf(p, q, inside, m).forEach { it.release() }
    return result
  }

  // ---------------------------------------------------------------- load

  private val loads by lazy {
    if (steady > 0) listOf(Triple(2560, 1440, 1080), Triple(3840, 2160, 2160))
    else listOf(Triple(1920, 1080, 1080), Triple(3840, 2160, 1080), Triple(3840, 2160, 2160))
  }
  /** --ef steady 0.13 records with our own stabilization. */
  private val steady by lazy { intent.getFloatExtra("steady", 0f) }

  private fun load(index: Int) {
    if (gone) return
    val (w, h, out) = loads.getOrNull(index) ?: return done()
    val name = "camera ${w}x$h to ${out}p"
    text.text = "Load test ${index + 1} of ${loads.size}"
    val made = VideoEngine(applicationContext).also { engine = it }
    made.setSize(out * 16 / 9, out)
    made.onError = { Log.e(TAG, "$name: ENGINE ERROR", it) }
    made.steady = steady
    made.calmLimit = intent.getIntExtra("calm", 1080)
    val about = (getSystemService(CAMERA_SERVICE) as CameraManager).getCameraCharacteristics("0")
    made.setLens { about.get(it) }
    view.surfaceTexture?.let { made.setScreen(it, view.width, view.height) }
    val seconds = intent.getIntExtra("seconds", 15)
    val file = File(folder, "load.mp4").apply { delete() }
    var taken = 0
    var counting = false
    made.openSource(Size(w, h), false) { surface ->
      open(listOf(surface), all[0], { made.taken(it); if (counting) taken++ }) { problem ->
        if (problem != null) {
          Log.e(TAG, "$name: REFUSED $problem")
          main.post { finishLoad(made, index) }
          return@open
        }
        main.postDelayed({
          val clip = ClipWriter(file, out * 16 / 9, out, out, true, 1.3f, 0, false) { result ->
            main.post {
              Log.i(TAG, "$name: $result")
              if (steady == 0f) file.delete() else file.renameTo(File(folder, "steady-$out.mp4"))
              finishLoad(made, index)
            }
          }
          clip.start()
          made.record(clip)
          back.post { counting = true }
          main.postDelayed({
            back.post { counting = false }
            Log.i(TAG, "$name: camera made $taken, file got ${clip.frames} in $seconds s")
            made.endRecord { clip.stop() }
          }, seconds * 1000L)
        }, 1500)
      }
    }
  }

  private fun finishLoad(made: VideoEngine, index: Int) {
    closeCamera()
    made.clearScreen()
    made.release()
    engine = null
    main.postDelayed({ load(index + 1) }, 1500)
  }

  // ---------------------------------------------------------------- camera

  private fun open(targets: List<Surface>, t: Try, onResult: (TotalCaptureResult) -> Unit, id: String = "0", ready: (String?) -> Unit) {
    val manager = getSystemService(CAMERA_SERVICE) as CameraManager
    manager.openCamera(id, executor, object : CameraDevice.StateCallback() {
      override fun onOpened(camera: CameraDevice) {
        device = camera
        try {
          val request = camera.createCaptureRequest(CameraDevice.TEMPLATE_RECORD).apply {
            targets.forEach { addTarget(it) }
            set(CaptureRequest.FLASH_MODE, CaptureRequest.FLASH_MODE_OFF)
            set(CaptureRequest.CONTROL_AE_MODE, CaptureRequest.CONTROL_AE_MODE_ON)
            set(CaptureRequest.CONTROL_AE_TARGET_FPS_RANGE, Range(30, 30))
            for ((key, value) in t.keys) set(CaptureRequest.Key(key, IntArray::class.java), intArrayOf(value))
            if (t.android) set(CaptureRequest.CONTROL_VIDEO_STABILIZATION_MODE, CaptureRequest.CONTROL_VIDEO_STABILIZATION_MODE_ON)
          }.build()
          val config = SessionConfiguration(SessionConfiguration.SESSION_REGULAR, targets.map { OutputConfiguration(it) }, executor, object : CameraCaptureSession.StateCallback() {
            override fun onConfigured(s: CameraCaptureSession) {
              session = s
              try {
                s.setRepeatingRequest(request, object : CameraCaptureSession.CaptureCallback() {
                  override fun onCaptureCompleted(x: CameraCaptureSession, r: CaptureRequest, result: TotalCaptureResult) = onResult(result)
                }, back)
                ready(null)
              } catch (e: Exception) {
                ready("$e")
              }
            }
            override fun onConfigureFailed(s: CameraCaptureSession) = ready("no session")
          })
          config.sessionParameters = request // the maker reads its keys when the session starts
          camera.createCaptureSession(config)
        } catch (e: Exception) {
          ready("$e")
        }
      }
      override fun onDisconnected(camera: CameraDevice) = camera.close()
      override fun onError(camera: CameraDevice, error: Int) {
        Log.e(TAG, "camera error $error")
        camera.close()
      }
    })
  }

  private fun closeCamera() {
    runCatching { session?.close() }
    runCatching { device?.close() }
    session = null
    device = null
  }

  private fun done() {
    Log.i(TAG, "ALL DONE")
    text.text = "Done. Thank you!"
    main.postDelayed({ finish() }, 2500)
  }

  override fun onStop() {
    super.onStop()
    gone = true
    closeCamera()
    finish()
  }

  override fun onDestroy() {
    engine?.release()
    thread.quitSafely()
    super.onDestroy()
  }

  private companion object {
    const val TAG = "SteadyTest"
    const val W = 270
    const val H = 480
    const val EIS = "com.mediatek.eisfeature.eismode"
    const val PREVIEW_EIS = "com.mediatek.eisfeature.previeweis"
    const val RECORD_STATE = "com.mediatek.streamingfeature.recordState"
    const val ZOOM_EIS = "com.transsion.zoomEisMode"
    const val ANTI = "com.transsion.antivideoMode"
  }
}
