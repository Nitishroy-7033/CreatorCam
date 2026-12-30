package expo.modules.cameralooks

import android.annotation.SuppressLint
import android.app.Activity
import android.graphics.ImageFormat
import android.graphics.PixelFormat
import android.graphics.Rect
import android.graphics.YuvImage
import android.hardware.camera2.CameraCaptureSession
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CameraDevice
import android.hardware.camera2.CameraManager
import android.hardware.camera2.CaptureRequest
import android.hardware.camera2.CaptureResult
import android.hardware.camera2.TotalCaptureResult
import android.hardware.camera2.params.OutputConfiguration
import android.hardware.camera2.params.SessionConfiguration
import android.media.Image
import android.media.ImageReader
import android.os.Bundle
import android.os.Handler
import android.os.HandlerThread
import android.util.Log
import android.util.Range
import android.util.Size
import android.view.WindowManager
import android.widget.TextView
import java.io.File
import java.util.concurrent.Executor

/**
 * Debug builds only. Takes the same picture with different noise settings, a few times each, so
 * scripts/quality-report.py can compare noise and detail. The phone must lie still. Flash stays off.
 *
 * adb shell am start -n com.creatorcamera.app/expo.modules.cameralooks.QualityTestActivity --es part photo|video|engine --es id 0|1
 */
@SuppressLint("MissingPermission")
class QualityTestActivity : Activity() {
  private class Try(
    val name: String,
    val keys: Map<String, Int> = emptyMap(),
    val noise: Int? = null,
    val edge: Int? = null,
    val zsl: Boolean = false,
    /** Holds light and white as the screen has them, so the photo cannot choose others. */
    val hold: Boolean = false,
    val template: Int = CameraDevice.TEMPLATE_STILL_CAPTURE,
  )

  private val photos = listOf(
    Try("plain"),
    Try("mfb1", mapOf(MFB to 1)),
    Try("mfb2", mapOf(MFB to 2)),
    Try("mfbauto", mapOf(MFB to 255)),
    Try("mfb1ais", mapOf(MFB to 1, AIS to 1)),
    Try("hdr3", mapOf(HDR to 3)),
    Try("zsl", zsl = true),
    Try("hold", hold = true),
    Try("holdmfb", mapOf(MFB to 255), hold = true),
    Try("asscreen", template = CameraDevice.TEMPLATE_PREVIEW),
    Try("snapshot", template = CameraDevice.TEMPLATE_VIDEO_SNAPSHOT),
    Try("plain2"),
  )
  private val videos = listOf(
    Try("plain"),
    Try("nrhq", noise = 2, edge = 2),
    Try("3dnr", mapOf(NR3D to 1)),
    Try("3dnroff", mapOf(NR3D to 0)),
    Try("ainr", mapOf(AINR to 1)),
    Try("3dnrainr", mapOf(NR3D to 1, AINR to 1)),
    Try("hdr3", mapOf(HDR to 3)),
    Try("plain2"),
  )

  private val thread = HandlerThread("quality-test").apply { start() }
  private val back = Handler(thread.looper)
  private val executor = Executor { back.post(it) }
  private lateinit var folder: File
  private var device: CameraDevice? = null
  private var gone = false
  private var kept: ImageReader? = null // or it is thrown away while the engine still draws into it
  private val video by lazy { intent.getStringExtra("part") == "video" }
  private val id by lazy { intent.getStringExtra("id") ?: "0" }
  private val tries by lazy {
    val list = if (video) videos else photos
    intent.getStringExtra("only")?.split(',')?.mapNotNull { n -> list.find { it.name == n } } ?: list
  }

  override fun onCreate(state: Bundle?) {
    super.onCreate(state)
    window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    setContentView(TextView(this).apply { text = "Quality test. Leave the phone still."; textSize = 22f; setPadding(40, 200, 40, 40) })
    folder = File(getExternalFilesDir(null), "quality").apply { mkdirs() }
    if (intent.getStringExtra("part") == "improve") return improve()
    back.postDelayed({ if (intent.getStringExtra("part") == "engine") engine(0) else run(0) }, 2500) // the app behind lets go of the camera first
  }

