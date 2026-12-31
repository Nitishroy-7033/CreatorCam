package expo.modules.cameralooks

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.BitmapFactory
import android.graphics.ImageFormat
import android.hardware.camera2.CameraCaptureSession
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CameraDevice
import android.hardware.camera2.CameraManager
import android.hardware.camera2.CameraMetadata
import android.hardware.camera2.CaptureRequest
import android.hardware.camera2.CaptureResult
import android.hardware.camera2.TotalCaptureResult
import android.hardware.camera2.params.OutputConfiguration
import android.hardware.camera2.params.SessionConfiguration
import android.hardware.camera2.params.StreamConfigurationMap
import android.media.ImageReader
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.util.Log
import android.util.Size
import java.io.File
import java.io.FileOutputStream
import java.util.concurrent.Executor
import kotlin.math.abs

/**
 * Photos at the full size of the sensor: 48, 50, 64, 108, 200MP, whatever the phone has.
 *
 * Most phones keep the full size out of the normal size list. There are three places to find it, see `find`. CameraX
 * can only use listed sizes, so one photo at this size needs a short Camera2 session of its own: the caller stops
 * CameraX first and starts it again afterwards.
 */
object HdPhoto {
  private const val TAG = "HdPhoto"
  private const val SIZES_KEY = "com.transsion.availableHDStreamConfigurations"
  private const val REMOSAIC_KEY = "com.mediatek.control.capture.remosaicenable"
  /** The size the maker gives its own camera, as "50M". Some phones say it nowhere else. The front one is often empty. */
  private const val CLAIM_BACK = "ro.odm.camera.rear.resolution"
  private const val CLAIM_FRONT = "ro.odm.camera.front.resolution"
  private const val TIMEOUT_MS = 8000L
  /** A larger photo takes longer to make and to write. */
  private const val TIMEOUT_PER_MP = 60L
  /** Light, white and focus get this long to settle before the photo is taken anyway. */
  private const val SETTLE_MS = 2500L
  /** Up to this zoom the middle of a 50MP photo still has about 12MP of real detail. */
  private const val MOST_ZOOM = 2.05f

  /** The full size of one camera. `pixelMode`: the camera must be switched to its full sensor in the official way. */
  class Full(val id: String, val size: Size, val pixelMode: Boolean)

