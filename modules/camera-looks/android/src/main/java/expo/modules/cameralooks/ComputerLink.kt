package expo.modules.cameralooks

import java.io.DataInputStream
import java.io.EOFException
import java.io.IOException
import java.io.InputStream
import java.net.InetSocketAddress
import java.net.Socket
import java.nio.ByteBuffer
import java.security.SecureRandom
import javax.crypto.Cipher
import javax.crypto.Mac
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

/**
 * An encrypted line to OneClick on a computer in the same Wi-Fi. The other end is electron/link.cjs of OneClick,
 * and docs/phone-link-plan.md there says how they talk. No Android in here, so it is tested on the PC.
 */
class ComputerLink private constructor(private val socket: Socket, key: ByteArray) : AutoCloseable {
  private val from = DataInputStream(socket.getInputStream().buffered())
  private val to = socket.getOutputStream()
  private val outKey: SecretKeySpec
  private val inKey: SecretKeySpec
  private var sent = 0L
  private var got = 0L

  init {
    val mine = ByteArray(SALT).also { SecureRandom().nextBytes(it) }
    to.write(MAGIC + mine)
    val theirs = ByteArray(SALT).also { from.readFully(it) }
    fun keyOf(who: String) = SecretKeySpec(Mac.getInstance("HmacSHA256").run {
      init(SecretKeySpec(key, "HmacSHA256"))
      update(who.toByteArray())
      update(mine)
      doFinal(theirs)
    }, "AES")
    outKey = keyOf("phone")
    inKey = keyOf("computer")
  }

  private fun cipher(way: Int, key: SecretKeySpec, n: Long) = Cipher.getInstance("AES/GCM/NoPadding").apply {
    init(way, key, GCMParameterSpec(128, ByteBuffer.allocate(12).putInt(0).putLong(n).array()))
  }

  private fun send(head: ByteArray, body: ByteArray, length: Int) {
    val c = cipher(Cipher.ENCRYPT_MODE, outKey, sent++)
    val out = ByteArray(4 + head.size + length + 16)
    ByteBuffer.wrap(out).putInt(out.size - 4)
    val n = c.update(head, 0, head.size, out, 4)
    c.doFinal(body, 0, length, out, 4 + n)
    to.write(out)
  }

  private fun hear(): String {
    val length = from.readInt()
    if (length !in 17..LARGEST) throw IOException("Bad answer")
    val body = ByteArray(length).also { from.readFully(it) }
    return String(cipher(Cipher.DECRYPT_MODE, inKey, got++).doFinal(body))
  }

  /** Sends a question as JSON and gives the answer as JSON. */
  fun ask(json: String): String {
    val body = json.toByteArray()
    send(byteArrayOf(0), body, body.size)
    return hear()
  }

  /** Sends the rest of a file, from this place on. `moved` gets the bytes of each piece and can stop it with an error. */
  fun file(n: Int, at: Long, size: Long, open: () -> InputStream, moved: (Int) -> Unit) {
    if (at >= size) return
    open().use { input ->
      var skipped = 0L
      while (skipped < at) {
        val s = input.skip(at - skipped)
        if (s > 0) skipped += s else if (input.read() >= 0) skipped++ else throw EOFException()
      }
      var place = at
      val piece = ByteArray(PIECE)
      while (place < size) {
        val want = minOf(PIECE.toLong(), size - place).toInt()
        var have = 0
        while (have < want) {
          val r = input.read(piece, have, want - have)
          if (r < 0) throw LinkException("A file changed while it was sent. Send it again")
          have += r
        }
        try {
          send(ByteBuffer.allocate(13).put(1).putInt(n).putLong(place).array(), piece, want)
        } catch (e: IOException) {
          // The computer says why before it hangs up, for example when its disk is full.
          throw LinkException(runCatching { errorIn(hear()) }.getOrNull() ?: LOST, e)
        }
        place += want
        moved(want)
      }
    }
  }

  override fun close() = socket.close()

  class LinkException(message: String, cause: Throwable? = null) : IOException(message, cause)

  companion object {
    private val MAGIC = "OCL1".toByteArray()
    private const val SALT = 16
    private const val PIECE = 1 shl 20
    private const val LARGEST = 32 shl 20
    const val LOST = "The connection to the computer was lost. Send it again to go on where it stopped"

    /** The error in an answer of the computer, or null. */
    fun errorIn(answer: String): String? = Regex("\"error\":\"((?:[^\"\\\\]|\\\\.)*)\"").find(answer)?.groupValues?.get(1)

    /** Tries each address of the computer. Fails with a text for people. */
    fun connect(hosts: List<String>, port: Int, key: ByteArray): ComputerLink {
      for (host in hosts) {
        val socket = Socket()
        try {
          socket.connect(InetSocketAddress(host, port), 2500)
          socket.soTimeout = 20000
          socket.tcpNoDelay = true
          return ComputerLink(socket, key)
        } catch (e: IOException) {
          runCatching { socket.close() }
        }
      }
      throw LinkException("The computer was not found. Open OneClick there, and use the same Wi-Fi on both")
    }
  }
}
