package expo.modules.cameralooks

import java.io.File
import java.security.MessageDigest
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class AppUpdateTest {
  @get:Rule val folder = TemporaryFolder()
  private val data = ByteArray(300_000) { (it * 13).toByte() }
  private val sha = MessageDigest.getInstance("SHA-256").digest(data).joinToString("") { "%02x".format(it) }

  private fun isRight(bytes: ByteArray): Boolean {
    val file = folder.newFile().apply { writeBytes(bytes) }
    return AppUpdate.isRight(file, data.size.toLong(), sha)
  }

  @Test fun `the right file is accepted`() = assertTrue(isRight(data))

  @Test fun `one changed byte is refused`() = assertFalse(isRight(data.copyOf().also { it[1234] = (it[1234] + 1).toByte() }))

  @Test fun `a longer or shorter file is refused`() {
    assertFalse(isRight(data + 1))
    assertFalse(isRight(data.copyOf(1000)))
  }

  @Test fun `a missing file is refused`() = assertFalse(AppUpdate.isRight(File(folder.root, "none"), data.size.toLong(), sha))
}
