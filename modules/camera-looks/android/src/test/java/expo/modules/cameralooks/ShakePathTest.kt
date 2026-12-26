package expo.modules.cameralooks

import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.sin
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** A made-up phone turns around one axis, and a made-up camera looks at a fixed point far away. */
class ShakePathTest {
  private val focal = 0.78
  private val short = 9.0 / 16
  private val exposure = 10_000_000L
  private val lines = 22_000_000L
  private val deg = PI / 180

  private fun shot(start: Long, front: Boolean = false) = Shot(start, exposure, lines, 0, focal, short, front, -1.0, 0.0, 1.0)

  /** Where the camera picture shows the point that a still phone sees at (x, y), when the phone is turned by `angle`. */
  private fun seen(x: Double, y: Double, axis: Int, angle: Double, front: Boolean): Pair<Double, Double> {
    val side = if (front) 1.0 else -1.0
    val d = doubleArrayOf((x - 0.5) * short, y - 0.5, side * focal)
    // The world turns the other way round for the phone.
    val c = cos(-angle)
    val s = sin(-angle)
    val r = when (axis) {
      0 -> doubleArrayOf(d[0], c * d[1] - s * d[2], s * d[1] + c * d[2])
      1 -> doubleArrayOf(c * d[0] + s * d[2], d[1], -s * d[0] + c * d[2])
      else -> doubleArrayOf(c * d[0] - s * d[1], s * d[0] + c * d[1], d[2])
    }
    val depth = side * r[2]
    return r[0] * focal / depth / short + 0.5 to r[1] * focal / depth + 0.5
  }

  /** The finished picture's place that shows this place of the camera picture. Looked for step by step. */
  private fun shownAt(m: FloatArray, x: Double, y: Double): Pair<Double, Double> {
    val i = ((1 - x).coerceIn(0.0, 1.0) * (ShakePath.LINES - 1))
    val low = minOf(i.toInt(), ShakePath.LINES - 2)
    val h = DoubleArray(9) { m[low * 9 + it] + (m[low * 9 + 9 + it] - m[low * 9 + it]) * (i - low) }
    var u = 0.5
    var v = 0.5
    repeat(40) {
      val w = h[2] * u + h[5] * v + h[8]
      u += x - (h[0] * u + h[3] * v + h[6]) / w
      v += y - (h[1] * u + h[4] * v + h[7]) / w
    }
    return u to v
  }

  private class Result(val moved: Double, val shown: Double, val border: Double, val places: List<Pair<Double, Double>>, val lost: Double)

  /** How far the point jumps from picture to picture, before and after. */
  private fun film(axis: Int, front: Boolean = false, seconds: Int = 6, margin: Double = 0.08, px: Double = 0.4, py: Double = 0.55, angle: (Double) -> Double): Result {
    val path = ShakePath().also { it.margin = margin }
    var moved = 0.0
    var shown = 0.0
    var border = 0.0
    var fed = 0L
    val places = ArrayList<Pair<Double, Double>>()
    var lost = 0.0 // how far off `moved` finds the point in the picture before
    val raw = ArrayList<Pair<Double, Double>>()
    for (n in 0 until seconds * 30) {
      val start = 100_000_000L + n * 33_333_333L
      while (fed < start + 80_000_000L) {
        val t = fed / 1e9
        val speed = ((angle(t + 1e-4) - angle(t - 1e-4)) / 2e-4).toFloat()
        path.turned(fed, if (axis == 0) speed else 0f, if (axis == 1) speed else 0f, if (axis == 2) speed else 0f)
        fed += 5_000_000L
      }
      val m = path.correct(shot(start, front))
      // The line that sees the point decides the moment.
      var at = seen(px, py, axis, angle(start / 1e9), front)
      repeat(5) { at = seen(px, py, axis, angle((start + exposure / 2 + lines * (1 - at.first)) / 1e9), front) }
      if (n >= 30) {
        raw += at
        val now = shownAt(m, at.first, at.second)
        val b = path.moved!!
        val w = b[2] * now.first + b[5] * now.second + b[8]
        places.lastOrNull()?.let { old ->
          lost = maxOf(lost, hypot((b[0] * now.first + b[3] * now.second + b[6]) / w - old.first, (b[1] * now.first + b[4] * now.second + b[7]) / w - old.second))
        }
        places += now
      }
      for (cx in listOf(0.0, 0.5, 1.0)) for (cy in listOf(0.0, 0.5, 1.0)) for (i in 0 until ShakePath.LINES) {
        val w = m[i * 9 + 2] * cx + m[i * 9 + 5] * cy + m[i * 9 + 8]
        val x = (m[i * 9] * cx + m[i * 9 + 3] * cy + m[i * 9 + 6]) / w
        val y = (m[i * 9 + 1] * cx + m[i * 9 + 4] * cy + m[i * 9 + 7]) / w
        // Only the lines near this place are used there.
        if (abs((1 - x) * (ShakePath.LINES - 1) - i) < 1) border = maxOf(border, -x, x - 1, -y, y - 1)
      }
    }
    for (i in 1 until places.size) {
      moved += hypot((raw[i].first - raw[i - 1].first) * short, raw[i].second - raw[i - 1].second)
      shown += hypot((places[i].first - places[i - 1].first) * short, places[i].second - places[i - 1].second)
    }
    return Result(moved, shown, border, places, lost)
  }

