package expo.modules.cameralooks

import android.content.Context
import android.media.AudioDeviceCallback
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.media.audiofx.NoiseSuppressor
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.util.Log

/** How a clip records its sound. */
class SoundChoice(
  /** The microphone to use, or null to let the phone decide. */
  val device: AudioDeviceInfo? = null,
  /** Takes away wind and hum, on phones that can. */
  val clean: Boolean = false,
  val stereo: Boolean = true,
  /** 1 leaves the sound as loud as it is. */
  val gain: Float = 1f,
  /** True to hear another phone through RemoteMic instead of a microphone of this one. */
  val remote: Boolean = false,
  /** True to hear along with the live picture for OneClick, which has the microphone open already. */
  val shared: Boolean = false,
)

/** The microphones that are connected right now. Each has a key that stays the same when it is plugged in again. */
object Microphones {
  const val AUTO = "auto"
  /** Another phone, see RemoteMic. Listed only while it is connected. */
  const val REMOTE = "remote"
  private var linked = false

  private fun manager(context: Context) = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager

  private fun kindOf(type: Int) = when (type) {
    AudioDeviceInfo.TYPE_BUILTIN_MIC -> "phone"
    AudioDeviceInfo.TYPE_WIRED_HEADSET -> "wired"
    AudioDeviceInfo.TYPE_USB_DEVICE, AudioDeviceInfo.TYPE_USB_HEADSET, AudioDeviceInfo.TYPE_USB_ACCESSORY -> "usb"
    // Older versions of Android need another way to switch a headset on.
    AudioDeviceInfo.TYPE_BLUETOOTH_SCO, AudioDeviceInfo.TYPE_BLE_HEADSET -> if (Build.VERSION.SDK_INT >= 31) "bluetooth" else null
    else -> null
  }

  /** The phone names the built-in and wired microphones after itself, so those two need no name. */
  fun keyOf(device: AudioDeviceInfo): String? {
    val kind = kindOf(device.type) ?: return null
    return if (kind == "phone" || kind == "wired") kind else "$kind:${device.productName}"
  }

  /** What a clip is recording its sound with, said for people: "Phone mic", "USB · Rode Wireless GO". */
  fun labelOf(device: AudioDeviceInfo?): String {
    if (device == null) return "Phone mic"
    return when (kindOf(device.type)) {
      "wired" -> "Wired mic"
      "usb" -> "USB · ${device.productName}"
      "bluetooth" -> "Bluetooth · ${device.productName}"
      else -> "Phone mic"
    }
  }

  /** Such as "phone" or "usb:Rode Wireless GO". A phone often has two built-in microphones; they count as one. */
  fun list(context: Context): List<String> =
    manager(context).getDevices(AudioManager.GET_DEVICES_INPUTS).mapNotNull { keyOf(it) }.distinct() +
      (if (RemoteMic.connected || RemoteMic.remembered.isNotEmpty()) listOf(REMOTE) else emptyList())

  /** Null when it is not connected, or when the phone may decide. */
  fun find(context: Context, key: String): AudioDeviceInfo? =
    if (key == AUTO) null else manager(context).getDevices(AudioManager.GET_DEVICES_INPUTS).firstOrNull { keyOf(it) == key }

  /** A Bluetooth headset only sends its microphone after it is switched to calls, which takes a second. So do it early. */
  fun link(context: Context, key: String) {
    if (Build.VERSION.SDK_INT < 31 || !key.startsWith("bluetooth:")) return
    val headset = manager(context).availableCommunicationDevices.firstOrNull { keyOf(it) == key } ?: return
    linked = runCatching { manager(context).setCommunicationDevice(headset) }.getOrDefault(false)
    if (!linked) Log.w("Microphones", "The headset did not switch to its microphone")
  }

  /** Gives the headset its normal music quality back. */
  fun unlink(context: Context) {
    if (Build.VERSION.SDK_INT < 31 || !linked) return
    linked = false
    runCatching { manager(context).clearCommunicationDevice() }
  }

  val canClean get() = NoiseSuppressor.isAvailable()

  private var watcher: AudioDeviceCallback? = null

  /** Calls `changed` on the main thread each time something is plugged in or removed. */
  fun watch(context: Context, changed: () -> Unit) {
    unwatch(context)
    watcher = object : AudioDeviceCallback() {
      override fun onAudioDevicesAdded(added: Array<out AudioDeviceInfo>) = changed()
      override fun onAudioDevicesRemoved(removed: Array<out AudioDeviceInfo>) = changed()
    }.also { manager(context).registerAudioDeviceCallback(it, Handler(Looper.getMainLooper())) }
  }

  fun unwatch(context: Context) {
    watcher?.let { manager(context).unregisterAudioDeviceCallback(it) }
    watcher = null
  }
}
