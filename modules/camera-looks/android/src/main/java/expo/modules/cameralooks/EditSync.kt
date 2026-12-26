package expo.modules.cameralooks

import android.content.Context
import android.net.Uri
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.ln
import kotlin.math.sin
import kotlin.math.sqrt

/**
 * Finds how two recordings of the same moment fit on each other, for example a camera clip and a voice recorder.
 * First the changes of loudness in several pitch ranges are compared: those stay the same with another microphone or
 * another volume. Then the sound itself is compared around that place, which gives a place within a millisecond or so.
 */
object EditSync {
  private const val RATE = 8000
  private const val HOP = 80 // samples in one step of 10 ms
  private const val WINDOW = 256
  private const val LONGEST = 40 * 60 // seconds of a file that are used
  private const val FINE = 32768 // samples compared in the second step
  private val EDGES = intArrayOf(5, 8, 12, 17, 24, 34, 48, 68, 118) // of the pitch ranges, in steps of 31 Hz

  /** `offset`: how many seconds later a moment is in b than in a. `score`: how far the match stands out from all other places. */
  class Match(val offset: Double, val score: Double)

  suspend fun match(context: Context, a: Uri, b: Uri): Match = coroutineScope {
    val second = async { listen(context, b) }
    match(listen(context, a), second.await())
  }

  /** The whole sound as one channel with 8000 values a second. */
  private fun listen(context: Context, uri: Uri): FloatArray {
    var sum = FloatArray(RATE * 60)
    var many = IntArray(sum.size)
    var last = 0
    val found = EditMedia.decode(context, uri) { sound, time, rate, channels ->
      val count = sound.size / channels
      val most = ((time + count.toDouble() / rate) * RATE).toInt() + 1
      if (most >= LONGEST * RATE) return@decode false
      while (most >= sum.size) {
        sum = sum.copyOf(sum.size * 2)
        many = many.copyOf(sum.size)
      }
      // This runs for every value of the sound, so it is kept as light as possible. One channel is enough.
      val all = sum
      val amount = many
      val step = RATE.toDouble() / rate
      var at = time * RATE
      var i = 0
      while (i < sound.size) {
        val place = at.toInt()
        if (at >= 0) {
          all[place] += sound[i].toFloat()
          amount[place]++
        }
        at += step
        i += channels
      }
      if (most - 2 > last) last = most - 2
      true
    }
    if (!found) throw LookFailedException("This clip has no sound")
    return FloatArray(last + 1) { if (many[it] > 1) sum[it] / many[it] else sum[it] }
  }

  fun match(a: FloatArray, b: FloatArray): Match {
    val steps = minOf(a.size, b.size) / HOP
    if (steps < 100) throw LookFailedException("The sound is too short to compare")
    val fa = changes(a)
    val fb = changes(b)
    val na = fa[0].size
    val nb = fb[0].size
    // Every shift at once: a product of the two spectra is a comparison at all places.
    val size = powerOf2(na + nb)
    val re = DoubleArray(size)
    val im = DoubleArray(size)
    for (band in fa.indices) {
      val ar = DoubleArray(size) { if (it < na) fa[band][it] else 0.0 }
      val ai = DoubleArray(size) { if (it < nb) fb[band][it] else 0.0 } // two real rows in one transform
      fft(ar, ai, false)
      for (k in 0 until size) {
        val m = (size - k) and (size - 1)
        val xr = (ar[k] + ar[m]) / 2
        val xi = (ai[k] - ai[m]) / 2
        val yr = (ai[k] + ai[m]) / 2
        val yi = (ar[m] - ar[k]) / 2
        re[k] += xr * yr + xi * yi
        im[k] += xr * yi - xi * yr
      }
    }
    fft(re, im, true)

    // A short overlap gives a high value by chance, so each place is judged by how much overlaps there.
    val least = minOf(300, steps / 2)
    val from = least - na
    val to = nb - least
    fun at(lag: Int) = re[(lag + size) and (size - 1)] / sqrt((minOf(na, nb - lag) - maxOf(0, -lag)).toDouble())
    var best = from
    var sum = 0.0
    var squares = 0.0
    for (lag in from..to) {
      val v = at(lag)
      sum += v
      squares += v * v
      if (v > at(best)) best = lag
    }
    val count = to - from + 1
    val mean = sum / count
    val spread = sqrt((squares / count - mean * mean).coerceAtLeast(1e-12))
    val score = (at(best) - mean) / spread
    return Match(fine(a, b, best * HOP) / RATE.toDouble(), score)
  }