  /** Improves every JPEG in the folder quality/in, without the camera. The results go to quality/out. */
  private fun improve() {
    back.post {
      org.opencv.android.OpenCVLoader.initLocal()
      val out = File(folder, "out").apply { mkdirs() }
      File(folder, "in").listFiles().orEmpty().sorted().forEach { file ->
        runCatching {
          val made = File(android.net.Uri.parse(Improve.photo(this, android.net.Uri.fromFile(file).toString(), 100)).path!!)
          made.copyTo(File(out, file.name), overwrite = true)
          made.delete()
        }.onFailure { Log.e(TAG, "${file.name} failed", it) }
      }
      Log.i(TAG, "ALL DONE")
      runOnUiThread { finish() }
    }
  }

  private fun run(index: Int) {
    if (gone) return
    val t = tries.getOrNull(index) ?: return run { Log.i(TAG, "ALL DONE"); runOnUiThread { finish() } }
    val name = "${if (video) "video" else "photo"}$id-$index-${t.name}"
    val manager = getSystemService(CAMERA_SERVICE) as CameraManager
    val map = manager.getCameraCharacteristics(id).get(CameraCharacteristics.SCALER_STREAM_CONFIGURATION_MAP)!!
    val size = if (video) Size(2560, 1440) else map.getOutputSizes(ImageFormat.JPEG).maxByOrNull { it.width.toLong() * it.height }!!
    val big = ImageReader.newInstance(size.width, size.height, if (video) ImageFormat.YUV_420_888 else ImageFormat.JPEG, 3)
    val small = ImageReader.newInstance(1280, 960, ImageFormat.YUV_420_888, 3)
    // The screen's picture just before each photo, to compare the colours with.
    var screenAs: String? = null
    small.setOnImageAvailableListener({ r ->
      runCatching {
        r.acquireLatestImage()?.use { image ->
          screenAs?.let { File(folder, it).outputStream().use { out -> YuvImage(nv21(image), ImageFormat.NV21, image.width, image.height, null).compressToJpeg(Rect(0, 0, image.width, image.height), 95, out) } }
          screenAs = null
        }
      }
    }, back)
    var over = false
    fun next(note: String) {
      if (over) return
      over = true
      Log.i(TAG, "$name: $note")
      back.removeCallbacksAndMessages(null)
      runCatching { device?.close() }
      device = null
      back.postDelayed({ big.close(); small.close(); run(index + 1) }, 600)
    }
    back.postDelayed({ next("TOO SLOW") }, 15000)

    var saved = 0
    var frames = 0
    var session: CameraCaptureSession? = null
    var asked = 0L
    var shoot = {}
    big.setOnImageAvailableListener({ r ->
      val image = r.acquireNextImage() ?: return@setOnImageAvailableListener
      image.use {
        if (video) {
          // 45 frames to settle, then 8 in a row.
          if (frames++ >= 45 && saved < 8) File(folder, "$name-${saved++}.y").writeBytes(luma(it))
          if (saved == 8) next("ok")
        } else {
          val buffer = it.planes[0].buffer
          File(folder, "$name-$saved.jpg").writeBytes(ByteArray(buffer.remaining()).also { b -> buffer.get(b) })
          Log.i(TAG, "$name: ${(System.nanoTime() - asked) / 1_000_000} ms")
          if (++saved == SHOTS) next("ok") else shoot()
        }
      }
    }, back)

    manager.openCamera(id, executor, object : CameraDevice.StateCallback() {
      override fun onOpened(camera: CameraDevice) {
        device = camera
        try {
          val fill = { b: CaptureRequest.Builder ->
            b.set(CaptureRequest.FLASH_MODE, CaptureRequest.FLASH_MODE_OFF)
            b.set(CaptureRequest.CONTROL_AE_MODE, CaptureRequest.CONTROL_AE_MODE_ON)
            if (video) b.set(CaptureRequest.CONTROL_AE_TARGET_FPS_RANGE, Range(30, 30))
            t.noise?.let { b.set(CaptureRequest.NOISE_REDUCTION_MODE, it) }
            t.edge?.let { b.set(CaptureRequest.EDGE_MODE, it) }
            for ((key, value) in t.keys) b.set(CaptureRequest.Key(key, IntArray::class.java), intArrayOf(value))
          }
          val live = camera.createCaptureRequest(if (video) CameraDevice.TEMPLATE_RECORD else CameraDevice.TEMPLATE_PREVIEW).apply {
            addTarget(small.surface)
            if (video) addTarget(big.surface)
            fill(this)
          }.build()
          shoot = {
            asked = System.nanoTime()
            session?.capture(camera.createCaptureRequest(t.template).apply {
              addTarget(big.surface)
              fill(this)
              set(CaptureRequest.JPEG_QUALITY, 100.toByte())
              if (t.hold) {
                set(CaptureRequest.CONTROL_AE_LOCK, true)
                set(CaptureRequest.CONTROL_AWB_LOCK, true)
              }
              if (t.zsl) set(CaptureRequest.CONTROL_ENABLE_ZSL, true)
            }.build(), object : CameraCaptureSession.CaptureCallback() {
              override fun onCaptureCompleted(s: CameraCaptureSession, q: CaptureRequest, r: TotalCaptureResult) = tell(name, r)
            }, back)
          }
          val config = SessionConfiguration(SessionConfiguration.SESSION_REGULAR, listOf(small, big).map { OutputConfiguration(it.surface) }, executor, object : CameraCaptureSession.StateCallback() {
            override fun onConfigured(s: CameraCaptureSession) {
              session = s
              var told = 0
              s.setRepeatingRequest(live, object : CameraCaptureSession.CaptureCallback() {
                override fun onCaptureCompleted(x: CameraCaptureSession, q: CaptureRequest, r: TotalCaptureResult) {
                  if (++told == 45) tell("$name screen", r)
                }
              }, back)
              if (!video) {
                back.postDelayed({ screenAs = "$name-screen.jpeg" }, 1600)
                back.postDelayed({ shoot() }, 1800)
              }
            }
            override fun onConfigureFailed(s: CameraCaptureSession) = next("no session")
          })
          config.sessionParameters = live
          camera.createCaptureSession(config)
        } catch (e: Exception) {
          next("REFUSED $e")
        }
      }
      override fun onDisconnected(camera: CameraDevice) = next("camera taken away")
      override fun onError(camera: CameraDevice, error: Int) = next("camera error $error")
    })
  }

