package expo.modules.cameralooks

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class ImproveTest {
  @Test fun `noise comes from the calm blocks, not from those with detail`() {
    val rough = FloatArray(100) { if (it < 40) 0.5f else 9f }
    assertEquals(0.5f, Improve.noiseOf(rough, FloatArray(100) { 120f }), 0.001f)
  }

  @Test fun `black and white blocks say nothing about noise`() {
    val rough = floatArrayOf(0f, 0f, 0f, 1.5f, 1.5f)
    assertEquals(1.5f, Improve.noiseOf(rough, floatArrayOf(5f, 250f, 255f, 100f, 120f)), 0.001f)
    assertEquals(0.6f, Improve.noiseOf(floatArrayOf(3f), floatArrayOf(2f)), 0.001f)
  }

  @Test fun `more noise gives more smoothing, within limits`() {
    assertEquals(3.0, Improve.smoothing(0f), 0.001)
    assertTrue(Improve.smoothing(0.9f) > Improve.smoothing(0.6f))
    assertEquals(24.0, Improve.smoothing(20f), 0.001)
  }

  @Test fun `the strips cover every row once`() {
    for ((rows, cols) in listOf(4064 to 3048, 8160 to 6120, 6120 to 8160, 100 to 100, 257 to 9000)) {
      assertEquals((0 until rows).toList(), Improve.strips(rows, cols).flatten())
    }
  }

  @Test fun `dark parts get more light, black and bright parts stay`() {
    val light = Improve.light(0.6f)
    assertEquals(1f, light[0], 0.001f)
    assertEquals(1f, light[8], 0.001f)
    assertEquals(1f, light[220], 0.002f)
    assertTrue(light[60] > 1.2f && light[60] < 1.3f)
    assertTrue(Improve.light(2f)[60] < light[60])
  }

  @Test fun `more light never turns light and dark around`() {
    for (noise in listOf(0.2f, 0.6f, 1f, 3f)) {
      val out = Improve.light(noise).mapIndexed { i, gain -> i * gain }
      assertTrue(out.zipWithNext().all { (a, b) -> b > a })
      assertEquals(255f, out.last(), 0.001f)
    }
  }
}
