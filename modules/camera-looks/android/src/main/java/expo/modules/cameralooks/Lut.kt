package expo.modules.cameralooks

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapShader
import android.graphics.RenderEffect
import android.graphics.RuntimeShader
import android.graphics.Shader
import android.net.Uri
import androidx.annotation.RequiresApi
import java.io.BufferedReader
import java.io.DataInputStream
import java.io.DataOutputStream
import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.nio.FloatBuffer
import java.util.UUID
import kotlin.concurrent.thread

/**
 * A table that turns every colour into another one, as made by colour grading apps and saved as a .cube file.
 * `values` holds red, green and blue for each place in the table; red changes fastest, then green, then blue.
 */
class Lut(val size: Int, val from: FloatArray, val to: FloatArray, private val values: FloatArray) {
  fun buffer(): FloatBuffer = ByteBuffer.allocateDirect(values.size * 4).order(ByteOrder.nativeOrder()).asFloatBuffer().apply { put(values).position(0) }

  /** The new colour, mixed with the old one by `amount`. Channels are 0 to 1. `out` gets the result. */
  fun look(r: Float, g: Float, b: Float, amount: Float, out: FloatArray) {
    val top = size - 1
    val x = ((r - from[0]) / (to[0] - from[0])).coerceIn(0f, 1f) * top
    val y = ((g - from[1]) / (to[1] - from[1])).coerceIn(0f, 1f) * top
    val z = ((b - from[2]) / (to[2] - from[2])).coerceIn(0f, 1f) * top
    val x0 = minOf(x.toInt(), top - 1)
    val y0 = minOf(y.toInt(), top - 1)
    val z0 = minOf(z.toInt(), top - 1)
    val fx = x - x0
    val fy = y - y0
    val fz = z - z0
    val i = ((z0 * size + y0) * size + x0) * 3
    val dy = size * 3
    val dz = size * size * 3
    for (c in 0..2) {
      val o = i + c
      val a = mix(mix(values[o], values[o + 3], fx), mix(values[o + dy], values[o + dy + 3], fx), fy)
      val d = mix(mix(values[o + dz], values[o + dz + 3], fx), mix(values[o + dz + dy], values[o + dz + dy + 3], fx), fy)
      val was = if (c == 0) r else if (c == 1) g else b
      out[c] = mix(was, mix(a, d, fz), amount)
    }
  }

  private fun mix(a: Float, b: Float, t: Float) = a + (b - a) * t

  /** The whole picture through the table, then through the matrix (or null), on all processor cores. */
  fun paint(picture: Bitmap, amount: Float, matrix: FloatArray?) {
    val w = picture.width
    val cores = Runtime.getRuntime().availableProcessors().coerceIn(1, 8)
    val rows = (picture.height + cores - 1) / cores
    (0 until cores).map { core ->
      thread {
        val line = IntArray(w)
        val rgb = FloatArray(3)
        for (y in core * rows until minOf(picture.height, (core + 1) * rows)) {
          picture.getPixels(line, 0, w, 0, y, w, 1)
          for (x in 0 until w) {
            val p = line[x]
            look((p shr 16 and 255) / 255f, (p shr 8 and 255) / 255f, (p and 255) / 255f, amount, rgb)
            var r = rgb[0] * 255
            var g = rgb[1] * 255
            var b = rgb[2] * 255
            if (matrix != null) {
              val r0 = r; val g0 = g; val b0 = b
              r = matrix[0] * r0 + matrix[1] * g0 + matrix[2] * b0 + matrix[4]
              g = matrix[5] * r0 + matrix[6] * g0 + matrix[7] * b0 + matrix[9]
              b = matrix[10] * r0 + matrix[11] * g0 + matrix[12] * b0 + matrix[14]
            }
            line[x] = (p and -0x1000000) or (byte(r) shl 16) or (byte(g) shl 8) or byte(b)
          }
          picture.setPixels(line, 0, w, 0, y, w, 1)
        }
      }
    }.forEach { it.join() }
  }

  private fun byte(v: Float) = (v + 0.5f).toInt().coerceIn(0, 255)

