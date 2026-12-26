package expo.modules.cameralooks

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.PointF
import android.graphics.RectF
import android.opengl.GLES20
import androidx.annotation.OptIn
import androidx.media3.common.util.GlUtil
import androidx.media3.common.util.Size
import androidx.media3.common.util.UnstableApi
import androidx.media3.effect.BaseGlShaderProgram
import androidx.media3.effect.GlEffect
import androidx.media3.effect.GlShaderProgram
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.max

/**
 * Face shape changes for saved videos. Every few frames the picture is read back, the face is found with
 * ML Kit, and the same warps as the preview (see FaceShape) are drawn on every frame.
 *
 * `rotation` is how far the clip is turned when played; frames arrive unturned, and faces are only found upright.
 */
@OptIn(UnstableApi::class)
class ShapeVideo(private val amounts: ShapeAmounts, private val rotation: Int) : GlEffect {
  override fun toGlShaderProgram(context: Context, useHdr: Boolean): GlShaderProgram = Program(amounts, rotation)

  private class Program(private val amounts: ShapeAmounts, private val rotation: Int) : BaseGlShaderProgram(false, 1) {
    private val program = link(VERTEX, FRAGMENT)
    private val quad = ByteBuffer.allocateDirect(8 * 4).order(ByteOrder.nativeOrder()).asFloatBuffer()
      .apply { put(floatArrayOf(-1f, -1f, 1f, -1f, -1f, 1f, 1f, 1f)).position(0) }
    private var width = 1
    private var height = 1
    private var frame = 0
    private var face: Array<PointF>? = null
    private var missed = 0
    private var circles = FloatArray(FaceShape.SLOTS * 4)
    private var moves = FloatArray(FaceShape.SLOTS * 4)

    override fun configure(inputWidth: Int, inputHeight: Int): Size {
      width = inputWidth
      height = inputHeight
      return Size(inputWidth, inputHeight)
    }

    override fun drawFrame(inputTexId: Int, presentationTimeUs: Long) {
      // Finding a face takes time; every third frame is enough, the warps stay put in between.
      if (frame++ % 3 == 0) findFace(inputTexId)

      GLES20.glUseProgram(program)
      GLES20.glActiveTexture(GLES20.GL_TEXTURE0)
      GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, inputTexId)
      GLES20.glUniform1i(GLES20.glGetUniformLocation(program, "uTexSampler"), 0)
      GLES20.glUniform2f(GLES20.glGetUniformLocation(program, "uSize"), width.toFloat(), height.toFloat())
      GLES20.glUniform4fv(GLES20.glGetUniformLocation(program, "uCircles"), FaceShape.SLOTS, circles, 0)
      GLES20.glUniform4fv(GLES20.glGetUniformLocation(program, "uMoves"), FaceShape.SLOTS, moves, 0)
      val position = GLES20.glGetAttribLocation(program, "aFramePosition")
      GLES20.glEnableVertexAttribArray(position)
      GLES20.glVertexAttribPointer(position, 2, GLES20.GL_FLOAT, false, 0, quad)
      GLES20.glDrawArrays(GLES20.GL_TRIANGLE_STRIP, 0, 4)
      GLES20.glDisableVertexAttribArray(position)
    }

    /** Reads the frame back, finds the face upright, and turns its points into this frame's pixels. */
    private fun findFace(texId: Int) {
      val bound = IntArray(1)
      GLES20.glGetIntegerv(GLES20.GL_FRAMEBUFFER_BINDING, bound, 0)
      val fbo = GlUtil.createFboForTexture(texId)
      val pixels = ByteBuffer.allocateDirect(width * height * 4).order(ByteOrder.nativeOrder())
      GLES20.glBindFramebuffer(GLES20.GL_FRAMEBUFFER, fbo)
      GLES20.glReadPixels(0, 0, width, height, GLES20.GL_RGBA, GLES20.GL_UNSIGNED_BYTE, pixels)
      GLES20.glBindFramebuffer(GLES20.GL_FRAMEBUFFER, bound[0])
      GLES20.glDeleteFramebuffers(1, intArrayOf(fbo), 0)

      // Row 0 of the read-back is the bottom of the picture, so these are the frame's pixels with y going up.
      val read = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888).apply { copyPixelsFromBuffer(pixels) }
      val scale = 480f / max(width, height)
      val turn = Matrix().apply {
        postScale(scale, -scale, 0f, 0f) // smaller, and the right way up
        postRotate(rotation.toFloat())
      }
      val box = RectF(0f, 0f, width.toFloat(), height.toFloat()).also { turn.mapRect(it) }
      turn.postTranslate(-box.left, -box.top)
      val upright = Bitmap.createBitmap(box.width().toInt().coerceAtLeast(1), box.height().toInt().coerceAtLeast(1), Bitmap.Config.ARGB_8888)
      Canvas(upright).drawBitmap(read, turn, Paint(Paint.FILTER_BITMAP_FLAG))
      read.recycle()

