package expo.modules.cameralooks

import java.io.ByteArrayInputStream
import java.io.DataInputStream
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class PhotoExtrasTest {
  @Test fun `the full size is used only where it helps`() {
    assertEquals(true, HdPhoto.worthIt(dark = false, zoom = 1f, torch = false, locked = false))
    assertEquals(true, HdPhoto.worthIt(dark = false, zoom = 2f, torch = false, locked = false))
    assertEquals(false, HdPhoto.worthIt(dark = false, zoom = 3f, torch = false, locked = false))
    assertEquals(false, HdPhoto.worthIt(dark = false, zoom = 0.6f, torch = false, locked = false))
    assertEquals(false, HdPhoto.worthIt(dark = true, zoom = 1f, torch = false, locked = false))
    assertEquals(false, HdPhoto.worthIt(dark = false, zoom = 1f, torch = true, locked = false))
    assertEquals(false, HdPhoto.worthIt(dark = false, zoom = 1f, torch = false, locked = true))
  }

  @Test fun `a photo waits for light, white and focus`() {
    // 2 is "ready" for all three states; 1 is still searching.
    assertEquals(true, HdPhoto.settled(2, 2, 2, false))
    assertEquals(false, HdPhoto.settled(1, 2, 2, false))
    assertEquals(false, HdPhoto.settled(2, 1, 2, false))
    assertEquals(false, HdPhoto.settled(2, 2, 1, false))
    assertEquals(false, HdPhoto.settled(2, 2, 2, true))
    assertEquals(true, HdPhoto.settled(null, null, null, false))
  }

  @Test fun `zoom keeps the middle`() {
    val r = Pictures.centre(8160, 6120, 0f, 2f)
    assertEquals(listOf(2040, 1530, 4080, 3060), listOf(r.x, r.y, r.width, r.height))
    val wide = Pictures.centre(6120, 8160, 9 / 16f, 2f)
    assertEquals(9 / 16.0, wide.width.toDouble() / wide.height, 0.001)
    assertEquals(4080, wide.height)
  }

  private fun bytes(vararg v: Int) = v.map { it.toByte() }.toByteArray()
  private val head = "Exif".toByteArray() + bytes(0, 0)

  /** Two entries: a camera maker, then "turn by 90" (6). */
  private val little = head + bytes('I'.code, 'I'.code, 42, 0, 8, 0, 0, 0, 2, 0, 0x0F, 1, 2, 0, 1, 0, 0, 0, 9, 9, 9, 9, 0x12, 1, 3, 0, 1, 0, 0, 0, 6, 0, 0, 0)
  private val big = head + bytes('M'.code, 'M'.code, 0, 42, 0, 0, 0, 8, 0, 2, 1, 0x0F, 0, 2, 0, 0, 0, 1, 9, 9, 9, 9, 1, 0x12, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0)

  @Test fun `only the turn is changed`() {
    for ((exif, at) in listOf(little to little.size - 4, big to big.size - 3)) {
      val wanted = exif.copyOf().also { it[at] = 1 }
      Heic.setUpright(exif)
      assertArrayEquals(wanted, exif)
    }
  }

  @Test fun `a turn stored in four bytes is changed too`() {
    val exif = head + bytes('M'.code, 'M'.code, 0, 42, 0, 0, 0, 8, 0, 1, 1, 0x12, 0, 4, 0, 0, 0, 1, 0, 0, 0, 0)
    val wanted = exif.copyOf().also { it[it.size - 1] = 1 }
    Heic.setUpright(exif)
    assertArrayEquals(wanted, exif)
  }

  private fun jpeg(vararg blocks: Pair<Int, ByteArray>) = bytes(0xFF, 0xD8) +
    blocks.fold(ByteArray(0)) { all, (marker, b) -> all + bytes(0xFF, marker, (b.size + 2) shr 8, (b.size + 2) and 0xFF) + b } + bytes(0xFF, 0xDA, 0, 2)

  @Test fun `the details are found behind other blocks`() {
    val file = jpeg(0xE0 to ByteArray(14), 0xE1 to "http://ns.adobe.com/xap".toByteArray(), 0xE1 to little)
    assertArrayEquals(little, Heic.exifBlock(DataInputStream(ByteArrayInputStream(file))))
  }

  @Test fun `a photo without details gives none`() {
    assertNull(Heic.exifBlock(DataInputStream(ByteArrayInputStream(jpeg(0xE0 to ByteArray(14))))))
  }

  @Test fun `degrees are clockwise from upright`() {
    assertEquals(0.0, Tilt.degrees(0f, 9.8f)!!, 0.01)
    assertEquals(90.0, Tilt.degrees(-9.8f, 0f)!!, 0.01)
    assertEquals(-90.0, Tilt.degrees(9.8f, 0f)!!, 0.01)
    assertEquals(10.0, Tilt.degrees(-1.7017f, 9.6511f)!!, 0.01)
    assertNull("lying flat", Tilt.degrees(0.2f, 0.3f))
  }
}