  /** How the loudness changes in each pitch range, in steps of 10 ms, all with the same weight. */
  private fun changes(sound: FloatArray): List<DoubleArray> {
    val steps = maxOf(1, (sound.size - WINDOW) / HOP)
    val bands = EDGES.size - 1
    val loud = Array(bands) { DoubleArray(steps) }
    val shape = DoubleArray(WINDOW) { 0.5 - 0.5 * cos(2 * PI * it / WINDOW) }
    val re = DoubleArray(WINDOW)
    val im = DoubleArray(WINDOW)
    for (s in 0 until steps) {
      for (i in 0 until WINDOW) {
        re[i] = sound[s * HOP + i] * shape[i]
        im[i] = 0.0
      }
      fft(re, im, false)
      for (band in 0 until bands) for (k in EDGES[band] until EDGES[band + 1]) loud[band][s] += re[k] * re[k] + im[k] * im[k]
    }
    return loud.map { row ->
      val floor = row.average() * 1e-3 + 1e-9 // silence must not count as a big change
      val log = DoubleArray(steps) { ln(row[it] + floor) }
      val change = DoubleArray(steps) { if (it < 2) 0.0 else log[it] - log[it - 2] }
      val mean = change.average()
      val spread = sqrt(change.sumOf { (it - mean) * (it - mean) } / steps).coerceAtLeast(1e-9)
      DoubleArray(steps) { ((change[it] - mean) / spread).coerceIn(-4.0, 4.0) }
    }
  }

  /** The exact shift in samples, near `rough`. */
  private fun fine(a: FloatArray, b: FloatArray, rough: Int): Int {
    val start = maxOf(0, -rough)
    val end = minOf(a.size, b.size - rough)
    val part = minOf(FINE, end - start)
    if (part < 2000) return rough
    // The loudest parts of what overlaps say the most.
    val loud = (start..(end - part) step part).map { s -> s to (s until s + part).sumOf { abs(a[it]).toDouble() * abs(b[it + rough]) } }.sortedByDescending { it.second }.take(4)
    val size = powerOf2(part * 2)
    val re = DoubleArray(size)
    val im = DoubleArray(size)
    for ((s, _) in loud) {
      val ar = DoubleArray(size) { if (it < part) a[s + it].toDouble() else 0.0 }
      val ai = DoubleArray(size) { if (it < part) b[s + rough + it].toDouble() else 0.0 }
      fft(ar, ai, false)
      for (k in 1 until size / 2) {
        val pitch = k.toDouble() * RATE / size
        if (pitch < 120 || pitch > 3600) continue
        val m = size - k
        val xr = (ar[k] + ar[m]) / 2
        val xi = (ai[k] - ai[m]) / 2
        val yr = (ai[k] + ai[m]) / 2
        val yi = (ar[m] - ar[k]) / 2
        val pr = xr * yr + xi * yi
        val pi = xr * yi - xi * yr
        // Only when each pitch arrives counts, not how loud it is: two microphones never hear the same loudness.
        val h = hypot(pr, pi).coerceAtLeast(1e-9)
        re[k] += pr / h
        im[k] += pi / h
        re[m] += pr / h
        im[m] -= pi / h
      }
    }
    fft(re, im, true)
    val around = 2 * HOP
    val best = (-around..around).maxByOrNull { re[(it + size) and (size - 1)] } ?: 0
    val noise = sqrt((0 until size).sumOf { re[it] * re[it] } / size)
    // With an unclear result the rough place is better than a wrong exact one.
    return if (re[(best + size) and (size - 1)] > 6 * noise) rough + best else rough
  }

  private fun powerOf2(n: Int): Int {
    var size = 1
    while (size < n) size *= 2
    return size
  }

  /** The usual fast Fourier transform, in place. */
  private fun fft(re: DoubleArray, im: DoubleArray, back: Boolean) {
    val n = re.size
    var j = 0
    for (i in 1 until n) {
      var bit = n shr 1
      while (j and bit != 0) {
        j = j xor bit
        bit = bit shr 1
      }
      j = j or bit
      if (i < j) {
        val r = re[i]; re[i] = re[j]; re[j] = r
        val m = im[i]; im[i] = im[j]; im[j] = m
      }
    }
    val table = if (n == WINDOW) SMALL else turns(n)
    var length = 2
    while (length <= n) {
      val half = length / 2
      val step = n / length
      var i = 0
      while (i < n) {
        for (k in 0 until half) {
          val c = table[2 * k * step]
          val s = if (back) table[2 * k * step + 1] else -table[2 * k * step + 1]
          val p = i + k
          val q = p + half
          val r = re[q] * c - im[q] * s
          val m = re[q] * s + im[q] * c
          re[q] = re[p] - r
          im[q] = im[p] - m
          re[p] += r
          im[p] += m
        }
        i += length
      }
      length *= 2
    }
    if (back) for (i in 0 until n) {
      re[i] /= n.toDouble()
      im[i] /= n.toDouble()
    }
  }

  private fun turns(n: Int) = DoubleArray(n) { if (it % 2 == 0) cos(2 * PI * (it / 2) / n) else sin(2 * PI * (it / 2) / n) }
  private val SMALL = turns(WINDOW)
}