  /**
   * What the live camera was set to at the tap. This photo runs in a camera session of its own, which would otherwise
   * start from automatic. A null means the camera decides.
   */
  class Look(
    val brighter: Int,
    val white: Int,
    val time: Long?,
    val iso: Int?,
    val boost: Int?,
    val focus: Float?,
  ) {
    fun put(on: CaptureRequest.Builder) = on.run {
      set(CaptureRequest.CONTROL_MODE, CaptureRequest.CONTROL_MODE_AUTO)
      set(CaptureRequest.FLASH_MODE, CaptureRequest.FLASH_MODE_OFF)
      set(CaptureRequest.CONTROL_AWB_MODE, white)
      if (time != null && iso != null) {
        set(CaptureRequest.CONTROL_AE_MODE, CaptureRequest.CONTROL_AE_MODE_OFF)
        set(CaptureRequest.SENSOR_EXPOSURE_TIME, time)
        set(CaptureRequest.SENSOR_SENSITIVITY, iso)
        set(CaptureRequest.SENSOR_FRAME_DURATION, maxOf(time, 33_333_333L))
        boost?.let { set(CaptureRequest.CONTROL_POST_RAW_SENSITIVITY_BOOST, it) }
      } else {
        set(CaptureRequest.CONTROL_AE_MODE, CaptureRequest.CONTROL_AE_MODE_ON)
        set(CaptureRequest.CONTROL_AE_EXPOSURE_COMPENSATION, brighter)
      }
      if (focus != null) {
        set(CaptureRequest.CONTROL_AF_MODE, CaptureRequest.CONTROL_AF_MODE_OFF)
        set(CaptureRequest.LENS_FOCUS_DISTANCE, focus)
      }
    }

    companion object {
      /** Reads it from the newest frame of the live camera. */
      fun of(frame: TotalCaptureResult?): Look {
        val asked = frame?.request
        val byHand = asked?.get(CaptureRequest.CONTROL_AE_MODE) == CameraMetadata.CONTROL_AE_MODE_OFF
        // CameraX uses this focus kind only for a few seconds after a tap. The brightness then comes from that spot too.
        val tapped = asked?.get(CaptureRequest.CONTROL_AF_MODE) == CameraMetadata.CONTROL_AF_MODE_AUTO
        val found = frame?.get(CaptureResult.CONTROL_AF_STATE)
          .let { it == CameraMetadata.CONTROL_AF_STATE_FOCUSED_LOCKED || it == CameraMetadata.CONTROL_AF_STATE_NOT_FOCUSED_LOCKED }
        val nearest = asked?.get(CaptureRequest.CONTROL_AF_MODE) == CameraMetadata.CONTROL_AF_MODE_OFF // Macro
        val keepLight = byHand || (tapped && found)
        return Look(
          brighter = asked?.get(CaptureRequest.CONTROL_AE_EXPOSURE_COMPENSATION) ?: 0,
          white = asked?.get(CaptureRequest.CONTROL_AWB_MODE) ?: CameraMetadata.CONTROL_AWB_MODE_AUTO,
          time = if (keepLight) frame?.get(CaptureResult.SENSOR_EXPOSURE_TIME) else null,
          iso = if (keepLight) frame?.get(CaptureResult.SENSOR_SENSITIVITY) else null,
          boost = if (keepLight) frame?.get(CaptureResult.CONTROL_POST_RAW_SENSITIVITY_BOOST) else null,
          focus = if (nearest) asked?.get(CaptureRequest.LENS_FOCUS_DISTANCE)
            else if (tapped && found) frame?.get(CaptureResult.LENS_FOCUS_DISTANCE) else null,
        )
      }
    }
  }

  /**
   * Whether the full size gives the better photo now. In the dark the normal size does: it joins four sensor points
   * into one. The torch and a focus lock would be lost, because this photo has to restart the camera.
   * Below 1x the picture comes from the ultra-wide lens, and the full size is only on the main one.
   */
  fun worthIt(dark: Boolean, zoom: Float, torch: Boolean, locked: Boolean) = !dark && !torch && !locked && zoom in 0.99f..MOST_ZOOM

  /** True when light, white and focus are ready. A null state means the camera does not report it. */
  fun settled(light: Int?, white: Int?, focus: Int?, lensMoving: Boolean): Boolean {
    val lightReady = light == null || light == CameraMetadata.CONTROL_AE_STATE_CONVERGED ||
      light == CameraMetadata.CONTROL_AE_STATE_FLASH_REQUIRED || light == CameraMetadata.CONTROL_AE_STATE_LOCKED
    val whiteReady = white == null || white == CameraMetadata.CONTROL_AWB_STATE_CONVERGED || white == CameraMetadata.CONTROL_AWB_STATE_LOCKED
    // "Unfocused" also counts: the camera searched and found nothing better, for example on a blank wall.
    val focusReady = focus == null || focus == CameraMetadata.CONTROL_AF_STATE_PASSIVE_FOCUSED ||
      focus == CameraMetadata.CONTROL_AF_STATE_PASSIVE_UNFOCUSED || focus == CameraMetadata.CONTROL_AF_STATE_FOCUSED_LOCKED
    return lightReady && whiteReady && focusReady && !lensMoving
  }

