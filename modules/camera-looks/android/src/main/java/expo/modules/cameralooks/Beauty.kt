package expo.modules.cameralooks

import android.content.Context
import android.graphics.Bitmap
import android.graphics.RenderEffect
import android.graphics.RuntimeShader
import androidx.annotation.RequiresApi
import org.opencv.android.Utils
import org.opencv.core.Core
import org.opencv.core.Mat
import org.opencv.core.Scalar
import org.opencv.core.Size
import org.opencv.imgproc.Imgproc
import kotlin.math.max

/**
 * Skin smoothing. The live preview uses a GPU shader (Android 13 and newer); saved photos use OpenCV.
 * Both soften only skin-coloured parts and keep strong edges (eyes, lips, hair) sharp, so they look alike.
 */
object Beauty {
  // Edge-aware blur: neighbours that differ a lot in colour count for little, so edges stay sharp.
  // The skin mask is a soft box in YCbCr, the usual range for human skin.
  private const val SHADER = """
    uniform shader content;
    uniform float strength;
    uniform float radius;

    half4 main(float2 p) {
      half4 c = content.eval(p);
      float3 rgb = float3(c.rgb);
      float cb = 0.5 - 0.168736 * rgb.r - 0.331264 * rgb.g + 0.5 * rgb.b;
      float cr = 0.5 + 0.5 * rgb.r - 0.418688 * rgb.g - 0.081312 * rgb.b;
      float skin = (1.0 - smoothstep(0.0, 0.05, abs(cr - 0.60) - 0.08))
                 * (1.0 - smoothstep(0.0, 0.05, abs(cb - 0.40) - 0.10));
      if (skin < 0.01) return c;

      float3 sum = rgb;
      float total = 1.0;
      for (int i = 0; i < 12; i++) {
        float a = float(i) * 0.5236;
        float2 dir = float2(cos(a), sin(a)) * radius;
        for (int j = 1; j <= 2; j++) {
          float3 s = float3(content.eval(p + dir * (float(j) * 0.5)).rgb);
          float3 d = s - rgb;
          float w = exp(-dot(d, d) * 60.0);
          sum += s * w;
          total += w;
        }
      }
      return half4(half3(mix(rgb, sum / total, strength * skin)), c.a);
    }
  """

  /** The live effect for a strength from 0 to 1. `density` is the screen's pixels per dp. */
  @RequiresApi(33)
  fun liveEffect(strength: Float, density: Float): RenderEffect {
    val shader = RuntimeShader(SHADER)
    shader.setFloatUniform("strength", strength.coerceIn(0f, 1f))
    shader.setFloatUniform("radius", (2f + 4f * strength) * density)
    return RenderEffect.createRuntimeShaderEffect(shader, "content")
  }

  /** Saves a smoothed copy of a photo and returns its address. Strength is 0 to 1, quality 0 to 100. */
  fun smoothPhoto(context: Context, uri: String, strength: Float, quality: Int): String {
    val picture = Pictures.load(uri)
    val rgba = Mat()
    Utils.bitmapToMat(picture, rgba)
    val rgb = Mat()
    Imgproc.cvtColor(rgba, rgb, Imgproc.COLOR_RGBA2RGB)

    // Work on a small copy: the bilateral filter is slow on a full-size photo, and soft skin needs no detail.
    val scale = max(1.0, minOf(rgb.width(), rgb.height()) / 720.0)
    val small = Mat()
    Imgproc.resize(rgb, small, Size(), 1 / scale, 1 / scale, Imgproc.INTER_AREA)
    val soft = Mat()
    Imgproc.bilateralFilter(small, soft, 9, 30.0 + 50.0 * strength, 7.0)

    val ycc = Mat()
    Imgproc.cvtColor(small, ycc, Imgproc.COLOR_RGB2YCrCb)
    val mask = Mat()
    Core.inRange(ycc, Scalar(0.0, 133.0, 77.0), Scalar(255.0, 173.0, 127.0), mask)
    Imgproc.GaussianBlur(mask, mask, Size(0.0, 0.0), 3.0)
    Core.multiply(mask, Scalar(strength.coerceIn(0f, 1f).toDouble()), mask)

    val softBig = Mat()
    Imgproc.resize(soft, softBig, rgb.size(), 0.0, 0.0, Imgproc.INTER_LINEAR)
    val maskBig = Mat()
    Imgproc.resize(mask, maskBig, rgb.size(), 0.0, 0.0, Imgproc.INTER_LINEAR)
    val mask3 = Mat()
    Core.merge(listOf(maskBig, maskBig, maskBig), mask3)
    val keep3 = Mat()
    Core.subtract(Mat(mask3.size(), mask3.type(), Scalar(255.0, 255.0, 255.0)), mask3, keep3)

    // out = soft * mask + original * (1 - mask)
    val a = Mat()
    val b = Mat()
    Core.multiply(softBig, mask3, a, 1 / 255.0)
    Core.multiply(rgb, keep3, b, 1 / 255.0)
    Core.add(a, b, rgb)

    Imgproc.cvtColor(rgb, rgba, Imgproc.COLOR_RGB2RGBA)
    val out = Bitmap.createBitmap(rgba.width(), rgba.height(), Bitmap.Config.ARGB_8888)
    Utils.matToBitmap(rgba, out)
    picture.recycle()
    listOf(rgb, rgba, small, soft, ycc, mask, softBig, maskBig, mask3, keep3, a, b).forEach { it.release() }
    return Pictures.save(context, out, quality, uri).also { out.recycle() }
  }
}
