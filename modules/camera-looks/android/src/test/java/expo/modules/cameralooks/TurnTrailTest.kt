package expo.modules.cameralooks

import java.io.File
import java.nio.ByteBuffer
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class TurnTrailTest {
  private fun trail(count: Int) = TurnTrail(90, true, 0.5625, 1.0).apply { repeat(count) { add(it * 33_000_000L, it * 33_000_000L, doubleArrayOf(1.0, 0.0, 0.0, 0.0), 0.8, it % 2 == 1) } }

  @Test
  fun keepsAllValuesAlsoWhenItGrows() {
    val box = trail(4000).box()!!
    val b = ByteBuffer.wrap(box)
    assertEquals(box.size, b.getInt(0))
    assertEquals("uuidOneClickTurns001", String(box, 4, 20))
    assertEquals(listOf(1, 90, 1), listOf(b.getInt(24), b.getInt(28), b.getInt(32)))
    assertEquals(4000, b.getInt(44))
    assertEquals(3999 * 0.033f, b.getFloat(48 + 3999 * 24), 1e-3f)
    assertEquals(-0.8f, b.getFloat(48 + 3999 * 24 + 4), 1e-6f)
    // OneClick reads this file in its own test: tests/turns.test.ts
    System.getenv("ONECLICK_TRAIL")?.let { File(it).writeBytes(box) }
  }

  @Test
  fun aPauseStartsANewTake() {
    val trail = TurnTrail(0, false, 0.5625, 1.0)
    val still = doubleArrayOf(1.0, 0.0, 0.0, 0.0)
    listOf(0L to 0L, 33L to 33L, 66L to 5_000L, 99L to 5_033L).forEach { (at, taken) -> trail.add(at * 1_000_000, taken * 1_000_000, still, 0.8, false) }
    val b = ByteBuffer.wrap(trail.box()!!)
    assertEquals(listOf(0f, 0.033f, -0.066f, 0.099f), (0..3).map { b.getFloat(48 + it * 24) })
  }

  @Test
  fun aSteadyClipHasNone() {
    assertNull(trail(100).apply { spoil() }.box())
    assertNull(trail(2).box())
  }

  @Test
  fun goesBehindTheVideo() {
    val file = File.createTempFile("trail", ".mp4")
    file.writeBytes(byteArrayOf(1, 2, 3))
    trail(3).addTo(file)
    assertArrayEquals(byteArrayOf(1, 2, 3), file.readBytes().copyOf(3))
    assertEquals(3 + 48 + 3 * 24, file.length().toInt())
    file.delete()
  }
}