  /** The real video engine with and without its own grain removal: "engine", 8 finished pictures in a row each. */
  private fun engine(index: Int) {
    if (gone) return
    val calms = listOf(false, true, false, true).getOrNull(index) ?: return run { Log.i(TAG, "ALL DONE"); runOnUiThread { finish() } }
    val name = "engine$id-$index-${if (calms) "calm" else "off"}"
    val manager = getSystemService(CAMERA_SERVICE) as CameraManager
    val about = manager.getCameraCharacteristics(id)
    val made = VideoEngine(applicationContext)
    made.setSize(1920, 1080)
    made.calms = calms
    made.steady = intent.getFloatExtra("steady", 0.08f)
    made.onError = { Log.e(TAG, "$name: ENGINE ERROR", it) }
    made.setLens { about.get(it) }
    val reader = ImageReader.newInstance(1920, 1080, PixelFormat.RGBA_8888, 4)
    kept = reader
    var frames = 0
    var saved = 0
    val shots = ArrayList<ByteArray>()
    reader.setOnImageAvailableListener({ r ->
      val image = r.acquireNextImage() ?: return@setOnImageAvailableListener
      image.use {
        if (frames++ < 60 || saved >= 8) return@use
        val plane = it.planes[0]
        val out = ByteArray(1920 * 1080)
        val row = ByteArray(1920 * 4)
        for (y in 0 until 1080) {
          plane.buffer.position(y * plane.rowStride)
          plane.buffer.get(row)
          for (x in 0 until 1920) {
            val i = x * 4
            out[y * 1920 + x] = (((row[i].toInt() and 255) * 54 + (row[i + 1].toInt() and 255) * 183 + (row[i + 2].toInt() and 255) * 19) shr 8).toByte()
          }
        }
        shots += out
        if (++saved < 8) return@use
        shots.forEachIndexed { i, s -> File(folder, "$name-$i.y").writeBytes(s) }
        Log.i(TAG, "$name: ok")
        runCatching { device?.close() }
        device = null
        made.stream(null, 0, 0, 0)
        StreamOut.pause(true)
        made.release()
        back.postDelayed({ reader.close(); engine(index + 1) }, 900)
      }
    }, back)
    StreamOut.pause(false)
    made.stream(reader.surface, 1920, 1080, 60)
    made.openSource(Size(2560, 1440), id == "1") { surface ->
      manager.openCamera(id, executor, object : CameraDevice.StateCallback() {
        override fun onOpened(camera: CameraDevice) {
          device = camera
          val live = camera.createCaptureRequest(CameraDevice.TEMPLATE_RECORD).apply {
            addTarget(surface)
            set(CaptureRequest.FLASH_MODE, CaptureRequest.FLASH_MODE_OFF)
            set(CaptureRequest.CONTROL_AE_TARGET_FPS_RANGE, Range(30, 30))
          }.build()
          camera.createCaptureSession(SessionConfiguration(SessionConfiguration.SESSION_REGULAR, listOf(OutputConfiguration(surface)), executor, object : CameraCaptureSession.StateCallback() {
            override fun onConfigured(s: CameraCaptureSession) {
              s.setRepeatingRequest(live, object : CameraCaptureSession.CaptureCallback() {
                private var told = 0
                override fun onCaptureCompleted(x: CameraCaptureSession, q: CaptureRequest, r: TotalCaptureResult) {
                  made.taken(r)
                  if (++told == 45) tell(name, r)
                }
              }, back)
            }
            override fun onConfigureFailed(s: CameraCaptureSession) = Unit.also { Log.e(TAG, "$name: no session") }
          }))
        }
        override fun onDisconnected(camera: CameraDevice) = camera.close()
        override fun onError(camera: CameraDevice, error: Int) = camera.close().also { Log.e(TAG, "$name: camera error $error") }
      })
    }
  }