  /** For saved clips: cube[red][green][blue] as colours, with the amount already mixed in. */
  fun cube(amount: Float): Array<Array<IntArray>> {
    val n = 33
    val rgb = FloatArray(3)
    return Array(n) { r -> Array(n) { g -> IntArray(n) { b ->
      look(r / 32f, g / 32f, b / 32f, amount, rgb)
      (255 shl 24) or (byte(rgb[0] * 255) shl 16) or (byte(rgb[1] * 255) shl 8) or byte(rgb[2] * 255)
    } } }
  }

  private var strip: Bitmap? = null

  /** All blue slices side by side, for the live photo preview and the layers of the video editor. */
  @Synchronized fun strip(): Bitmap = strip ?: Bitmap.createBitmap(size * size, size, Bitmap.Config.ARGB_8888).also { made ->
    val line = IntArray(size * size)
    for (g in 0 until size) {
      for (b in 0 until size) for (r in 0 until size) {
        val i = ((b * size + g) * size + r) * 3
        line[b * size + r] = (255 shl 24) or (byte(values[i] * 255) shl 16) or (byte(values[i + 1] * 255) shl 8) or byte(values[i + 2] * 255)
      }
      made.setPixels(line, 0, size * size, 0, g, size * size, 1)
    }
    strip = made
  }

  @RequiresApi(33)
  fun liveEffect(amount: Float): RenderEffect {
    val shader = RuntimeShader(LIVE)
    // The table and the screen are both sRGB, so its numbers arrive unchanged.
    shader.setInputShader("table", BitmapShader(strip(), Shader.TileMode.CLAMP, Shader.TileMode.CLAMP))
    shader.setFloatUniform("size", size.toFloat())
    shader.setFloatUniform("amount", amount.coerceIn(0f, 1f))
    shader.setFloatUniform("low", from)
    shader.setFloatUniform("scale", FloatArray(3) { 1 / (to[it] - from[it]) })
    return RenderEffect.createRuntimeShaderEffect(shader, "content")
  }

