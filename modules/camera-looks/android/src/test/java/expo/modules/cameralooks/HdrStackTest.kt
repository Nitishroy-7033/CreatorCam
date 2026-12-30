package expo.modules.cameralooks

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class HdrStackTest {
  @Test fun `two stops darker and brighter, from where the brightness is now`() {
    assertEquals(listOf(-20, 20), HdrStack.plan(0, -20, 20, 0.1f, false))
    assertEquals(listOf(-6, 6), HdrStack.plan(0, -12, 12, 1 / 3f, false))
    assertEquals(listOf(-15, 20), HdrStack.plan(5, -20, 20, 0.1f, false))
  }

  @Test fun `no brighter photo in the dark, or when it would be nearly the same`() {
    assertEquals(listOf(-20), HdrStack.plan(0, -20, 20, 0.1f, true))
    assertEquals(listOf(-5), HdrStack.plan(15, -20, 20, 0.1f, false))
  }

  private fun pixels(vararg parts: Pair<Int, Int>) = parts.flatMap { (level, count) -> List(count * 3) { level.toByte() } }.toByteArray()

  @Test fun `more photos only when there is something too bright or too dark`() {
    assertEquals(false to false, HdrStack.help(pixels(120 to 1000)))
    assertEquals(true to false, HdrStack.help(pixels(120 to 980, 250 to 20)))
    assertEquals(false to true, HdrStack.help(pixels(120 to 900, 10 to 100)))
    assertEquals(false to false, HdrStack.help(pixels(120 to 999, 250 to 1)))
  }

  @Test fun `a red lamp counts as too bright although it is not white`() {
    assertEquals(true, HdrStack.help(ByteArray(3000) { if (it % 3 == 2) 250.toByte() else 60 }).first)
  }

  @Test fun `nothing for a camera that cannot change its brightness`() {
    assertEquals(emptyList<Int>(), HdrStack.plan(0, 0, 0, 0f, false))
    assertEquals(emptyList<Int>(), HdrStack.plan(0, 0, 0, 0.1f, false))
  }

  @Test fun `the same photo at half the brightness is matched back`() {
    val dark = FloatArray(256) { if (it in 10..110) 5f + it else 0f }
    val bright = FloatArray(256).also { b -> for (i in 10..110) b[i * 2] = dark[i] }
    val table = HdrStack.match(dark, bright)
    for (i in 10..110) assertEquals(i * 2, table[i])
    assertTrue(table.toList().zipWithNext().all { (a, b) -> a <= b })
  }

  @Test fun `parts that are white in the brighter photo all become white`() {
    val dark = FloatArray(256) { if (it in 100..199) 1f else 0f }
    val bright = FloatArray(256).also { it[180] = 50f; it[255] = 50f }
    val table = HdrStack.match(dark, bright)
    assertEquals(180, table[120])
    assertEquals(255, table[160])
    assertEquals(255, table[199])
  }

  @Test fun `the darker photo keeps the light of the normal one and only white is spread out`() {
    val match = IntArray(256) { minOf(255, it * 4) }
    val table = HdrStack.likeNormal(match)
    for (i in 0..52) assertEquals(match[i], table[i])
    assertTrue(table[60] < 255)
    assertEquals(255, table[255])
    assertTrue(table.toList().zipWithNext().all { (a, b) -> a <= b })
  }

  @Test fun `a scene without white is left as it is`() {
    val match = IntArray(256) { it / 2 }
    assertEquals(match.toList(), HdrStack.likeNormal(match).toList())
  }

  @Test fun `only deep shadows are lifted`() {
    val match = IntArray(256) { it * it / 255 }
    val table = HdrStack.liftShadows(match)
    assertTrue(table[60] > match[60])
    for (i in 180..255) assertEquals(match[i], table[i])
    assertTrue(table.toList().zipWithNext().all { (a, b) -> a <= b })
  }
}