      val found = FaceShape.detect(upright)
      upright.recycle()
      if (found == null) {
        // Keep the last face for a moment, so a missed frame does not make the face jump.
        if (++missed > 3) {
          face = null
          circles = FloatArray(FaceShape.SLOTS * 4)
          moves = FloatArray(FaceShape.SLOTS * 4)
        }
        return
      }
      missed = 0
      val back = Matrix().also { turn.invert(it) }
      val xy = FloatArray(2)
      found.forEach {
        xy[0] = it.x; xy[1] = it.y
        back.mapPoints(xy)
        it.set(xy[0], xy[1])
      }
      val old = face
      face = if (old == null) found else Array(found.size) { i ->
        PointF(old[i].x + (found[i].x - old[i].x) * 0.6f, old[i].y + (found[i].y - old[i].y) * 0.6f)
      }
      // Distances are the same either way up; the shifts are in these y-up pixels, which the shader uses too.
      FaceShape.warps(face!!, amounts).let { circles = it.first; moves = it.second }
    }

    override fun release() {
      super.release()
      GLES20.glDeleteProgram(program)
    }
  }

  private companion object {
    const val VERTEX = """
      attribute vec2 aFramePosition;
      varying vec2 vTexCoords;
      void main() {
        gl_Position = vec4(aFramePosition, 0.0, 1.0);
        vTexCoords = aFramePosition * 0.5 + 0.5;
      }
    """

    const val FRAGMENT = """
      precision highp float;
      uniform sampler2D uTexSampler;
      uniform vec2 uSize;
      uniform vec4 uCircles[10];
      uniform vec4 uMoves[10];
      varying vec2 vTexCoords;

      void main() {
        vec2 p = vTexCoords * uSize;
        vec2 off = vec2(0.0);
        for (int i = 0; i < 10; i++) {
          vec4 c = uCircles[i];
          if (c.z > 0.0) {
            vec2 d = p - c.xy;
            float w = max(0.0, 1.0 - dot(d, d) / (c.z * c.z));
            w *= w;
            off += uMoves[i].xy * w + d * uMoves[i].z * w;
          }
        }
        gl_FragColor = texture2D(uTexSampler, (p - off) / uSize);
      }
    """

    fun link(vertex: String, fragment: String): Int {
      fun compile(type: Int, source: String): Int {
        val shader = GLES20.glCreateShader(type)
        GLES20.glShaderSource(shader, source)
        GLES20.glCompileShader(shader)
        val ok = IntArray(1)
        GLES20.glGetShaderiv(shader, GLES20.GL_COMPILE_STATUS, ok, 0)
        if (ok[0] == 0) throw IllegalStateException("Shader failed: ${GLES20.glGetShaderInfoLog(shader)}")
        return shader
      }
      val program = GLES20.glCreateProgram()
      GLES20.glAttachShader(program, compile(GLES20.GL_VERTEX_SHADER, vertex))
      GLES20.glAttachShader(program, compile(GLES20.GL_FRAGMENT_SHADER, fragment))
      GLES20.glLinkProgram(program)
      val ok = IntArray(1)
      GLES20.glGetProgramiv(program, GLES20.GL_LINK_STATUS, ok, 0)
      if (ok[0] == 0) throw IllegalStateException("Shader link failed: ${GLES20.glGetProgramInfoLog(program)}")
      return program
    }
  }
}