  private fun nv21(image: Image): ByteArray {
    val w = image.width
    val h = image.height
    val out = ByteArray(w * h * 3 / 2)
    val (y, u, v) = image.planes
    for (row in 0 until h) for (x in 0 until w) out[row * w + x] = y.buffer.get(row * y.rowStride + x * y.pixelStride)
    var i = w * h
    for (row in 0 until h / 2) for (x in 0 until w / 2) {
      out[i++] = v.buffer.get(row * v.rowStride + x * v.pixelStride)
      out[i++] = u.buffer.get(row * u.rowStride + x * u.pixelStride)
    }
    return out
  }

  private fun tell(name: String, r: TotalCaptureResult) {
    Log.i(TAG, "$name: ${(r.get(CaptureResult.SENSOR_EXPOSURE_TIME) ?: 0) / 1000} us ISO ${r.get(CaptureResult.SENSOR_SENSITIVITY)} boost ${r.get(CaptureResult.CONTROL_POST_RAW_SENSITIVITY_BOOST)} noise ${r.get(CaptureResult.NOISE_REDUCTION_MODE)} edge ${r.get(CaptureResult.EDGE_MODE)} white ${r.get(CaptureResult.COLOR_CORRECTION_GAINS)} tone ${r.get(CaptureResult.TONEMAP_MODE)}")
  }

  private fun luma(image: Image): ByteArray {
    val plane = image.planes[0]
    val out = ByteArray(image.width * image.height)
    for (y in 0 until image.height) {
      plane.buffer.position(y * plane.rowStride)
      plane.buffer.get(out, y * image.width, image.width)
    }
    return out
  }

  override fun onStop() {
    super.onStop()
    gone = true
    runCatching { device?.close() }
  }

  override fun onDestroy() {
    thread.quitSafely()
    super.onDestroy()
  }

  private companion object {
    const val TAG = "QualityTest"
    const val SHOTS = 4
    const val MFB = "com.mediatek.mfnrfeature.mfbmode"
    const val AIS = "com.mediatek.mfnrfeature.aismode"
    const val HDR = "com.mediatek.hdrfeature.hdrMode"
    const val NR3D = "com.mediatek.nrfeature.3dnrmode"
    const val AINR = "com.mediatek.videoainrfeature.videoAinrModes"
  }
}