  companion object {
    private const val LIVE = """
      uniform shader content;
      uniform shader table;
      uniform float size;
      uniform float amount;
      uniform float3 low;
      uniform float3 scale;

      float3 at(float r, float g, float b) { return float3(table.eval(float2(b * size + r + 0.5, g + 0.5)).rgb); }

      float3 slice(float2 p, float b) {
        float2 a = min(floor(p), size - 2.0);
        float2 f = p - a;
        return mix(mix(at(a.x, a.y, b), at(a.x + 1.0, a.y, b), f.x), mix(at(a.x, a.y + 1.0, b), at(a.x + 1.0, a.y + 1.0, b), f.x), f.y);
      }

      half4 main(float2 p) {
        half4 c = content.eval(p);
        float3 v = clamp((float3(c.rgb) - low) * scale, 0.0, 1.0) * (size - 1.0);
        float z = min(floor(v.z), size - 2.0);
        float3 to = mix(slice(v.xy, z), slice(v.xy, z + 1.0), v.z - z);
        return half4(half3(mix(float3(c.rgb), to, amount)), c.a);
      }
    """

    private val loaded = HashMap<String, Lut>()

    private fun folder(context: Context) = File(context.filesDir, "luts").apply { mkdirs() }

    /** Reads an imported table. The few in use stay in memory, because every slider move asks again. */
    fun load(path: String): Lut? = synchronized(loaded) {
      loaded[path] ?: runCatching {
        DataInputStream(File(path).inputStream().buffered()).use { file ->
          val size = file.readInt()
          val from = FloatArray(3) { file.readFloat() }
          val to = FloatArray(3) { file.readFloat() }
          val bytes = ByteArray(size * size * size * 12).also { file.readFully(it) }
          Lut(size, from, to, FloatArray(bytes.size / 4).also { ByteBuffer.wrap(bytes).asFloatBuffer().get(it) })
        }
      }.getOrNull()?.also {
        if (loaded.size > 8) loaded.clear()
        loaded[path] = it
      }
    }

    /** Checks a .cube file and keeps it inside the app in a form that loads fast. Returns its place and its name. */
    fun import(context: Context, uri: Uri): Pair<String, String> {
      val name = nameOf(context, uri)
      val lut = (context.contentResolver.openInputStream(uri) ?: throw LookFailedException("The file could not be opened")).use { parse(it.bufferedReader()) }
      return save(context, lut) to name
    }

    /** Keeps a table inside the app and gives its place. */
    fun save(context: Context, lut: Lut): String {
      val file = File(folder(context), "${UUID.randomUUID()}.lut")
      DataOutputStream(file.outputStream().buffered()).use { out ->
        out.writeInt(lut.size)
        for (v in lut.from) out.writeFloat(v)
        for (v in lut.to) out.writeFloat(v)
        out.write(ByteArray(lut.values.size * 4).also { ByteBuffer.wrap(it).asFloatBuffer().put(lut.values) })
      }
      return file.path
    }

    fun delete(context: Context, path: String) {
      val file = File(path)
      if (file.parentFile == folder(context)) file.delete()
      synchronized(loaded) { loaded.remove(path) }
    }

    /** A table that came from OneClick: one byte for each colour value, red fastest. */
    fun ofBytes(size: Int, from: FloatArray, to: FloatArray, rgb: ByteArray): Lut {
      if (size !in 2..65 || rgb.size != size * size * size * 3 || (0..2).any { !(to[it] > from[it]) }) throw LookFailedException("This LUT is damaged")
      return Lut(size, from, to, FloatArray(rgb.size) { (rgb[it].toInt() and 255) / 255f })
    }

    private fun nameOf(context: Context, uri: Uri): String {
      val name = context.contentResolver.query(uri, arrayOf(android.provider.OpenableColumns.DISPLAY_NAME), null, null, null)?.use {
        if (it.moveToFirst()) it.getString(0) else null
      }
      return (name ?: "LUT").substringBeforeLast('.').trim().take(24).ifEmpty { "LUT" }
    }

    fun parse(lines: BufferedReader): Lut {
      var size = 0
      val from = floatArrayOf(0f, 0f, 0f)
      val to = floatArrayOf(1f, 1f, 1f)
      var values: FloatArray? = null
      var n = 0
      for (raw in lines.lineSequence()) {
        val line = raw.trim().trimStart('\uFEFF')
        if (line.isEmpty() || line[0] == '#') continue
        val words = line.split(' ', '\t').filter { it.isNotEmpty() }
        when (words[0].uppercase()) {
          "TITLE" -> continue
          "LUT_1D_SIZE" -> throw LookFailedException("This is a 1D LUT. Only 3D LUTs work here.")
          "LUT_3D_SIZE" -> {
            size = words.getOrNull(1)?.toIntOrNull() ?: 0
            if (size !in 2..64) throw LookFailedException("This LUT has size $size. Sizes 2 to 64 work here.")
            values = FloatArray(size * size * size * 3)
            continue
          }
          "DOMAIN_MIN", "DOMAIN_MAX", "LUT_3D_INPUT_RANGE" -> {
            val all = words.drop(1).map { it.toFloatOrNull()?.takeIf { v -> v.isFinite() } ?: throw LookFailedException("This .cube file is damaged") }
            when {
              words[0].uppercase() == "LUT_3D_INPUT_RANGE" && all.size >= 2 -> { from.fill(all[0]); to.fill(all[1]) }
              all.size >= 3 -> for (c in 0..2) if (words[0].uppercase() == "DOMAIN_MIN") from[c] = all[c] else to[c] = all[c]
            }
            continue
          }
        }
        val first = words[0][0]
        if (first !in '0'..'9' && first != '-' && first != '+' && first != '.') continue // a keyword that changes nothing here
        val all = values ?: throw LookFailedException("This is not a .cube file with a 3D LUT")
        if (words.size < 3 || n + 3 > all.size) throw LookFailedException("This .cube file is damaged")
        for (c in 0..2) {
          val v = words[c].toFloatOrNull()
          if (v == null || v.isNaN() || v.isInfinite()) throw LookFailedException("This .cube file is damaged")
          all[n++] = v.coerceIn(0f, 1f)
        }
      }
      val all = values ?: throw LookFailedException("This is not a .cube file with a 3D LUT")
      if (n != all.size) throw LookFailedException("This .cube file is not complete")
      if ((0..2).any { to[it] <= from[it] }) throw LookFailedException("This .cube file is damaged")
      return Lut(size, from, to, all)
    }
  }
}
