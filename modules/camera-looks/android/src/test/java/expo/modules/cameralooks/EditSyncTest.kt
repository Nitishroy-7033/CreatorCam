package expo.modules.cameralooks

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.Random
import kotlin.math.PI
import kotlin.math.sin

class EditSyncTest {
  /** Something like speech: short tones of changing pitch and loudness with pauses. */
  private fun talk(seconds: Int, seed: Long): FloatArray {
    val chance = Random(seed)
    val out = FloatArray(seconds * 8000)
    var at = 0
    while (at < out.size) {
      val length = 600 + chance.nextInt(2400)
      val loud = if (chance.nextInt(4) == 0) 0f else 1000f + chance.nextInt(9000)
      val pitch = 110 + chance.nextInt(160)
      val tone = 3 + chance.nextInt(12)
      for (i in at until minOf(out.size, at + length)) {
        val t = i / 8000.0
        val rise = sin(PI * (i - at) / length)
        out[i] = (loud * rise * (sin(2 * PI * pitch * t) + 0.6 * sin(2 * PI * pitch * tone * t) + 0.2 * chance.nextGaussian())).toFloat()
      }
      at += length
    }
    return out
  }

  /** The same sound with another microphone: quieter, duller, with an echo and noise. */
  private fun far(sound: FloatArray, noise: Float, seed: Long): FloatArray {
    val chance = Random(seed)
    var dull = 0f
    return FloatArray(sound.size) { i ->
      dull += (sound[i] - dull) * 0.5f
      0.15f * dull + (if (i > 700) 0.06f * sound[i - 700] else 0f) + noise * chance.nextGaussian().toFloat()
    }
  }

  @Test fun `finds the place in a longer recording`() {
    val all = talk(90, 1)
    val clip = all.copyOfRange(30 * 8000 + 333, 45 * 8000)
    for (noise in listOf(50f, 300f)) {
      val m = EditSync.match(clip, far(all, noise, 2))
      assertEquals(30 + 333 / 8000.0, m.offset, 0.003)
      println("noise $noise score ${m.score}")
      assertTrue(m.score > 8)
    }
  }

  @Test fun `works both ways and when each has a part the other misses`() {
    val all = talk(60, 3)
    val a = all.copyOfRange(0, 35 * 8000)
    val b = far(all, 80f, 4).copyOfRange(20 * 8000, 60 * 8000)
    val m = EditSync.match(a, b)
    assertEquals(-20.0, m.offset, 0.003)
    assertEquals(20.0, EditSync.match(b, a).offset, 0.003)
    assertTrue(m.score > 8)
  }

  @Test fun `other sounds give a low score`() {
    for (seed in 10L..16L) {
      val m = EditSync.match(talk(20, seed), talk(80, seed + 100))
      println("other $seed score ${m.score}")
      assertTrue("score ${m.score}", m.score < 7)
    }
  }
}
