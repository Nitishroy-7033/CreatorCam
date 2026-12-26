package expo.modules.cameralooks

import android.content.Context
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.atan2
import kotlin.math.hypot

/** Tells how far the phone is turned, for the level line. */
object Tilt : SensorEventListener {
  private const val EVERY_NS = 33_000_000L
  private const val FLAT = 3.5f // of 9.8: closer to lying on a table than to standing up
  private var listener: ((degrees: Double?) -> Unit)? = null
  private var x = 0f
  private var y = 0f
  private var sentAt = 0L
  private var sent: Double? = Double.NaN

  private fun manager(context: Context) = context.getSystemService(Context.SENSOR_SERVICE) as SensorManager

  /** `turned` gets the degrees clockwise from upright, or null while the phone lies flat and has no upright. */
  fun watch(context: Context, turned: (degrees: Double?) -> Unit) {
    unwatch(context)
    val sensor = manager(context).run { getDefaultSensor(Sensor.TYPE_GRAVITY) ?: getDefaultSensor(Sensor.TYPE_ACCELEROMETER) } ?: return
    listener = turned
    x = 0f
    y = 0f
    sent = Double.NaN
    manager(context).registerListener(this, sensor, SensorManager.SENSOR_DELAY_GAME)
  }

  fun unwatch(context: Context) {
    listener = null
    manager(context).unregisterListener(this)
  }

  override fun onSensorChanged(event: SensorEvent) {
    // A soft average, so the line does not tremble with the hand.
    val first = x == 0f && y == 0f
    x = if (first) event.values[0] else x + (event.values[0] - x) * 0.25f
    y = if (first) event.values[1] else y + (event.values[1] - y) * 0.25f
    if (event.timestamp - sentAt < EVERY_NS) return
    val now = degrees(x, y)
    val before = sent
    if (now == before || now != null && before != null && abs(now - before) < 0.1) return
    sentAt = event.timestamp
    sent = now
    listener?.invoke(now)
  }

  override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) = Unit

  internal fun degrees(x: Float, y: Float): Double? =
    if (hypot(x, y) < FLAT) null else atan2(-x.toDouble(), y.toDouble()) * 180 / PI
}
