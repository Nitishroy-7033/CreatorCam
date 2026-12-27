package expo.modules.cameralooks

import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.LifecycleRegistry

/**
 * Says to the camera whether the app is on the screen, like `activity` does, except that it stays "on the screen" while
 * `stays` says so. The camera stops as soon as its owner does, so this is what keeps it open behind a locked screen.
 */
class CameraOwner(val activity: LifecycleOwner, private val stays: () -> Boolean, private val onLeave: () -> Unit) : LifecycleOwner {
  private val registry = LifecycleRegistry(this)
  override val lifecycle: Lifecycle get() = registry

  /** The app is gone from the screen, but the camera goes on. */
  var holding = false
    private set

  private val follow = LifecycleEventObserver { _, event ->
    if (event == Lifecycle.Event.ON_STOP) {
      holding = stays()
      if (!holding) onLeave()
    } else if (event == Lifecycle.Event.ON_START) {
      holding = false
    } else if (event == Lifecycle.Event.ON_DESTROY && holding) {
      holding = false
      onLeave()
    }
    if (!holding) registry.currentState = event.targetState
  }

  init {
    activity.lifecycle.addObserver(follow)
  }

  /** The clip is over: from now on the same as the activity again. */
  fun letGo() {
    if (!holding) return
    holding = false
    registry.currentState = activity.lifecycle.currentState
  }

  fun close() {
    holding = false
    activity.lifecycle.removeObserver(follow)
    if (registry.currentState != Lifecycle.State.INITIALIZED) registry.currentState = Lifecycle.State.DESTROYED
  }
}
