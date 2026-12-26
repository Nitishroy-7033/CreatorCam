package expo.modules.cameralooks

import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.abs
import kotlin.math.tanh

/**
 * Makes recorded sound louder or softer, piece by piece. Loud moments are turned down in time, because sound that is
 * simply cut off at the top crackles. Works on 16-bit sound with two channels.
 */
class Loudness(private val gain: Float, private val stereo: Boolean) {
  private var now = gain

  fun apply(piece: ByteArray) {
    val sound = ByteBuffer.wrap(piece).order(ByteOrder.nativeOrder()).asShortBuffer()
    val count = sound.limit()
    if (!stereo) for (i in 0 until count - 1 step 2) {
      // Both sides get the same, so the file still has two channels and clips can be joined.
      val middle = ((sound[i] + sound[i + 1]) / 2).toShort()
      sound.put(i, middle)
      sound.put(i + 1, middle)
    }
    if (gain == 1f) return
    var peak = 1
    for (i in 0 until count) peak = maxOf(peak, abs(sound[i].toInt()))
    val fits = minOf(gain, TOP / peak)
    // Down at once, up slowly: quick jumps in loudness would be heard as pumping.
    val next = if (fits < now) fits else minOf(fits, now * 1.01f)
    val slope = count / 4
    for (i in 0 until count) {
      val g = if (i < slope) now + (next - now) * i / slope else next
      sound.put(i, soften(sound[i] * g).toInt().toShort())
    }
    now = next
  }

  /** Only the first moments of a sudden loud sound still come out too high. They are bent instead of cut. */
  private fun soften(value: Float): Float {
    val size = abs(value)
    if (size <= TOP) return value
    val bent = TOP + (MOST - TOP) * tanh((size - TOP) / (MOST - TOP))
    return if (value < 0) -bent else bent
  }

  private companion object {
    const val MOST = 32_767f
    const val TOP = 29_000f
  }
}
