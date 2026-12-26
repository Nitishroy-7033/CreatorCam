package expo.modules.cameralooks

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.ImageFormat
import android.hardware.camera2.CameraCaptureSession
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CameraDevice
import android.hardware.camera2.CameraManager
import android.hardware.camera2.CaptureRequest
import android.hardware.camera2.TotalCaptureResult
import android.hardware.camera2.params.OutputConfiguration
import android.hardware.camera2.params.SessionConfiguration
import android.media.ImageReader
import android.os.Handler
import android.os.HandlerThread
import android.util.Size
import java.io.File
import java.util.concurrent.Executor

/**
 * EXPERIMENTAL: full-sensor (50MP) photos on MediaTek phones made by Transsion (TECNO, Infinix, itel).
 *
 * These phones hide the full size from the normal Android size list. The maker's own camera app finds it in a private
 * list (com.transsion.availableHDStreamConfigurations) and turns it on with a private switch
 * (com.mediatek.control.capture.remosaicenable). CameraX can only use listed sizes, so one photo at this size needs
 * a short Camera2 session of its own: the caller stops CameraX first and starts it again afterwards.
 */
object HdPhoto {
  private const val SIZES_KEY = "com.transsion.availableHDStreamConfigurations"
  private const val REMOSAIC_KEY = "com.mediatek.control.capture.remosaicenable"
  private const val TIMEOUT_MS = 8000L

  /** The back or front camera's id and its hidden full size, or null when the phone has none. */
  fun find(context: Context, front: Boolean): Pair<String, Size>? = runCatching {
    if (android.os.Build.VERSION.SDK_INT < 29) return null // keys by name need Android 10
    val manager = context.getSystemService(Context.CAMERA_SERVICE) as CameraManager
    val facing = if (front) CameraCharacteristics.LENS_FACING_FRONT else CameraCharacteristics.LENS_FACING_BACK
    val id = manager.cameraIdList.firstOrNull { manager.getCameraCharacteristics(it).get(CameraCharacteristics.LENS_FACING) == facing }
      ?: return null
    val info = manager.getCameraCharacteristics(id)
    // Vendor keys are not in `info.keys` for normal apps, so the key is asked for by name.
    val read = runCatching { info.get(CameraCharacteristics.Key(SIZES_KEY, IntArray::class.java)) }
    android.util.Log.i("HdPhoto", "camera $id hidden sizes: ${read.getOrNull()?.toList()} ${read.exceptionOrNull()?.message ?: ""}")
    val values = read.getOrNull() ?: return null
    // Groups of four: format, width, height, direction (0 = output). The HAL writes JPEG as 33 (BLOB), not 256.
    val biggest = values.toList().chunked(4)
      .filter { it.size == 4 && (it[0] == 33 || it[0] == ImageFormat.JPEG) && it[3] == 0 }
      .maxByOrNull { it[1].toLong() * it[2] } ?: return null
    val normalMax = info.get(CameraCharacteristics.SCALER_STREAM_CONFIGURATION_MAP)
      ?.getOutputSizes(ImageFormat.JPEG)?.maxOfOrNull { it.width.toLong() * it.height } ?: 0L
    // Only worth it when it really is bigger than what the camera shows to every app.
    if (biggest[1].toLong() * biggest[2] <= normalMax) null else id to Size(biggest[1], biggest[2])
  }.getOrNull()

