package expo.modules.cameralooks

import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.exp
import kotlin.math.sin
import kotlin.math.sqrt

/** What the camera was like for one picture. Times are in nanoseconds. */
class Shot(
  /** When the first line of the sensor began to collect light. */
  val start: Long,
  val exposure: Long,
  /** How much later the last line of this picture begins than the first one, and the first one after `start`. */
  val lines: Long,
  val before: Long,
  /** The distance to the lens when the picture's long side counts as 1, zoom included. */
  val focal: Double,
  /** The picture's short side when its long side counts as 1. */
  val short: Double,
  val front: Boolean,
  /** Which sensor line a point is on: `lineX * x + lineY * y + line0`, 0 for the first and 1 for the last. */
  val lineX: Double,
  val lineY: Double,
  val line0: Double,
)

/**
 * Takes the hand shake out of a video. The gyroscope says how the phone was turned at every moment. From that comes a
 * calmer path, and every picture is turned from where the phone really pointed to where the calm path points.
 *
 * A sensor reads a picture line by line, so a shake also bends it. That is why every picture gets `LINES` corrections
 * from its first line to its last, not one.
 *
 * All turns are in the phone's own axes: x to the right, y up, z out of the screen. No Android classes, so it can be
 * tested on a computer. Use it from one thread.
 */
class ShakePath {
  /** Share of the picture that may be cut away on each side. */
  var margin = 0.08

  private val times = LongArray(SIZE)
  private val turns = Array(SIZE) { doubleArrayOf(1.0, 0.0, 0.0, 0.0) }
  private var count = 0 // all values ever taken; the ring keeps the last SIZE
  private var speed = DoubleArray(3)

  private var calm: DoubleArray? = null
  private var lastShot = 0L
  private var busy = 0.0
  private var focalBefore = 0.0

  /**
   * After `correct`: takes a place in the finished picture to where the same thing was in the finished picture before
   * it. One 3x3 matrix, column by column. Null when there is none before it.
   */
  var moved: FloatArray? = null
    private set

  /** One gyroscope value, in radians a second. */
  fun turned(time: Long, x: Float, y: Float, z: Float) {
    val new = doubleArrayOf(x.toDouble(), y.toDouble(), z.toDouble())
    if (count > 0) {
      val before = (count - 1) % SIZE
      val gap = time - times[before]
      if (gap <= 0) return
      val at = count % SIZE
      if (gap > LOST) forget() // the calm path cannot know what happened in between
      val s = gap / 1e9 / 2
      val ax = (new[0] + speed[0]) * s
      val ay = (new[1] + speed[1]) * s
      val az = (new[2] + speed[2]) * s
      times[at] = time
      turns[at] = times(turns[before], turn(ax, ay, az))
    } else times[0] = time
    speed = new
    count++
  }

  /** A new camera or a break: the calm path starts again where the phone points then. */
  fun forget() {
    calm = null
    busy = 0.0
  }

