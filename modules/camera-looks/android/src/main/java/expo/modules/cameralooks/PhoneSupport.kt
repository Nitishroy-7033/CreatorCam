package expo.modules.cameralooks

import android.content.Context
import android.content.pm.PackageManager
import android.graphics.SurfaceTexture
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CameraManager
import android.hardware.camera2.CameraMetadata
import android.os.Build
import android.util.Log
import kotlin.math.abs

/**
 * What this phone can do. The app hides everything else, so nobody picks something that then fails.
 *
 * A question that cannot be asked says yes: a feature that shows by mistake is better than one that is gone by mistake.
 */
object PhoneSupport {
  private const val TAG = "PhoneSupport"

  /** Short sides of the video sizes the app knows, largest first. */
  val TIERS = listOf(2160, 1440, 1080, 720)

  fun read(context: Context): Map<String, Any> {
    val manager = context.getSystemService(Context.CAMERA_SERVICE) as CameraManager
    val back = runCatching { find(manager, CameraCharacteristics.LENS_FACING_BACK) }.getOrNull()
    val front = runCatching { find(manager, CameraCharacteristics.LENS_FACING_FRONT) }.getOrNull()
    // With no camera found at all the question itself failed, so both count as there.
    val none = back == null && front == null
    val encode = TIERS.filter { tier -> sure { ClipWriter.canRecord(tier) } }.ifEmpty { listOf(720) }
    return mapOf(
      "back" to (back != null || none),
      "front" to (front != null || none),
      "encode" to encode,
      "videoBack" to videoSizes(back, encode),
      "videoFront" to videoSizes(front, encode),
      // 0 is "not known". The app then offers every bitrate, and the writer keeps each one inside what it can do.
      "maxRate" to runCatching { ClipWriter.mostRate(encode.first()) }.getOrDefault(0),
      "hevc" to sure { ClipWriter.hasHevc() },
      "heic" to sure { Heic.isPossible },
      "dual" to sure { none || (back != null && front != null && hasPair(context, manager)) },
      "manualBack" to sure { back == null || isManual(back) },
      "manualFront" to sure { front == null || isManual(front) },
      // StudioView.focusNear needs this too, and says "This camera cannot focus up close" without it.
      "macro" to sure { back == null || (back.get(CameraCharacteristics.LENS_INFO_MINIMUM_FOCUS_DISTANCE) ?: 0f) > 0f },
      "flashBack" to sure { back == null || back.get(CameraCharacteristics.FLASH_INFO_AVAILABLE) == true },
      "flashFront" to sure { front == null || front.get(CameraCharacteristics.FLASH_INFO_AVAILABLE) == true },
      "liveLooks" to (Build.VERSION.SDK_INT >= 33), // RuntimeShader, see LookView
      "gallery" to (Build.VERSION.SDK_INT >= 29), // see Gallery.list
      "saveFiles" to (Build.VERSION.SDK_INT >= 29), // see EditMedia.saveSound and Handoff.save
    ).also { Log.i(TAG, "$it") }
  }

  private fun sure(ask: () -> Boolean) = runCatching(ask).onFailure { Log.w(TAG, "Not known, so it shows", it) }.getOrDefault(true)

  private fun find(manager: CameraManager, facing: Int) =
    manager.cameraIdList.map { manager.getCameraCharacteristics(it) }.firstOrNull { it.get(CameraCharacteristics.LENS_FACING) == facing }

  /** The sizes that one camera gives and the phone can pack into a file. Never empty. */
  private fun videoSizes(camera: CameraCharacteristics?, encode: List<Int>): List<Int> {
    val sizes = runCatching {
      camera?.get(CameraCharacteristics.SCALER_STREAM_CONFIGURATION_MAP)?.getOutputSizes(SurfaceTexture::class.java)?.map { it.width to it.height }
    }.getOrNull() ?: return encode
    return encode.filter { gives(sizes, it) }.ifEmpty { encode.takeLast(1) }
  }

  /**
   * True when the camera has a 16:9 picture at least this high (720, 1080 or 2160). A larger picture in the shape of
   * a photo does not count: the video engine asks for 16:9, and a smaller picture that is blown up is not that size.
   *
   * 1440 counts only with a picture of exactly 2560x1440. Many cameras with 4K do not have that size. Asked for it,
   * such a camera gives the next smaller picture, and that one is 1080p.
   */
  fun gives(sizes: List<Pair<Int, Int>>, tier: Int) = sizes.any { (width, height) ->
    val long = maxOf(width, height)
    val short = minOf(width, height)
    if (tier == 1440) long == 2560 && short == 1440
    // Within 2% of 16:9, because some cameras say 1920x1088.
    else short >= tier && long >= tier * 16 / 9 && abs(long * 9 - short * 16) <= short * 16 / 50
  }

  /** Shutter speed and ISO can be set by hand. */
  private fun isManual(camera: CameraCharacteristics): Boolean {
    val can = camera.get(CameraCharacteristics.REQUEST_AVAILABLE_CAPABILITIES) ?: IntArray(0)
    if (CameraMetadata.REQUEST_AVAILABLE_CAPABILITIES_MANUAL_SENSOR in can) return true
    // Some phones can do it without the full label.
    return camera.get(CameraCharacteristics.CONTROL_AE_AVAILABLE_MODES)?.contains(CameraMetadata.CONTROL_AE_MODE_OFF) == true &&
      camera.get(CameraCharacteristics.SENSOR_INFO_EXPOSURE_TIME_RANGE) != null &&
      camera.get(CameraCharacteristics.SENSOR_INFO_SENSITIVITY_RANGE) != null
  }

  /**
   * A back and a front camera can run at the same time. Android says so from version 11 on. The phone must also say
   * it in its list of features: CameraX reads that list and does not start two cameras without it.
   */
  private fun hasPair(context: Context, manager: CameraManager): Boolean {
    if (Build.VERSION.SDK_INT < 30) return false
    if (!context.packageManager.hasSystemFeature(PackageManager.FEATURE_CAMERA_CONCURRENT)) return false
    return manager.concurrentCameraIds.any { ids ->
      val sides = ids.map { manager.getCameraCharacteristics(it).get(CameraCharacteristics.LENS_FACING) }
      CameraCharacteristics.LENS_FACING_BACK in sides && CameraCharacteristics.LENS_FACING_FRONT in sides
    }
  }
}
