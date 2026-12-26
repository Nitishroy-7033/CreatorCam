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
}
