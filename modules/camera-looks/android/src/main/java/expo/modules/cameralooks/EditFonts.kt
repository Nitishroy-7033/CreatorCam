package expo.modules.cameralooks

import android.graphics.Typeface
import com.facebook.react.common.assets.ReactFontManager
import java.io.File

/**
 * The letters of the video editor. They are read from the phone's own font files, because some phones
 * (TECNO is one) show every font family in the font of the phone's theme.
 */
object EditFonts {
  private val loaded: Map<String, Typeface> by lazy {
    listOfNotNull(
      load("sans-serif-condensed", "Roboto-Regular.ttf", "'wdth' 75, 'wght' 700"),
      load("serif", "NotoSerif-Bold.ttf", null),
      load("monospace", "DroidSansMono.ttf", null),
      load("cursive", "DancingScript-Regular.ttf", "'wght' 700"),
    ).toMap()
  }

  private fun load(family: String, file: String, axes: String?): Pair<String, Typeface>? {
    val path = File("/system/fonts", file)
    if (!path.exists()) return null
    return runCatching { family to Typeface.Builder(path).setFontVariationSettings(axes).setWeight(700).build()!! }.getOrNull()
  }

  /** For the saved video. */
  fun bold(family: String): Typeface = loaded[family] ?: Typeface.create(family, Typeface.BOLD)

  /** Makes the letters known to the screens as "studio-" and the family. Gives the families that were found. */
  fun register(): List<String> = loaded.map { (family, face) ->
    ReactFontManager.getInstance().addCustomFont("studio-$family", face)
    family
  }
}
