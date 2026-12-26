package expo.modules.cameralooks

import java.io.File
import java.nio.ByteBuffer
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test

class SavedFilesTest {
  private fun box(type: String, vararg parts: ByteArray): ByteArray {
    val size = 8 + parts.sumOf { it.size }
    return ByteBuffer.allocate(size).putInt(size).put(type.toByteArray(Charsets.ISO_8859_1)).apply { parts.forEach { put(it) } }.array()
  }

  private fun text(b: ByteArray) = String(b, Charsets.ISO_8859_1)
  private fun file(vararg parts: ByteArray) = File.createTempFile("clip", ".mp4").apply { deleteOnExit(); parts.forEach { appendBytes(it) } }

  private val head = box("ftyp", "isom".toByteArray())
  private val track = box("trak", ByteArray(20) { 7 })
  private val pictures = box("mdat", ByteArray(50) { it.toByte() })

  @Test fun `the pictures stay where they are and the old details become free space`() {
    for (parts in listOf(listOf(head, pictures, box("moov", track)), listOf(head, box("moov", track), pictures))) {
      val f = file(*parts.toTypedArray())
      val before = f.readBytes()
      Place.tagVideo(f, 12.9716, 77.5946)
      val after = f.readBytes()
      val old = text(before).indexOf("moov")
      assertEquals("free", text(after).substring(old, old + 4))
      assertArrayEquals(before.copyOfRange(0, old), after.copyOfRange(0, old))
      assertArrayEquals(before.copyOfRange(old + 4, before.size), after.copyOfRange(old + 4, before.size))
      assertArrayEquals(Place.withPlace(box("moov", track), 12.9716, 77.5946), after.copyOfRange(before.size, after.size))
    }
  }

  @Test fun `south and west are written with a minus and full width`() {
    val made = text(Place.withPlace(box("moov", track), -3.5, -8.25))
    assertEquals("-03.5000-008.2500/", made.substring(made.indexOf("\u00A9xyz") + 8))
  }

  @Test fun `other user data stays and an earlier place is replaced`() {
    val name = box("name", "clip".toByteArray())
    val once = Place.withPlace(box("moov", track, box("udta", name, ByteArray(4))), 1.0, 2.0)
    val twice = Place.withPlace(once, 3.0, 4.0)
    assertArrayEquals(Place.withPlace(box("moov", track, box("udta", name)), 3.0, 4.0), twice)
    assertEquals(once.size, twice.size)
  }

  @Test fun `an unknown file is left as it was`() {
    val f = file(head, pictures, ByteArray(9) { 1 })
    val before = f.readBytes()
    assertThrows(LookFailedException::class.java) { Place.tagVideo(f, 1.0, 2.0) }
    assertArrayEquals(before, f.readBytes())
  }

  /** Follows the four corners of the text from the frame to what the viewer sees. */
  @Test fun `the text is upright at the bottom left whichever way the frame is turned`() {
    val markW = 40
    val markH = 10
    for (turned in listOf(0, 90, 180, 270)) {
      val s = Stamp.spot(200, 100, turned, markW, markH)
      val sideways = turned % 180 != 0
      val seenHeight = if (sideways) 200 else 100
      for ((x, y) in listOf(0f to 0f, 1f to 0f, 0f to 1f, 1f to 1f)) {
        val fx = s.x + x * s.width
        val down = 100 - (s.y + y * s.height)
        val (seenX, seenY) = when (turned) {
          90 -> 100 - down to fx
          180 -> 200 - fx to 100 - down
          270 -> down to 200 - fx
          else -> fx to down
        }
        val u = s.turn[0] * x + s.turn[4] * y + s.turn[12]
        val v = s.turn[1] * x + s.turn[5] * y + s.turn[13]
        assertEquals("across at $turned", 4 + u * markW, seenX, 0.01f)
        assertEquals("down at $turned", seenHeight - 3 - markH + v * markH, seenY, 0.01f)
      }
    }
  }
}