  /**
   * The corrections for one picture: `LINES` matrices of 3x3, column by column as OpenGL wants them. Each takes a
   * point of the finished picture (x to the right, y up, both 0 to 1) to the point of the camera picture to show there.
   * Without gyroscope values for that moment it only cuts the edges.
   */
  fun correct(shot: Shot): FloatArray {
    val out = FloatArray(LINES * 9)
    moved = null
    val first = shot.start + shot.before + shot.exposure / 2
    val middle = first + shot.lines / 2
    val real = Array(LINES) { at(first + shot.lines * it / (LINES - 1)) }
    val here = at(middle)
    if (here == null || real.any { it == null }) {
      forget()
      for (i in 0 until LINES) matrix(SAME, shot, out, i)
      return out
    }
    val lines = Array(LINES) { back(real[it]!!) }
    var path = calm
    val step = (shot.start - lastShot) / 1e9
    lastShot = shot.start
    if (path == null || step <= 0 || step > 0.5) {
      path = here
      busy = 0.0
    } else {
      val before = path
      // The nearer the calm path is to the edge, the faster it follows. This looks at the last second or so. Reacting
      // to every single shake would let the shake back in.
      val used = used(lines, here, path, shot).coerceIn(0.0, 1.0)
      busy += (used - busy) * (1 - exp(-step / if (used > busy) 0.1 else 1.5))
      val room = (1 - busy).coerceIn(0.0, 1.0)
      val slow = FAST + (SLOW - FAST) * room * room
      // The picture reaches us later than the gyroscope, so a little of what comes next is already known.
      val goal = at(minOf(middle + AHEAD, times[(count - 1) % SIZE])) ?: here
      path = between(path, goal, 1 - exp(-step / slow))
      if (used(lines, here, path, shot) > 1) {
        var good = 0.0
        var bad = 1.0
        repeat(12) {
          val half = (good + bad) / 2
          if (used(lines, here, between(here, path, half), shot) <= 1) good = half else bad = half
        }
        path = between(here, path, good)
      }
      moved = moved(before, path, shot)
    }
    calm = path
    focalBefore = shot.focal
    for (i in 0 until LINES) matrix(rotation(times(lines[i], path)), shot, out, i)
    return out
  }

  /** How much of the margin this calm path needs: 1 when a corner of the finished picture touches the edge. */
  private fun used(lines: Array<DoubleArray>, here: DoubleArray, path: DoubleArray, shot: Shot): Double {
    val keep = 1 - 2 * margin
    val side = if (shot.front) 1.0 else -1.0
    val middle = rotation(times(back(here), path))
    val all = Array(LINES) { rotation(times(lines[it], path)) }
    val p = DoubleArray(2)
    var most = 0.0
    for (i in 0..2) for (j in 0..2) {
      if (i == 1 && j == 1) continue
      val x = (i - 1) * shot.short / 2 * keep
      val y = (j - 1) / 2.0 * keep
      if (!see(middle, x, y, shot, side, p)) return 9.0
      val line = (shot.lineX * (p[0] / shot.short + 0.5) + shot.lineY * (p[1] + 0.5) + shot.line0).coerceIn(0.0, 1.0)
      if (!see(all[(line * (LINES - 1) + 0.5).toInt()], x, y, shot, side, p)) return 9.0
      most = maxOf(most, (abs(p[0]) / (shot.short / 2) - keep) / (1 - keep), (abs(p[1]) * 2 - keep) / (1 - keep))
    }
    return most / 0.97 // a little left over for what lies between two lines
  }

  private fun see(m: DoubleArray, x: Double, y: Double, shot: Shot, side: Double, to: DoubleArray): Boolean {
    val z = side * shot.focal
    val depth = side * (m[6] * x + m[7] * y + m[8] * z)
    if (depth <= 0.01) return false
    to[0] = (m[0] * x + m[1] * y + m[2] * z) * shot.focal / depth
    to[1] = (m[3] * x + m[4] * y + m[5] * z) * shot.focal / depth
    return true
  }

  /** Writes the turn `m` as a matrix between places in the finished and in the camera picture. */
  private fun matrix(m: DoubleArray, shot: Shot, out: FloatArray, index: Int, focalTo: Double = shot.focal) {
    val keep = 1 - 2 * margin
    val side = if (shot.front) 1.0 else -1.0
    val f = shot.focal
    val s = shot.short
    for (col in 0..2) {
      // Where this column of "place to direction" points
      val x = if (col == 0) keep * s else if (col == 2) -0.5 * keep * s else 0.0
      val y = if (col == 1) keep else if (col == 2) -0.5 * keep else 0.0
      val z = if (col == 2) side * f else 0.0
      val dx = m[0] * x + m[1] * y + m[2] * z
      val dy = m[3] * x + m[4] * y + m[5] * z
      val depth = side * (m[6] * x + m[7] * y + m[8] * z)
      out[index * 9 + col * 3] = (dx * focalTo / s + depth / 2).toFloat()
      out[index * 9 + col * 3 + 1] = (dy * focalTo + depth / 2).toFloat()
      out[index * 9 + col * 3 + 2] = depth.toFloat()
    }
  }