  private fun shake(t: Double) = (0.5 * sin(2 * PI * 3 * t) + 0.2 * sin(2 * PI * 7 * t)) * deg

  @Test fun aStillPhoneOnlyLosesTheEdges() {
    val r = film(0) { 0.0 }
    assertEquals(0.0, r.shown, 1e-4)
    assertEquals(0.5 + (0.4 - 0.5) / 0.84, r.places[0].first, 1e-4)
  }

  @Test fun smallShakeGoesAwayInEveryDirection() {
    for (front in listOf(false, true)) for (axis in 0..2) {
      val r = film(axis, front, px = 0.3, py = 0.75) { shake(it) }
      assertTrue("axis $axis, front $front: ${r.shown / r.moved} left", r.shown < 0.15 * r.moved)
    }
  }

  @Test fun linesOfOnePictureStayStraight() {
    // Two points above each other on different lines: with one correction for all lines they would sway apart.
    val a = film(1, px = 0.2) { shake(it) }
    val b = film(1, px = 0.8) { shake(it) }
    val far = a.places.zip(b.places) { p, q -> q.first - p.first }
    assertTrue("sways ${far.max() - far.min()}", far.max() - far.min() < 0.003)
  }

  @Test fun aSlowPanGoesOnAndStopsSoftly() {
    val r = film(1, seconds = 8) { t -> 10 * deg * (t.coerceIn(2.0, 5.0) - 2) }
    val steps = r.places.map { it.first }.zipWithNext { a, b -> b - a }
    assertTrue("the pan must show", abs(r.places.last().first - r.places.first().first) > 0.5)
    assertTrue("jumps ${steps.zipWithNext { a, b -> abs(b - a) }.max()}", steps.zipWithNext { a, b -> abs(b - a) }.max() < 0.006)
    assertTrue("runs back", steps.all { it * steps.sum() >= -1e-4 })
  }

  @Test fun everyPictureKnowsWhereThingsWereBefore() {
    // Grain removal needs this: during a pan it looks up the same thing in the picture before.
    for (front in listOf(false, true)) for (axis in 0..2) {
      val r = film(axis, front, px = 0.35, py = 0.6) { t -> 8 * deg * sin(2 * PI * 0.3 * t) + shake(t) }
      assertTrue("axis $axis, front $front: off by ${r.lost}", r.lost < 0.0008)
    }
  }

  @Test fun noBorderShowsWhateverHappens() {
    for (axis in 0..2) for (margin in listOf(0.08, 0.13)) {
      val r = film(axis, margin = margin) { t -> 12 * deg * sin(2 * PI * 1.3 * t) + 4 * shake(t) }
      assertTrue("axis $axis: ${r.border}", r.border < 0.005)
    }
  }

  @Test fun withoutAGyroscopeItOnlyCuts() {
    val m = ShakePath().correct(shot(1_000_000_000L))
    val x = (m[0] * 1 + m[3] * 1 + m[6]) / (m[2] + m[5] + m[8])
    assertEquals(0.92f, x, 1e-4f)
  }

  @Test fun aBreakInTheValuesDoesNotJump() {
    val path = ShakePath()
    for (t in 0..60) path.turned(t * 5_000_000L, 0.2f, 0f, 0f)
    path.correct(shot(200_000_000L))
    path.turned(2_000_000_000L, 0.2f, 0f, 0f)
    for (t in 1..30) path.turned(2_000_000_000L + t * 5_000_000L, 0f, 0f, 0f)
    val m = path.correct(shot(2_050_000_000L))
    assertEquals(0.5f, (m[0] * 0.5f + m[3] * 0.5f + m[6]) / (m[2] * 0.5f + m[5] * 0.5f + m[8]), 0.002f)
  }
}