  /**
   * The full size of the back or front camera, or null when the normal list already has it. The largest of:
   * 1. the official full-sensor list of Android 12 and newer;
   * 2. the private list of phones made by Transsion (TECNO, Infinix, itel).
   * When both are empty: 3. the size the maker states for this camera. Android then takes the photo without listing
   * the size, and the phone may enlarge a smaller picture to reach it.
   */
  fun find(context: Context, front: Boolean): Full? = runCatching {
    if (Build.VERSION.SDK_INT < 28) return null // the camera calls in `take` need Android 9
    val manager = context.getSystemService(Context.CAMERA_SERVICE) as CameraManager
    val facing = if (front) CameraCharacteristics.LENS_FACING_FRONT else CameraCharacteristics.LENS_FACING_BACK
    val id = manager.cameraIdList.firstOrNull { manager.getCameraCharacteristics(it).get(CameraCharacteristics.LENS_FACING) == facing }
      ?: return null
    val info = manager.getCameraCharacteristics(id)
    val normal = info.get(CameraCharacteristics.SCALER_STREAM_CONFIGURATION_MAP)?.let { jpegs(it) }?.maxByOrNull { area(it) } ?: return null
    val official = if (Build.VERSION.SDK_INT < 31) null else
      info.get(CameraCharacteristics.SCALER_STREAM_CONFIGURATION_MAP_MAXIMUM_RESOLUTION)?.let { jpegs(it) }?.maxByOrNull { area(it) }
    // Vendor keys are not in `info.keys` for normal apps, so the key is asked for by name. That needs Android 10.
    val hidden = if (Build.VERSION.SDK_INT < 29) null else
      runCatching { info.get(CameraCharacteristics.Key(SIZES_KEY, IntArray::class.java)) }.getOrNull()?.let { largest(it) }
    val stated = claimed(normal.width, normal.height, property(if (front) CLAIM_FRONT else CLAIM_BACK))
    val best = listOfNotNull(official?.let { Full(id, it, true) }, hidden?.let { (w, h) -> Full(id, Size(w, h), false) })
      .filter { area(it.size) > area(normal) }.maxByOrNull { area(it.size) }
      ?: stated?.let { (w, h) -> Full(id, Size(w, h), false) }
    Log.i(TAG, "camera $id: normal $normal, official $official, hidden $hidden, stated $stated, full ${best?.size}")
    best?.takeUnless { isRefused(context, it.id, it.size) }
  }.onFailure { Log.w(TAG, "The full size is not known", it) }.getOrNull()

  private fun area(size: Size) = size.width.toLong() * size.height

  private fun jpegs(map: StreamConfigurationMap) =
    map.getOutputSizes(ImageFormat.JPEG).orEmpty().toList() + map.getHighResolutionOutputSizes(ImageFormat.JPEG).orEmpty()

  /** The largest JPEG in the private list: groups of format, width, height, direction (0 = output). JPEG is 33 (BLOB) here. */
  fun largest(values: IntArray): Pair<Int, Int>? = values.toList().chunked(4)
    .filter { it.size == 4 && (it[0] == 33 || it[0] == ImageFormat.JPEG) && it[3] == 0 }
    .maxByOrNull { it[1].toLong() * it[2] }?.let { it[1] to it[2] }

  /**
   * The size behind a maker's "50M", or null. A full size is the normal one with every point split in 2x2, 3x3 or 4x4,
   * so 4096x3072 (13MP) and "50M" give 8192x6144. A claim that fits none of them is not used.
   */
  fun claimed(width: Int, height: Int, claim: String?): Pair<Int, Int>? {
    val asked = claim?.let { Regex("""^\s*(\d+)\s*MP?\s*$""", RegexOption.IGNORE_CASE).find(it) }?.groupValues?.get(1)?.toIntOrNull() ?: return null
    return (2..4).map { width * it to height * it }.firstOrNull { (w, h) -> abs(w.toLong() * h / 1e6 - asked) <= asked * 0.05 }
  }

  /** A setting of the phone, or null. Android has no public call for it. */
  @SuppressLint("PrivateApi")
  private fun property(name: String): String? = runCatching {
    Class.forName("android.os.SystemProperties").getMethod("get", String::class.java).invoke(null, name) as? String
  }.getOrNull()?.ifBlank { null }

  // A phone can list or state a size and still not give it. The app then stops to offer it, until the phone gets a
  // new system version.
  private fun notes(context: Context) = context.getSharedPreferences("full-photo", Context.MODE_PRIVATE)

  private fun isRefused(context: Context, id: String, size: Size) = notes(context).getString("no/$id/$size", null) == Build.FINGERPRINT

