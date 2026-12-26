package expo.modules.cameralooks

import android.hardware.camera2.CameraMetadata
import android.hardware.camera2.CaptureRequest
import androidx.camera.camera2.interop.Camera2CameraControl
import androidx.camera.camera2.interop.CaptureRequestOptions
import androidx.camera.camera2.interop.ExperimentalCamera2Interop
import androidx.camera.core.Camera
import androidx.camera.core.CameraControl
import java.util.WeakHashMap

/**
 * What the person sets on top of any mode: the white balance and the focus lock.
 *
 * A camera keeps one set of extra request options, and setting it replaces the old one. So the modes do not
 * set it themselves: they hand their own options here, and this adds the person's choices on top every time.
 */
@androidx.annotation.OptIn(ExperimentalCamera2Interop::class)
object Tuning {
  /** The chosen white, such as "5500K", as a camera white balance mode. */
  var white = CameraMetadata.CONTROL_AWB_MODE_AUTO
    private set

  private val own = WeakHashMap<CameraControl, CaptureRequestOptions.Builder.() -> Unit>()
  private val locked = WeakHashMap<CameraControl, Boolean>()

  /** Turns "2800K" and the like into a white balance mode. Anything else means automatic. */
  fun whiteFor(name: String) = when (name) {
    "2800K" -> CameraMetadata.CONTROL_AWB_MODE_INCANDESCENT
    "3200K" -> CameraMetadata.CONTROL_AWB_MODE_WARM_FLUORESCENT
    "4000K" -> CameraMetadata.CONTROL_AWB_MODE_FLUORESCENT
    "5500K" -> CameraMetadata.CONTROL_AWB_MODE_DAYLIGHT
    "6500K" -> CameraMetadata.CONTROL_AWB_MODE_CLOUDY_DAYLIGHT
    "7500K" -> CameraMetadata.CONTROL_AWB_MODE_SHADE
    else -> CameraMetadata.CONTROL_AWB_MODE_AUTO
  }

  fun setWhite(camera: Camera?, name: String) {
    white = whiteFor(name)
    camera?.let { apply(it) }
  }

  /** A mode's own options, such as a manual shutter. An empty block goes back to automatic. */
  fun send(camera: Camera, options: CaptureRequestOptions.Builder.() -> Unit) {
    own[camera.cameraControl] = options
    apply(camera)
  }

  /** Holds the brightness and the white where they are now. Focus is held by the focus action itself. */
  fun lock(camera: Camera, on: Boolean) {
    if ((locked[camera.cameraControl] ?: false) == on) return
    locked[camera.cameraControl] = on
    apply(camera)
  }

  private fun apply(camera: Camera) {
    val control = camera.cameraControl
    val options = CaptureRequestOptions.Builder().apply {
      own[control]?.invoke(this)
      if (white != CameraMetadata.CONTROL_AWB_MODE_AUTO) setCaptureRequestOption(CaptureRequest.CONTROL_AWB_MODE, white)
      if (locked[control] == true) {
        setCaptureRequestOption(CaptureRequest.CONTROL_AE_LOCK, true)
        setCaptureRequestOption(CaptureRequest.CONTROL_AWB_LOCK, true)
      }
    }.build()
    runCatching { Camera2CameraControl.from(control).setCaptureRequestOptions(options) }
  }
}
