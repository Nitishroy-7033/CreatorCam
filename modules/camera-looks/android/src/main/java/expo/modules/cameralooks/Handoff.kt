package expo.modules.cameralooks

import android.content.ContentValues
import android.content.Context
import android.net.Uri
import android.os.Build
import android.provider.MediaStore
import android.util.Base64
import java.io.File
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.security.GeneralSecurityException
import java.security.MessageDigest
import java.util.zip.CRC32
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream
import org.json.JSONArray
import org.json.JSONObject

/** Gives a Studio project with all its files to OneClick on a computer: over Wi-Fi, or as one file. */
object Handoff {
  /** One file of the package. */
  class Part(val name: String, val size: Long, val open: () -> InputStream)

  private const val MOST_LUTS = 30 // at once

  @Volatile private var cancelled = false

  fun cancel() {
    cancelled = true
  }

  private fun stopIfCancelled() {
    if (cancelled) throw LookFailedException("Cancelled")
  }

  private fun bytes(name: String, data: ByteArray) = Part(name, data.size.toLong()) { data.inputStream() }

  private fun file(context: Context, name: String, uri: Uri): Part {
    val open = { context.contentResolver.openInputStream(uri) ?: throw IOException("No file") }
    try {
      val told = context.contentResolver.openAssetFileDescriptor(uri, "r")!!.use { it.length }
      // Some apps do not say how long their file is. Then it is counted.
      return Part(name, if (told >= 0) told else open().use { from -> val b = ByteArray(1 shl 16); var n = 0L; while (true) { val r = from.read(b); if (r < 0) break; n += r }; n }, open)
    } catch (e: Exception) {
      throw LookFailedException("A clip of this project is no longer on the phone", e)
    }
  }

  private fun parts(context: Context, json: String, files: List<String>, luts: List<String>) =
    listOf(bytes("creatorcam.json", json.toByteArray())) +
      luts.mapIndexed { n, path -> file(context, "luts/$n", Uri.fromFile(File(path))) } +
      files.mapIndexed { n, uri -> file(context, "media/$n", Uri.parse(uri)) }

  // ---------------------------------------------------------------- over Wi-Fi

  private fun connect(link: String): ComputerLink {
    val u = Uri.parse(link)
    val key = runCatching { Base64.decode(u.getQueryParameter("k"), Base64.URL_SAFE) }.getOrNull()
    val hosts = u.getQueryParameter("h")?.split(',')?.filter { it.isNotBlank() }.orEmpty()
    val port = u.getQueryParameter("p")?.toIntOrNull()
    if (key?.size != 32 || hosts.isEmpty() || port == null) throw LookFailedException("This is not a code of OneClick")
    return ComputerLink.connect(hosts, port, key)
  }

  /** The computer only answers a phone with the right key, so a closed line here means an old code. */
  private fun hello(line: ComputerLink) = try {
    answer(line.ask(JSONObject().put("do", "hello").put("name", Build.MODEL).toString()))
  } catch (e: ComputerLink.LinkException) {
    throw e
  } catch (e: IOException) {
    throw LookFailedException("The computer has a new code. Scan it again", e)
  } catch (e: GeneralSecurityException) {
    throw LookFailedException("The computer has a new code. Scan it again", e)
  }

  private fun answer(json: String): JSONObject = JSONObject(json).also { if (!it.optBoolean("ok")) throw LookFailedException(it.optString("error", "The computer said no")) }

  private fun <T> talk(run: () -> T): T = try {
    run()
  } catch (e: ComputerLink.LinkException) {
    throw LookFailedException(e.message!!, e)
  } catch (e: IOException) {
    throw LookFailedException(ComputerLink.LOST, e)
  }

  /** Checks the code and gives the name of the computer. */
  fun check(link: String): String = talk { connect(link).use { hello(it).optString("name") } }

  /** Asks OneClick for something that only its window knows. Gives the answer as JSON, "null" when it has none. */
  fun ask(link: String, what: String): String = talk {
    connect(link).use { line ->
      hello(line)
      JSONObject.wrap(answer(line.ask(JSONObject().put("do", "ask").put("what", what).toString())).opt("answer")).toString()
    }
  }

