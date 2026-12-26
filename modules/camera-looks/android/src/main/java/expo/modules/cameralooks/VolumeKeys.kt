package expo.modules.cameralooks

import android.app.Activity
import android.view.KeyEvent
import android.view.Window

/** Lets the camera screen use the volume buttons. Switched off, they change the volume as usual. */
object VolumeKeys {
  private var catching = false
  private var listener: ((up: Boolean, held: Boolean) -> Unit)? = null

  /** Call on the main thread. */
  fun catch(activity: Activity?, on: Boolean, pressed: (up: Boolean, held: Boolean) -> Unit) {
    catching = on
    listener = pressed
    val window = activity?.window ?: return
    // Put in once per window and left there: another library may have wrapped it meanwhile.
    if (on && window.decorView.getTag(R.id.volume_keys) == null) {
      window.callback = Catcher(window.callback)
      window.decorView.setTag(R.id.volume_keys, true)
    }
  }

  private class Catcher(private val inner: Window.Callback) : Window.Callback by inner {
    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
      val up = event.keyCode == KeyEvent.KEYCODE_VOLUME_UP
      if (!catching || !up && event.keyCode != KeyEvent.KEYCODE_VOLUME_DOWN) return inner.dispatchKeyEvent(event)
      if (event.action == KeyEvent.ACTION_DOWN) listener?.invoke(up, event.repeatCount > 0)
      return true
    }

    // Kotlin does not pass these on by itself, because Android gives them an empty body.
    override fun onPointerCaptureChanged(hasCapture: Boolean) = inner.onPointerCaptureChanged(hasCapture)
    override fun onProvideKeyboardShortcuts(data: MutableList<android.view.KeyboardShortcutGroup>?, menu: android.view.Menu?, deviceId: Int) =
      inner.onProvideKeyboardShortcuts(data, menu, deviceId)
  }
}
