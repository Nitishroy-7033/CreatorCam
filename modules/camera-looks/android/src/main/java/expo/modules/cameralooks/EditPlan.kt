package expo.modules.cameralooks

import android.net.Uri
import org.json.JSONArray
import org.json.JSONObject

/**
 * One project of the video editor, as sent by the studio screens. The preview (EditPlayer) and the
 * export (EditExport) both read this same description, so the saved video looks like the preview.
 * All times are in seconds.
 */
class EditPlan(val shape: Float, val clips: List<Clip>, val layers: List<Layer>, val texts: List<Text>, val sounds: List<Sound>) {
  class Clip(
    val uri: Uri, val photo: Boolean, val start: Double, val end: Double, val speed: Float, val volume: Float, val fill: Boolean,
    val matrix: FloatArray?, val lut: String?, val lutAmount: Float, val change: String?, val changeSeconds: Double,
  ) {
    val length get() = (end - start) / speed

    /** Clips with the same key are the same piece of the same file for the player. */
    val key get() = "$uri|$photo|$start|$end"
  }

  /** A video or photo above the main video. `x` and `y` are its middle on the canvas, 0 to 1. */
  class Layer(val clip: Clip, val id: String, val row: Int, val at: Double, val x: Float, val y: Float, val scale: Float, val turn: Float, val shape: Float) {
    /** Its width and height on a canvas of this size. */
    fun fit(width: Float, height: Float, by: Float = scale): Pair<Float, Float> = if (shape > width / height) Pair(width * by, width / shape * by) else Pair(height * shape * by, height * by)
  }

  class Text(
    val text: String, val at: Double, val length: Double, val x: Float, val y: Float, val scale: Float, val turn: Float,
    val font: String, val color: Int, val back: Int?, val align: String,
  )

  class Sound(val uri: Uri, val at: Double, val start: Double, val end: Double, val volume: Float, val fadeIn: Double, val fadeOut: Double, val speed: Float) {
    val length get() = (end - start) / speed

    /** How loud it is this many seconds after it started. */
    fun gain(into: Double): Float {
      if (into < 0 || into > length) return 0f
      val rise = if (fadeIn > 0) (into / fadeIn).coerceAtMost(1.0) else 1.0
      val fall = if (fadeOut > 0) ((length - into) / fadeOut).coerceAtMost(1.0) else 1.0
      return (volume * minOf(rise, fall)).toFloat()
    }

    val key get() = "$uri|$at|$start|$end"
  }

  /** Where each clip starts on the timeline. */
  val starts: List<Double> = clips.runningFold(0.0) { at, clip -> at + clip.length }.dropLast(1)
  val length: Double = clips.sumOf { it.length }

  fun indexAt(time: Double): Int = starts.indexOfLast { time >= it - 1e-6 }.coerceAtLeast(0)

  /** How the picture is changed at one moment by a transition. */
  class Moment(val cover: Float, val white: Boolean, val slide: Float, val scale: Float)

  /** Every transition uses one picture at a time: it covers the cut, or moves the new clip in. */
  fun moment(time: Double): Moment {
    for (i in 1 until clips.size) {
      val kind = clips[i].change ?: continue
      val seconds = clips[i].changeSeconds.coerceAtLeast(0.05)
      val after = time - starts[i]
      if (kind == "black" || kind == "white") {
        val away = Math.abs(after) / (seconds / 2)
        if (away < 1) return Moment((1 - away).toFloat(), kind == "white", 0f, 1f)
      } else if (after >= 0 && after < seconds) {
        val left = (1 - after / seconds).let { it * it * it }.toFloat() // fast at first, then soft
        return if (kind == "slide") Moment(0f, false, left, 1f) else Moment(0f, false, 0f, 1 + left * 0.5f)
      }
    }
    return STILL
  }

  companion object {
    private val STILL = Moment(0f, false, 0f, 1f)

    fun parse(json: String): EditPlan {
      val all = JSONObject(json)
      return EditPlan(
        all.getDouble("shape").toFloat(),
        all.getJSONArray("clips").each(::clip),
        all.getJSONArray("layers").each { l ->
          Layer(
            clip(l), l.getString("id"), l.getInt("layer"), l.getDouble("at"), l.getDouble("x").toFloat(), l.getDouble("y").toFloat(), l.getDouble("scale").toFloat(),
            l.getDouble("turn").toFloat(), l.getDouble("shape").toFloat().coerceAtLeast(0.05f),
          )
        },
        all.getJSONArray("texts").each { t ->
          Text(
            t.getString("text"), t.getDouble("at"), t.getDouble("length"), t.getDouble("x").toFloat(), t.getDouble("y").toFloat(),
            t.getDouble("scale").toFloat(), t.getDouble("turn").toFloat(), t.getString("font"), android.graphics.Color.parseColor(t.getString("color")),
            t.word("back")?.let { android.graphics.Color.parseColor(it) }, t.getString("align"),
          )
        },
        all.getJSONArray("sounds").each { s ->
          Sound(
            Uri.parse(s.getString("uri")), s.getDouble("at"), s.getDouble("start"), s.getDouble("end"), s.getDouble("volume").toFloat(),
            s.getDouble("fadeIn"), s.getDouble("fadeOut"), s.getDouble("speed").toFloat(),
          )
        },
      )
    }

    private fun clip(c: JSONObject): Clip {
      val matrix = c.optJSONArray("matrix")
      return Clip(
        Uri.parse(c.getString("uri")), c.getBoolean("photo"), c.getDouble("start"), c.getDouble("end"), c.getDouble("speed").toFloat(),
        c.getDouble("volume").toFloat(), c.getBoolean("fill"), matrix?.let { m -> FloatArray(m.length()) { m.getDouble(it).toFloat() } },
        c.word("lut"), c.getDouble("lutAmount").toFloat(), c.word("change"), c.getDouble("changeSeconds"),
      )
    }

    private fun <T> JSONArray.each(make: (JSONObject) -> T): List<T> = (0 until length()).map { make(getJSONObject(it)) }

    private fun JSONObject.word(name: String): String? = if (isNull(name)) null else getString(name)
  }
}
