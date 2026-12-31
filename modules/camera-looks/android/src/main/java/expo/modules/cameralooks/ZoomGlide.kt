package expo.modules.cameralooks

import android.view.Choreographer
import android.view.View
import expo.modules.camera.ExpoCameraView
import kotlin.math.abs
import kotlin.math.exp
import kotlin.math.ln

/**
 * Moves the camera zoom smoothly to a target, in step with the screen and without going through JavaScript.
 * It works like a soft spring: it starts and stops gently, and a new target continues from the current speed.
 * It follows the logarithm of the zoom, so 1x to 2x feels as fast as 5x to 10x.
 */
class ZoomGlide(private val camera: () -> View?) : Choreographer.FrameCallback {
  private var position = 0.0
  private var speed = 0.0
  private var target = 0.0
  private var softness = 0.2
  private var lastFrame = 0L
  private var lastSent = 0L

  /** A larger `seconds` is slower and softer. */
  fun moveTo(level: Float, seconds: Float) {
    // Below 1 is the ultra-wide lens, on a phone that has one. The camera itself keeps the zoom inside what it can do.
    target = ln(level.toDouble().coerceAtLeast(0.1))
    softness = seconds.toDouble().coerceAtLeast(0.02)
    if (lastFrame == 0L) {
      lastFrame = System.nanoTime()
      Choreographer.getInstance().postFrameCallback(this)
    }
  }

  fun stop() {
    Choreographer.getInstance().removeFrameCallback(this)
    lastFrame = 0L
  }

  override fun doFrame(now: Long) {
    // A late frame must not turn into a big jump.
    val dt = ((now - lastFrame) / 1e9).coerceIn(0.0, 0.05)
    lastFrame = now

    // Exact solution of a critically damped spring, so it never overshoots at any frame rate.
    val stiffness = 2.0 / softness
    val gap = position - target
    val pull = speed + stiffness * gap
    val fade = exp(-stiffness * dt)
    position = target + (gap + pull * dt) * fade
    speed = (speed - stiffness * pull * dt) * fade

    val done = abs(position - target) < 0.0005 && abs(speed) < 0.005
    if (done) {
      position = target
      speed = 0.0
    }
    // The camera makes 30 to 60 pictures a second; sending more often than that only queues up work.
    if (done || now - lastSent >= 15_000_000L) {
      lastSent = now
      send(exp(position).toFloat())
    }
    if (done) lastFrame = 0L else Choreographer.getInstance().postFrameCallback(this)
  }

  private fun send(level: Float) {
    val found = camera() ?: return
    if (found is StudioView) {
      val range = found.camera?.cameraInfo?.zoomState?.value ?: return
      found.camera?.cameraControl?.setZoomRatio(level.coerceIn(range.minZoomRatio, range.maxZoomRatio))
      return
    }
    val view = found as? ExpoCameraView ?: return
    // 0 means 1x on every camera. A share such as 1/4 would become 3.75x when switching from a 4x to a 15x camera.
    if (level < 1.001f) {
      view.zoom = 0f
      return
    }
    val max = view.camera?.cameraInfo?.zoomState?.value?.maxZoomRatio ?: return
    view.zoom = level / max // expo-camera multiplies this by the maximum again
  }
}