  /** Takes one JPEG at `size` into `file`. `turn` is how far the phone is turned (0, 90, 180, 270). */
  @SuppressLint("MissingPermission") // the camera page only opens once the camera is allowed
  fun take(context: Context, id: String, size: Size, quality: Int, turn: Int, file: File, done: (Result<File>) -> Unit) {
    val manager = context.getSystemService(Context.CAMERA_SERVICE) as CameraManager
    val info = manager.getCameraCharacteristics(id)
    val thread = HandlerThread("HdPhoto").apply { start() }
    val handler = Handler(thread.looper)
    val executor = Executor { handler.post(it) }
    val reader = ImageReader.newInstance(size.width, size.height, ImageFormat.JPEG, 1)
    // A small picture stream only for measuring light: the camera sets exposure on it before the big shot.
    val meter = ImageReader.newInstance(640, 480, ImageFormat.YUV_420_888, 2)
    var device: CameraDevice? = null
    var finished = false

    fun finish(result: Result<File>) {
      if (finished) return
      finished = true
      handler.removeCallbacksAndMessages(null)
      runCatching { device?.close() }
      runCatching { reader.close() }
      runCatching { meter.close() }
      // Later, so the camera's last callbacks still find the thread alive.
      handler.postDelayed({ thread.quitSafely() }, 1000)
      done(result)
    }
    handler.postDelayed({ finish(Result.failure(LookFailedException("The 50MP photo took too long. Try the normal size."))) }, TIMEOUT_MS)

    meter.setOnImageAvailableListener({ r -> runCatching { r.acquireLatestImage()?.close() } }, handler)
    reader.setOnImageAvailableListener({ r ->
      val result = runCatching {
        r.acquireNextImage().use { image ->
          val buffer = image.planes[0].buffer
          val bytes = ByteArray(buffer.remaining()).also { buffer.get(it) }
          file.writeBytes(bytes)
        }
        file
      }
      finish(result)
    }, handler)

    val remosaic = CaptureRequest.Key(REMOSAIC_KEY, IntArray::class.java)

    fun shoot(camera: CameraDevice, s: CameraCaptureSession) {
      val request = camera.createCaptureRequest(CameraDevice.TEMPLATE_STILL_CAPTURE).apply {
        addTarget(reader.surface)
        set(CaptureRequest.JPEG_QUALITY, quality.coerceIn(1, 100).toByte())
        set(CaptureRequest.FLASH_MODE, CaptureRequest.FLASH_MODE_OFF)
        set(CaptureRequest.JPEG_ORIENTATION, orientation(info, turn))
        set(remosaic, intArrayOf(1))
      }.build()
      s.capture(request, null, handler)
    }

    /** Runs the small stream until exposure settles (or about 1.5 s), then takes the big photo. */
    fun meterThenShoot(camera: CameraDevice, s: CameraCaptureSession) {
      val since = System.currentTimeMillis()
      var frames = 0
      var shot = false
      val settle = camera.createCaptureRequest(CameraDevice.TEMPLATE_PREVIEW).apply {
        addTarget(meter.surface)
        set(CaptureRequest.CONTROL_MODE, CaptureRequest.CONTROL_MODE_AUTO)
        set(CaptureRequest.CONTROL_AE_MODE, CaptureRequest.CONTROL_AE_MODE_ON)
        set(CaptureRequest.FLASH_MODE, CaptureRequest.FLASH_MODE_OFF)
        set(remosaic, intArrayOf(1))
      }.build()
      s.setRepeatingRequest(settle, object : CameraCaptureSession.CaptureCallback() {
        override fun onCaptureCompleted(x: CameraCaptureSession, r: CaptureRequest, t: TotalCaptureResult) {
          if (shot || finished) return
          frames++
          val ae = t.get(android.hardware.camera2.CaptureResult.CONTROL_AE_STATE)
          val settled = ae == null || ae == android.hardware.camera2.CaptureResult.CONTROL_AE_STATE_CONVERGED ||
            ae == android.hardware.camera2.CaptureResult.CONTROL_AE_STATE_FLASH_REQUIRED ||
            ae == android.hardware.camera2.CaptureResult.CONTROL_AE_STATE_LOCKED
          // A few frames first: the very first ones can report "settled" before metering starts.
          if ((settled && frames >= 4) || System.currentTimeMillis() - since > 1500) {
            shot = true
            runCatching { s.stopRepeating() }
            try {
              shoot(camera, s)
            } catch (e: Exception) {
              finish(Result.failure(LookFailedException("The 50MP photo failed: ${e.message}", e)))
            }
          }
        }
      }, handler)
    }

    fun open(camera: CameraDevice, withMeter: Boolean) {
      val outputs = listOfNotNull(OutputConfiguration(reader.surface), if (withMeter) OutputConfiguration(meter.surface) else null)
      val config = SessionConfiguration(SessionConfiguration.SESSION_REGULAR, outputs, executor, object : CameraCaptureSession.StateCallback() {
        override fun onConfigured(s: CameraCaptureSession) {
          try {
            if (withMeter) meterThenShoot(camera, s) else shoot(camera, s)
          } catch (e: Exception) {
            finish(Result.failure(LookFailedException("The 50MP photo failed: ${e.message}", e)))
          }
        }

        override fun onConfigureFailed(s: CameraCaptureSession) {
          // Some phones allow only the big stream: take it without metering then.
          if (withMeter) open(camera, false) else finish(Result.failure(LookFailedException("This phone did not allow the 50MP size")))
        }
      })
      camera.createCaptureSession(config)
    }

    val callback = object : CameraDevice.StateCallback() {
      override fun onOpened(camera: CameraDevice) {
        device = camera
        try {
          open(camera, true)
        } catch (e: Exception) {
          finish(Result.failure(LookFailedException("The 50MP photo failed: ${e.message}", e)))
        }
      }

      override fun onDisconnected(camera: CameraDevice) {
        finish(Result.failure(LookFailedException("The camera closed during the 50MP photo")))
      }

      override fun onError(camera: CameraDevice, error: Int) {
        finish(Result.failure(LookFailedException("The camera failed during the 50MP photo (error $error)")))
      }
    }
    try {
      manager.openCamera(id, executor, callback)
    } catch (e: Exception) {
      finish(Result.failure(LookFailedException("The camera could not open for the 50MP photo: ${e.message}", e)))
    }
  }

  private fun orientation(info: CameraCharacteristics, turn: Int): Int {
    val sensor = info.get(CameraCharacteristics.SENSOR_ORIENTATION) ?: 90
    val front = info.get(CameraCharacteristics.LENS_FACING) == CameraCharacteristics.LENS_FACING_FRONT
    return if (front) (sensor - turn + 360) % 360 else (sensor + turn) % 360
  }
}
