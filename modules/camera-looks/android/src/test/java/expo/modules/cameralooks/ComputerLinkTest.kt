package expo.modules.cameralooks

import java.io.ByteArrayOutputStream
import java.util.Base64
import java.util.zip.ZipEntry
import java.util.zip.ZipInputStream
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeNotNull
import org.junit.Test

class ComputerLinkTest {
  @Test fun `the zip has the files as they are`() {
    val data = ByteArray(700_000) { (it * 7).toByte() }
    val out = ByteArrayOutputStream()
    var moved = 0
    Handoff.zip(listOf(Handoff.Part("creatorcam.json", 2) { "{}".byteInputStream() }, Handoff.Part("media/0", data.size.toLong()) { data.inputStream() }), out) { moved += it }
    assertEquals(data.size + 2, moved)
    ZipInputStream(out.toByteArray().inputStream()).use { zip ->
      assertEquals("creatorcam.json", zip.nextEntry.name)
      val media = zip.nextEntry
      assertEquals(ZipEntry.STORED, media.method)
      assertArrayEquals(data, zip.readBytes())
    }
  }

  @Test fun `the reason of the computer is found`() {
    assertEquals("The disk is full", ComputerLink.errorIn("""{"ok":false,"error":"The disk is full"}"""))
    assertNull(ComputerLink.errorIn("""{"ok":true}"""))
  }

  /** Talks to the real receiver of OneClick. Runs only when ONECLICK_LINK is "port key" of one that waits. */
  @Test fun `sends to the real receiver`() {
    val real = System.getenv("ONECLICK_LINK")
    assumeNotNull(real)
    val (port, key) = real!!.split(' ')
    val data = ByteArray(2_500_000) { (it * 31).toByte() }
    ComputerLink.connect(listOf("127.0.0.1"), port.toInt(), Base64.getUrlDecoder().decode(key)).use { line ->
      assertTrue(line.ask("""{"do":"hello","name":"JVM"}""").contains("\"ok\":true"))
      assertTrue(line.ask("""{"do":"begin","id":"jvm","title":"From Kotlin","files":[{"size":${data.size}}]}""").contains("\"have\":[0]"))
      line.file(0, 0, data.size.toLong(), { data.inputStream() }) {}
      assertTrue(line.ask("""{"do":"end"}""").contains("\"ok\":true"))
    }
  }
}
