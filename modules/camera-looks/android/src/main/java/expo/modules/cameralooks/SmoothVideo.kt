package expo.modules.cameralooks

import android.content.Context
import android.opengl.GLES20
import androidx.annotation.OptIn
import androidx.media3.common.util.GlProgram
import androidx.media3.common.util.GlUtil
import androidx.media3.common.util.Size
import androidx.media3.common.util.UnstableApi
import androidx.media3.effect.BaseGlShaderProgram
import androidx.media3.effect.GlEffect
import androidx.media3.effect.GlShaderProgram

/**
 * Skin smoothing for saved videos. The same edge-aware, skin-only blur as the live preview (see Beauty),
 * written for OpenGL ES 2 so media3 can run it on every frame while exporting.
 */
@OptIn(UnstableApi::class)
class SmoothVideo(private val strength: Float) : GlEffect {
  override fun toGlShaderProgram(context: Context, useHdr: Boolean): GlShaderProgram = Program(strength)

  private class Program(private val strength: Float) : BaseGlShaderProgram(false, 1) {
    private val program = GlProgram(VERTEX, FRAGMENT).apply {
      setBufferAttribute("aFramePosition", GlUtil.getNormalizedCoordinateBounds(), GlUtil.HOMOGENEOUS_COORDINATE_VECTOR_SIZE)
    }
    private var width = 1
    private var height = 1

    override fun configure(inputWidth: Int, inputHeight: Int): Size {
      width = inputWidth
      height = inputHeight
      return Size(inputWidth, inputHeight)
    }

    override fun drawFrame(inputTexId: Int, presentationTimeUs: Long) {
      program.use()
      program.setSamplerTexIdUniform("uTexSampler", inputTexId, 0)
      program.setFloatsUniform("uTexel", floatArrayOf(1f / width, 1f / height))
      program.setFloatUniform("uStrength", strength.coerceIn(0f, 1f))
      // About the same share of the picture as the preview's radius, whatever the video size.
      program.setFloatUniform("uRadius", (2f + 4f * strength) * minOf(width, height) / 400f)
      program.bindAttributesAndUniforms()
      GLES20.glDrawArrays(GLES20.GL_TRIANGLE_STRIP, 0, 4)
    }

    override fun release() {
      super.release()
      program.delete()
    }
  }

  private companion object {
    const val VERTEX = """
      attribute vec4 aFramePosition;
      varying vec2 vTexCoords;
      void main() {
        gl_Position = aFramePosition;
        vTexCoords = aFramePosition.xy * 0.5 + 0.5;
      }
    """

    const val FRAGMENT = """
      precision mediump float;
      uniform sampler2D uTexSampler;
      uniform vec2 uTexel;
      uniform float uStrength;
      uniform float uRadius;
      varying vec2 vTexCoords;

      void main() {
        vec4 c = texture2D(uTexSampler, vTexCoords);
        vec3 rgb = c.rgb;
        float cb = 0.5 - 0.168736 * rgb.r - 0.331264 * rgb.g + 0.5 * rgb.b;
        float cr = 0.5 + 0.5 * rgb.r - 0.418688 * rgb.g - 0.081312 * rgb.b;
        float skin = (1.0 - smoothstep(0.0, 0.05, abs(cr - 0.60) - 0.08))
                   * (1.0 - smoothstep(0.0, 0.05, abs(cb - 0.40) - 0.10));
        if (skin < 0.01) { gl_FragColor = c; return; }

        vec3 sum = rgb;
        float total = 1.0;
        for (int i = 0; i < 12; i++) {
          float a = float(i) * 0.5236;
          vec2 dir = vec2(cos(a), sin(a)) * uRadius * uTexel;
          for (int j = 1; j <= 2; j++) {
            vec3 s = texture2D(uTexSampler, vTexCoords + dir * (float(j) * 0.5)).rgb;
            vec3 d = s - rgb;
            float w = exp(-dot(d, d) * 60.0);
            sum += s * w;
            total += w;
          }
        }
        gl_FragColor = vec4(mix(rgb, sum / total, uStrength * skin), c.a);
      }
    """
  }
}