  private fun moved(before: DoubleArray, now: DoubleArray, shot: Shot): FloatArray {
    val m = FloatArray(9)
    matrix(rotation(times(back(before), now)), shot, m, 0, focalBefore)
    // `matrix` ends in the whole camera picture. The finished one is only its middle.
    val keep = (1 - 2 * margin).toFloat()
    for (col in 0..2) for (row in 0..1) {
      val half = m[col * 3 + 2] / 2
      m[col * 3 + row] = (m[col * 3 + row] - half) / keep + half
    }
    return m
  }

  /** How the phone was turned in the middle of this picture, for a clip that is made steady later. */
  fun turnOf(shot: Shot): DoubleArray? = at(shot.start + shot.before + shot.exposure / 2 + shot.lines / 2)

  /** How the phone was turned at this moment, or null when that is not known. */
  private fun at(time: Long): DoubleArray? {
    if (count == 0) return null
    val oldest = maxOf(0, count - SIZE)
    val newest = count - 1
    if (time < times[oldest % SIZE]) return null
    if (time >= times[newest % SIZE]) return if (time - times[newest % SIZE] < LATE) turns[newest % SIZE] else null
    var low = oldest
    var high = newest
    while (high - low > 1) {
      val half = (low + high) / 2
      if (times[half % SIZE] <= time) low = half else high = half
    }
    val gap = times[high % SIZE] - times[low % SIZE]
    if (gap > LOST) return null
    return between(turns[low % SIZE], turns[high % SIZE], (time - times[low % SIZE]).toDouble() / gap)
  }

  companion object {
    const val LINES = 8
    private const val SIZE = 512 // about 2.5 seconds
    private const val LATE = 20_000_000L
    private const val LOST = 100_000_000L
    private const val AHEAD = 50_000_000L
    /** Seconds the calm path takes to follow, with all the room and with none left. */
    private const val SLOW = 1.2
    private const val FAST = 0.15
    private val SAME = doubleArrayOf(1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0)

    // Turns are quaternions: w, x, y, z.

    private fun turn(x: Double, y: Double, z: Double): DoubleArray {
      val angle = sqrt(x * x + y * y + z * z)
      if (angle < 1e-12) return doubleArrayOf(1.0, 0.0, 0.0, 0.0)
      val s = sin(angle / 2) / angle
      return doubleArrayOf(cos(angle / 2), x * s, y * s, z * s)
    }

    private fun times(a: DoubleArray, b: DoubleArray) = doubleArrayOf(
      a[0] * b[0] - a[1] * b[1] - a[2] * b[2] - a[3] * b[3],
      a[0] * b[1] + a[1] * b[0] + a[2] * b[3] - a[3] * b[2],
      a[0] * b[2] - a[1] * b[3] + a[2] * b[0] + a[3] * b[1],
      a[0] * b[3] + a[1] * b[2] - a[2] * b[1] + a[3] * b[0],
    )

    private fun back(a: DoubleArray) = doubleArrayOf(a[0], -a[1], -a[2], -a[3])

    private fun between(a: DoubleArray, b: DoubleArray, share: Double): DoubleArray {
      val same = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3] >= 0
      val c = DoubleArray(4) { a[it] + ((if (same) b[it] else -b[it]) - a[it]) * share }
      val long = sqrt(c[0] * c[0] + c[1] * c[1] + c[2] * c[2] + c[3] * c[3])
      for (i in 0..3) c[i] /= long
      return c
    }

    /** Row by row. */
    private fun rotation(q: DoubleArray): DoubleArray {
      val (w, x, y, z) = q
      return doubleArrayOf(
        1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w),
        2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w),
        2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y),
      )
    }
  }
}