  /**
   * Keeps how a photo at this size went. `never`: the phone clearly does not give it. Another fault counts from the
   * second time, and only while no photo at this size has worked: another app may just have taken the camera.
   */
  private fun note(context: Context, id: String, size: Size, worked: Boolean, never: Boolean) {
    val old = notes(context)
    val faults = old.getInt("faults/$id/$size", 0) + 1
    val hasWorked = worked || old.getBoolean("yes/$id/$size", false)
    val refused = never || (!hasWorked && faults >= 2)
    old.edit().putInt("faults/$id/$size", if (worked) 0 else faults).putBoolean("yes/$id/$size", hasWorked)
      .apply { if (refused) putString("no/$id/$size", Build.FINGERPRINT) }.apply()
  }

  /** Takes one JPEG at the full size into `file`. `turn` is how far the phone is turned (0, 90, 180, 270). */
  @SuppressLint("MissingPermission") // the camera page only opens once the camera is allowed
  fun take(context: Context, full: Full, quality: Int, turn: Int, look: Look, file: File, done: (Result<File>) -> Unit) {
    val id = full.id
    val size = full.size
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

    fun finish(result: Result<File>, never: Boolean = false) {
      if (finished) return
      finished = true
      note(context, id, size, worked = result.isSuccess && !never, never = never)
      handler.removeCallbacksAndMessages(null)
      runCatching { device?.close() }
      runCatching { reader.close() }
      runCatching { meter.close() }
      // Later, so the camera's last callbacks still find the thread alive.
      handler.postDelayed({ thread.quitSafely() }, 1000)
      done(result)
    }
    handler.postDelayed({ finish(Result.failure(LookFailedException("The full-size photo took too long. Try the normal size."))) }, TIMEOUT_MS + area(size) / 1_000_000 * TIMEOUT_PER_MP)

    meter.setOnImageAvailableListener({ r -> runCatching { r.acquireLatestImage()?.close() } }, handler)
    reader.setOnImageAvailableListener({ r ->
      val result = runCatching {
        r.acquireNextImage().use { image ->
          // Straight to the file: a 200MP photo is too large to hold in memory a second time.
          val buffer = image.planes[0].buffer
          FileOutputStream(file).use { out -> while (buffer.hasRemaining()) out.channel.write(buffer) }
        }
        file
      }
      // Asked for a size it does not have, Android gives a smaller one and says nothing. The photo itself is good.
      val got = BitmapFactory.Options().apply { inJustDecodeBounds = true }.also { BitmapFactory.decodeFile(file.path, it) }
      val smaller = result.isSuccess && got.outWidth.toLong() * got.outHeight < area(size) * 95 / 100
      Log.i(TAG, "asked $size, got ${got.outWidth}x${got.outHeight}")
      finish(result, never = smaller)
    }, handler)

    val canFocus = (info.get(CameraCharacteristics.LENS_INFO_MINIMUM_FOCUS_DISTANCE) ?: 0f) > 0f
    /** Without this switch a MediaTek phone gives an enlarged normal photo. Other phones do not know it. */
    fun wholeSensor(on: CaptureRequest.Builder) {
      if (!full.pixelMode) runCatching { on.set(CaptureRequest.Key(REMOSAIC_KEY, IntArray::class.java), intArrayOf(1)) }
    }

    fun shoot(camera: CameraDevice, s: CameraCaptureSession) {
      val request = camera.createCaptureRequest(CameraDevice.TEMPLATE_STILL_CAPTURE).apply {
        addTarget(reader.surface)
        set(CaptureRequest.JPEG_QUALITY, quality.coerceIn(1, 100).toByte())
        look.put(this)
        set(CaptureRequest.JPEG_ORIENTATION, orientation(info, turn))
        wholeSensor(this)
        if (full.pixelMode && Build.VERSION.SDK_INT >= 31) set(CaptureRequest.SENSOR_PIXEL_MODE, CameraMetadata.SENSOR_PIXEL_MODE_MAXIMUM_RESOLUTION)
      }.build()
      s.capture(request, null, handler)
    }

    /** Runs the small stream until light, white and focus settle (or SETTLE_MS), then takes the big photo. */
    fun meterThenShoot(camera: CameraDevice, s: CameraCaptureSession) {
      val since = System.currentTimeMillis()
      var frames = 0
      var shot = false
      val settle = camera.createCaptureRequest(CameraDevice.TEMPLATE_PREVIEW).apply {
        addTarget(meter.surface)
        look.put(this)
        wholeSensor(this)
      }.build()
      s.setRepeatingRequest(settle, object : CameraCaptureSession.CaptureCallback() {
        override fun onCaptureCompleted(x: CameraCaptureSession, r: CaptureRequest, t: TotalCaptureResult) {
          if (shot || finished) return
          frames++
          // What is set by hand has nothing to settle, and a lens that cannot move has nothing to focus.
          val settled = settled(
            light = t.get(CaptureResult.CONTROL_AE_STATE).takeIf { look.time == null },
            white = t.get(CaptureResult.CONTROL_AWB_STATE).takeIf { look.white == CameraMetadata.CONTROL_AWB_MODE_AUTO },
            focus = t.get(CaptureResult.CONTROL_AF_STATE).takeIf { look.focus == null && canFocus },
            lensMoving = t.get(CaptureResult.LENS_STATE) == CameraMetadata.LENS_STATE_MOVING,
          )
          // A few frames first: the very first ones can report "settled" before metering starts.
          if ((settled && frames >= 4) || System.currentTimeMillis() - since > SETTLE_MS) {
            Log.i(TAG, "settled: $settled after ${System.currentTimeMillis() - since} ms, by hand: ${look.time} ns ISO ${look.iso}, focus ${look.focus}")
            shot = true
            runCatching { s.stopRepeating() }
            try {
              shoot(camera, s)
            } catch (e: Exception) {
              finish(Result.failure(LookFailedException("The full-size photo failed: ${e.message}", e)))
            }
          }
        }
      }, handler)
    }

    fun open(camera: CameraDevice, withMeter: Boolean) {
      val photo = OutputConfiguration(reader.surface)
      if (full.pixelMode && Build.VERSION.SDK_INT >= 31) photo.addSensorPixelModeUsed(CameraMetadata.SENSOR_PIXEL_MODE_MAXIMUM_RESOLUTION)
      val outputs = listOfNotNull(photo, if (withMeter) OutputConfiguration(meter.surface) else null)
      val config = SessionConfiguration(SessionConfiguration.SESSION_REGULAR, outputs, executor, object : CameraCaptureSession.StateCallback() {
        override fun onConfigured(s: CameraCaptureSession) {
          try {
            if (withMeter) meterThenShoot(camera, s) else shoot(camera, s)
          } catch (e: Exception) {
            finish(Result.failure(LookFailedException("The full-size photo failed: ${e.message}", e)))
          }
        }

        override fun onConfigureFailed(s: CameraCaptureSession) {
          // Some phones allow only the big stream: take it without metering then.
          if (withMeter) open(camera, false) else finish(Result.failure(LookFailedException("This phone did not allow its full photo size. The next photo uses the normal size.")), never = true)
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
          finish(Result.failure(LookFailedException("The full-size photo failed: ${e.message}", e)))
        }
      }

      override fun onDisconnected(camera: CameraDevice) {
        finish(Result.failure(LookFailedException("The camera closed during the full-size photo")))
      }

      override fun onError(camera: CameraDevice, error: Int) {
        finish(Result.failure(LookFailedException("The camera failed during the full-size photo (error $error)")))
      }
    }
    try {
      manager.openCamera(id, executor, callback)
    } catch (e: Exception) {
      finish(Result.failure(LookFailedException("The camera could not open for the full-size photo: ${e.message}", e)))
    }
  }

  private fun orientation(info: CameraCharacteristics, turn: Int): Int {
    val sensor = info.get(CameraCharacteristics.SENSOR_ORIENTATION) ?: 90
    val front = info.get(CameraCharacteristics.LENS_FACING) == CameraCharacteristics.LENS_FACING_FRONT
    return if (front) (sensor - turn + 360) % 360 else (sensor + turn) % 360
  }
}
