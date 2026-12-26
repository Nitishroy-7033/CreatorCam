package expo.modules.cameralooks

import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.sin
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class LoudnessTest {
  /** One piece as the recorder makes it: 1024 moments, left and right. */
  private fun tone(left: Int, right: Int = left) = ByteArray(4096).also { bytes ->
    val out = ByteBuffer.wrap(bytes).order(ByteOrder.nativeOrder()).asShortBuffer()
    for (i in 0 until 1024) {
      val wave = sin(2 * PI * i * 440 / 48_000)
      out.put((wave * left).toInt().toShort())
      out.put((wave * right).toInt().toShort())
    }
  }

  private fun read(bytes: ByteArray) = ShortArray(bytes.size / 2).also { ByteBuffer.wrap(bytes).order(ByteOrder.nativeOrder()).asShortBuffer().get(it) }
  private fun peak(bytes: ByteArray) = read(bytes).maxOf { abs(it.toInt()) }

  @Test fun `normal stereo sound is not touched`() {
    val piece = tone(20_000, 5_000)
    val before = piece.copyOf()
    Loudness(1f, true).apply(piece)
    assertArrayEquals(before, piece)
  }

  @Test fun `quiet sound becomes twice as loud`() {
    val piece = tone(5_000)
    Loudness(2f, true).apply(piece)
    assertEquals(10_000.0, peak(piece).toDouble(), 20.0)
  }

  @Test fun `low makes it half as loud`() {
    val piece = tone(20_000)
    Loudness(0.5f, true).apply(piece)
    assertEquals(10_000.0, peak(piece).toDouble(), 20.0)
  }

  @Test fun `loud sound keeps its shape and never flips over`() {
    val loud = Loudness(2f, true)
    repeat(20) {
      val before = read(tone(32_000))
      val piece = tone(32_000)
      loud.apply(piece)
      val after = read(piece)
      for (i in before.indices) assertTrue("sign flipped at $i", before[i] * after[i] >= 0)
      assertTrue(peak(piece) <= 32_767)
      if (it > 0) assertTrue("the limiter had time", peak(piece) <= 29_000)
    }
  }

  @Test fun `after a bang the loudness comes back`() {
    val loud = Loudness(2f, true)
    loud.apply(tone(32_000))
    val soon = tone(5_000).also { loud.apply(it) }
    assertTrue("not at once", peak(soon) < 6_000)
    var last = soon
    repeat(100) { last = tone(5_000).also { p -> loud.apply(p) } }
    assertEquals(10_000.0, peak(last).toDouble(), 20.0)
  }

  @Test fun `without stereo both sides are the same`() {
    val piece = tone(10_000, 2_000)
    Loudness(1f, false).apply(piece)
    val all = read(piece)
    for (i in all.indices step 2) assertEquals(all[i], all[i + 1])
    assertEquals(6_000.0, peak(piece).toDouble(), 5.0)
  }
}