  /** Gets the LUTs of OneClick that are not in `have` (their ids there). Each has its id, its name and its place on the phone. */
  fun luts(context: Context, link: String, have: List<String>): List<Map<String, String>> = talk {
    connect(link).use { line ->
      hello(line)
      fun ask(what: String) = answer(line.ask(JSONObject().put("do", "ask").put("what", what).toString()))
      val list = ask("luts").optJSONArray("answer") ?: throw LookFailedException("OneClick did not answer. Open it on the computer")
      val wanted = List(list.length()) { list.getJSONObject(it) }.filter { it.getString("id") !in have }.take(MOST_LUTS)
      wanted.mapNotNull { one ->
        val lut = ask("lut:${one.getString("id")}").optJSONObject("answer") ?: return@mapNotNull null // deleted just now
        fun three(key: String) = lut.getJSONArray(key).let { a -> FloatArray(3) { a.getDouble(it).toFloat() } }
        val made = Lut.ofBytes(lut.getInt("size"), three("low"), three("high"), Base64.decode(lut.getString("rgb"), Base64.DEFAULT))
        mapOf("id" to one.getString("id"), "name" to lut.getString("name").trim().take(24).ifEmpty { "LUT" }, "path" to Lut.save(context, made))
      }
    }
  }

  fun send(context: Context, link: String, title: String, json: String, files: List<String>, luts: List<String>, onPercent: (Int) -> Unit) = talk {
    cancelled = false
    val inside = parts(context, json, files, luts)
    val all = listOf(bytes("", JSONArray(inside.map { it.name }).toString().toByteArray())) + inside
    // The same project with the same files has the same id, so a second try goes on where the first one stopped.
    val id = MessageDigest.getInstance("SHA-256").digest((json + all.joinToString { it.size.toString() }).toByteArray()).take(16).joinToString("") { "%02x".format(it) }
    connect(link).use { line ->
      hello(line)
      val sizes = JSONArray(all.map { JSONObject().put("size", it.size) })
      val have = answer(line.ask(JSONObject().put("do", "begin").put("id", id).put("title", title).put("files", sizes).toString())).getJSONArray("have")
      val total = all.sumOf { it.size }.coerceAtLeast(1)
      var done = all.indices.sumOf { have.getLong(it) }
      all.forEachIndexed { n, part ->
        line.file(n, have.getLong(n), part.size, part.open) { moved ->
          stopIfCancelled()
          done += moved
          onPercent((done * 100 / total).toInt())
        }
      }
      answer(line.ask(JSONObject().put("do", "end").toString()))
      Unit
    }
  }

  // ---------------------------------------------------------------- as one file

  /** Writes a zip without compression, as OneClick reads it. */
  fun zip(parts: List<Part>, to: OutputStream, moved: (Int) -> Unit) = ZipOutputStream(to.buffered(1 shl 16)).use { zip ->
    val piece = ByteArray(1 shl 18)
    fun each(part: Part, use: (Int) -> Unit) = part.open().use { from -> while (true) { val n = from.read(piece); if (n < 0) break; use(n) } }
    for (part in parts) {
      // A stored entry needs its checksum before its data, so each file is read twice.
      val sum = CRC32()
      var size = 0L
      each(part) { sum.update(piece, 0, it); size += it; moved(0) }
      zip.putNextEntry(ZipEntry(part.name).apply { method = ZipEntry.STORED; this.size = size; compressedSize = size; crc = sum.value })
      each(part) { zip.write(piece, 0, it); moved(it) }
      zip.closeEntry()
    }
  }

  /** Saves the package in Download/Creator Camera. Gives its address. */
  fun save(context: Context, title: String, json: String, files: List<String>, luts: List<String>, onPercent: (Int) -> Unit): String {
    if (Build.VERSION.SDK_INT < 29) throw LookFailedException("Saving a project file needs Android 10 or newer")
    cancelled = false
    val all = parts(context, json, files, luts)
    val total = all.sumOf { it.size }.coerceAtLeast(1)
    if (total > 4_000_000_000L) throw LookFailedException("This project is larger than 4 GB. Send it over Wi-Fi instead")
    val store = context.contentResolver
    val place = store.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, ContentValues().apply {
      put(MediaStore.Downloads.DISPLAY_NAME, "${title.replace(Regex("[\\\\/:*?\"<>|]+"), " ").trim().ifEmpty { "Project" }}.vproj")
      put(MediaStore.Downloads.MIME_TYPE, "application/octet-stream")
      put(MediaStore.Downloads.RELATIVE_PATH, "Download/Creator Camera")
      put(MediaStore.Downloads.IS_PENDING, 1)
    }) ?: throw LookFailedException("The file could not be saved")
    try {
      var done = 0L
      zip(all, store.openOutputStream(place) ?: throw IOException("No place")) { moved -> stopIfCancelled(); done += moved; onPercent((done * 100 / total).toInt()) }
      store.update(place, ContentValues().apply { put(MediaStore.Downloads.IS_PENDING, 0) }, null, null)
      return place.toString()
    } catch (e: Exception) {
      runCatching { store.delete(place, null, null) }
      throw e as? LookFailedException ?: LookFailedException("The file could not be saved. The phone may be out of space", e)
    }
  }
}
