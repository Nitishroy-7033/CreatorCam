package expo.modules.cameralooks

import android.content.Context
import android.graphics.Bitmap
import android.graphics.SurfaceTexture
import android.media.MediaCodec
import android.media.MediaExtractor
import android.media.MediaFormat
import android.net.Uri
import android.opengl.GLES11Ext
import android.opengl.GLES20
import android.opengl.GLUtils
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.os.SystemClock
import android.view.Surface
import androidx.annotation.OptIn
import androidx.media3.common.OverlaySettings
import androidx.media3.common.VideoFrameProcessingException
import androidx.media3.common.util.Size
import androidx.media3.common.util.UnstableApi
import androidx.media3.effect.StaticOverlaySettings
import androidx.media3.effect.TextureOverlay
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.nio.FloatBuffer
import java.util.concurrent.Semaphore
import java.util.concurrent.TimeUnit
import kotlin.math.roundToInt

/**
 * One video layer in the saved video. Each picture of the main video asks for the picture of the layer at the same
 * time. It is decoded here and drawn with its look into a texture. All calls come from the thread that draws the video.
 */
@OptIn(UnstableApi::class)
class LayerPicture(private val context: Context, private val items: List<EditPlan.Layer>, private val width: Int, private val height: Int) : TextureOverlay() {
  private var item: EditPlan.Layer? = null
  private var video: LayerVideo? = null
  private var brush: Brush? = null
  private var blank = 0
  private var target = 0
  private var frame = 0

  private fun at(time: Long): EditPlan.Layer? = (time / 1_000_000.0).let { t -> items.firstOrNull { t >= it.at && t < it.at + it.clip.length } }

  /** The size on the canvas in pixels, and how much smaller it is drawn when that is more than the graphics chip should hold. */
  private fun sizeOf(layer: EditPlan.Layer): Triple<Int, Int, Float> {
    val (w, h) = layer.fit(width.toFloat(), height.toFloat())
    val small = minOf(1f, 2560 / maxOf(w, h))
    return Triple((w * small).roundToInt().coerceAtLeast(2), (h * small).roundToInt().coerceAtLeast(2), small)
  }

  override fun getTextureSize(time: Long): Size = at(time)?.let { sizeOf(it) }?.let { Size(it.first, it.second) } ?: Size(1, 1)

  override fun getOverlaySettings(time: Long): OverlaySettings {
    val layer = at(time) ?: return StaticOverlaySettings.Builder().setAlphaScale(0f).build()
    val small = sizeOf(layer).third
    // The place is given from -1 to 1 with up as plus, and turning goes the other way round.
    return StaticOverlaySettings.Builder().setBackgroundFrameAnchor(layer.x * 2 - 1, 1 - layer.y * 2).setRotationDegrees(-layer.turn).setScale(1 / small, 1 / small).build()
  }

  override fun getTextureId(time: Long): Int {
    val layer = at(time)
    try {
      if (layer !== item) {
        close()
        item = layer
        if (layer != null) open(layer)
      }
      if (layer == null) {
        if (blank == 0) blank = texture(GLES20.GL_TEXTURE_2D).also { GLES20.glTexImage2D(GLES20.GL_TEXTURE_2D, 0, GLES20.GL_RGBA, 1, 1, 0, GLES20.GL_RGBA, GLES20.GL_UNSIGNED_BYTE, null) }
        return blank
      }
      video?.let { v ->
        val file = layer.clip.start + (time / 1_000_000.0 - layer.at) * layer.clip.speed
        if (v.show((file * 1_000_000).toLong())) paint(v.texture, v.turned())
      }
      return target
    } catch (e: VideoFrameProcessingException) {
      throw e
    } catch (e: Exception) {
      throw VideoFrameProcessingException("Video layer failed", e)
    }
  }

  private fun open(layer: EditPlan.Layer) {
    val (w, h) = sizeOf(layer)
    val bound = intArrayOf(0)
    GLES20.glGetIntegerv(GLES20.GL_FRAMEBUFFER_BINDING, bound, 0)
    target = texture(GLES20.GL_TEXTURE_2D)
    GLES20.glTexImage2D(GLES20.GL_TEXTURE_2D, 0, GLES20.GL_RGBA, w, h, 0, GLES20.GL_RGBA, GLES20.GL_UNSIGNED_BYTE, null)
    frame = IntArray(1).also { GLES20.glGenFramebuffers(1, it, 0) }[0]
    GLES20.glBindFramebuffer(GLES20.GL_FRAMEBUFFER, frame)
    GLES20.glFramebufferTexture2D(GLES20.GL_FRAMEBUFFER, GLES20.GL_COLOR_ATTACHMENT0, GLES20.GL_TEXTURE_2D, target, 0)
    GLES20.glBindFramebuffer(GLES20.GL_FRAMEBUFFER, bound[0])
    brush = Brush(layer.clip, !layer.clip.photo)
    if (layer.clip.photo) {
      val picture = EditMedia.photo(context, layer.clip.uri, maxOf(w, h)).let { if (it.config == Bitmap.Config.ARGB_8888) it else it.copy(Bitmap.Config.ARGB_8888, false) }
      val from = texture(GLES20.GL_TEXTURE_2D)
      GLUtils.texImage2D(GLES20.GL_TEXTURE_2D, 0, picture, 0)
      picture.recycle()
      paint(from, FLIPPED)
      GLES20.glDeleteTextures(1, intArrayOf(from), 0)
    } else {
      video = LayerVideo(context, layer.clip.uri, (layer.clip.start * 1_000_000).toLong(), texture(GLES11Ext.GL_TEXTURE_EXTERNAL_OES))
    }
  }

  /** Draws into the texture of this layer, and leaves everything else as it was for the effect that asked. */
  private fun paint(from: Int, turn: FloatArray) {
    val (w, h) = sizeOf(item ?: return)
    val bound = intArrayOf(0)
    val view = IntArray(4)
    val program = intArrayOf(0)
    val unit = intArrayOf(0)
    GLES20.glGetIntegerv(GLES20.GL_FRAMEBUFFER_BINDING, bound, 0)
    GLES20.glGetIntegerv(GLES20.GL_VIEWPORT, view, 0)
    GLES20.glGetIntegerv(GLES20.GL_CURRENT_PROGRAM, program, 0)
    GLES20.glGetIntegerv(GLES20.GL_ACTIVE_TEXTURE, unit, 0)
    val blend = GLES20.glIsEnabled(GLES20.GL_BLEND)
    GLES20.glDisable(GLES20.GL_BLEND)
    GLES20.glBindFramebuffer(GLES20.GL_FRAMEBUFFER, frame)
    GLES20.glViewport(0, 0, w, h)
    brush?.draw(from, turn)
    GLES20.glBindFramebuffer(GLES20.GL_FRAMEBUFFER, bound[0])
    GLES20.glViewport(view[0], view[1], view[2], view[3])
    GLES20.glUseProgram(program[0])
    GLES20.glActiveTexture(unit[0])
    if (blend) GLES20.glEnable(GLES20.GL_BLEND)
  }

  private fun close() {
    video?.close()
    video = null
    brush?.close()
    brush = null
    if (frame != 0) GLES20.glDeleteFramebuffers(1, intArrayOf(frame), 0)
    if (target != 0) GLES20.glDeleteTextures(1, intArrayOf(target), 0)
    frame = 0
    target = 0
    item = null
  }

  override fun release() {
    close()
    if (blank != 0) GLES20.glDeleteTextures(1, intArrayOf(blank), 0)
    blank = 0
    super.release()
  }

  private companion object {
    /** A photo starts at the top, a texture at the bottom. */
    val FLIPPED = floatArrayOf(1f, 0f, 0f, 0f, 0f, -1f, 0f, 0f, 0f, 0f, 1f, 0f, 0f, 1f, 0f, 1f)

    fun texture(kind: Int): Int {
      val id = IntArray(1).also { GLES20.glGenTextures(1, it, 0) }[0]
      GLES20.glBindTexture(kind, id)
      for (filter in intArrayOf(GLES20.GL_TEXTURE_MIN_FILTER, GLES20.GL_TEXTURE_MAG_FILTER)) GLES20.glTexParameteri(kind, filter, GLES20.GL_LINEAR)
      for (wrap in intArrayOf(GLES20.GL_TEXTURE_WRAP_S, GLES20.GL_TEXTURE_WRAP_T)) GLES20.glTexParameteri(kind, wrap, GLES20.GL_CLAMP_TO_EDGE)
      return id
    }
  }

  /** Draws a picture with the look of the clip: first the LUT, then the matrix, the same order as in the preview. */
  private class Brush(clip: EditPlan.Clip, private val live: Boolean) {
    private val lut = clip.lut?.let { Lut.load(it) }
    private val amount = clip.lutAmount
    private val matrix = clip.matrix
    private var table = 0
    private val program: Int

    init {
      val kind = if (live) "#extension GL_OES_EGL_image_external : require\n" else ""
      program = GLES20.glCreateProgram()
      GLES20.glAttachShader(program, shader(GLES20.GL_VERTEX_SHADER, "attribute vec4 place; uniform mat4 turn; varying vec2 p; void main() { gl_Position = place; p = (turn * vec4(place.xy * 0.5 + 0.5, 0.0, 1.0)).xy; }"))
      GLES20.glAttachShader(program, shader(GLES20.GL_FRAGMENT_SHADER, kind + PAINT.replace("PICTURE", if (live) "samplerExternalOES" else "sampler2D")))
      GLES20.glLinkProgram(program)
      val good = intArrayOf(0)
      GLES20.glGetProgramiv(program, GLES20.GL_LINK_STATUS, good, 0)
      if (good[0] == 0) throw VideoFrameProcessingException("Layer shader: ${GLES20.glGetProgramInfoLog(program)}")
      lut?.let {
        table = texture(GLES20.GL_TEXTURE_2D)
        GLUtils.texImage2D(GLES20.GL_TEXTURE_2D, 0, it.strip(), 0)
      }
    }

    private fun shader(kind: Int, text: String): Int {
      val id = GLES20.glCreateShader(kind)
      GLES20.glShaderSource(id, text)
      GLES20.glCompileShader(id)
      val good = intArrayOf(0)
      GLES20.glGetShaderiv(id, GLES20.GL_COMPILE_STATUS, good, 0)
      if (good[0] == 0) throw VideoFrameProcessingException("Layer shader: ${GLES20.glGetShaderInfoLog(id)}")
      return id
    }

    private fun uniform(name: String) = GLES20.glGetUniformLocation(program, name)

    fun draw(from: Int, turn: FloatArray) {
      GLES20.glUseProgram(program)
      GLES20.glActiveTexture(GLES20.GL_TEXTURE0)
      GLES20.glBindTexture(if (live) GLES11Ext.GL_TEXTURE_EXTERNAL_OES else GLES20.GL_TEXTURE_2D, from)
      GLES20.glUniform1i(uniform("picture"), 0)
      GLES20.glActiveTexture(GLES20.GL_TEXTURE1)
      GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, table)
      GLES20.glUniform1i(uniform("table"), 1)
      GLES20.glUniform1f(uniform("size"), lut?.size?.toFloat() ?: 0f)
      GLES20.glUniform1f(uniform("amount"), amount)
      lut?.let { l ->
        GLES20.glUniform3fv(uniform("low"), 1, l.from, 0)
        GLES20.glUniform3fv(uniform("scale"), 1, FloatArray(3) { 1 / (l.to[it] - l.from[it]) }, 0)
      }
      val m = matrix ?: ORIGINAL
      GLES20.glUniformMatrix3fv(uniform("look"), 1, false, floatArrayOf(m[0], m[5], m[10], m[1], m[6], m[11], m[2], m[7], m[12]), 0)
      GLES20.glUniform3f(uniform("plus"), m[4] / 255f, m[9] / 255f, m[14] / 255f)
      GLES20.glUniformMatrix4fv(uniform("turn"), 1, false, turn, 0)
      val place = GLES20.glGetAttribLocation(program, "place")
      GLES20.glBindBuffer(GLES20.GL_ARRAY_BUFFER, 0)
      GLES20.glEnableVertexAttribArray(place)
      GLES20.glVertexAttribPointer(place, 2, GLES20.GL_FLOAT, false, 0, CORNERS)
      GLES20.glDrawArrays(GLES20.GL_TRIANGLE_STRIP, 0, 4)
      GLES20.glDisableVertexAttribArray(place)
    }

    fun close() {
      GLES20.glDeleteProgram(program)
      if (table != 0) GLES20.glDeleteTextures(1, intArrayOf(table), 0)
    }

    private companion object {
      val ORIGINAL = floatArrayOf(1f, 0f, 0f, 0f, 0f, 0f, 1f, 0f, 0f, 0f, 0f, 0f, 1f, 0f, 0f, 0f, 0f, 0f, 1f, 0f)
      val CORNERS: FloatBuffer = ByteBuffer.allocateDirect(32).order(ByteOrder.nativeOrder()).asFloatBuffer().apply { put(floatArrayOf(-1f, -1f, 1f, -1f, -1f, 1f, 1f, 1f)).position(0) }

      // The table holds all blue slices side by side, the same as in Lut.liveEffect.
      const val PAINT = """
        precision highp float;
        varying vec2 p;
        uniform PICTURE picture;
        uniform sampler2D table;
        uniform float size;
        uniform float amount;
        uniform vec3 low;
        uniform vec3 scale;
        uniform mat3 look;
        uniform vec3 plus;

        vec3 slice(vec2 at, float b) { return texture2D(table, vec2((b * size + at.x + 0.5) / (size * size), (at.y + 0.5) / size)).rgb; }

        void main() {
          vec3 c = texture2D(picture, p).rgb;
          if (size > 0.0) {
            vec3 v = clamp((c - low) * scale, 0.0, 1.0) * (size - 1.0);
            float z = min(floor(v.z), size - 2.0);
            c = mix(c, mix(slice(v.xy, z), slice(v.xy, z + 1.0), v.z - z), amount);
          }
          gl_FragColor = vec4(clamp(look * c + plus, 0.0, 1.0), 1.0);
        }
      """
    }
  }
}

/** Plays a video file forward picture by picture into a texture, as fast as it is asked for. */
private class LayerVideo(context: Context, uri: Uri, start: Long, val texture: Int) {
  private val reader = MediaExtractor()
  private val thread = HandlerThread("edit-layer").apply { start() }
  private val arrived = Semaphore(0)
  private val holder = SurfaceTexture(texture).apply { setOnFrameAvailableListener({ arrived.release() }, Handler(thread.looper)) }
  private val surface = Surface(holder)
  private var codec: MediaCodec? = null
  private val info = MediaCodec.BufferInfo()
  private var fed = false
  private var ended = false
  private var ahead: Pair<Int, Long>? = null // decoded, but its time has not come
  private var any = false

  init {
    try {
      reader.setDataSource(context, uri, null)
      val track = (0 until reader.trackCount).firstOrNull { reader.getTrackFormat(it).getString(MediaFormat.KEY_MIME)?.startsWith("video/") == true } ?: throw VideoFrameProcessingException("No video in this layer")
      reader.selectTrack(track)
      reader.seekTo(start, MediaExtractor.SEEK_TO_PREVIOUS_SYNC)
      val format = reader.getTrackFormat(track)
      val transfer = if (format.containsKey(MediaFormat.KEY_COLOR_TRANSFER)) format.getInteger(MediaFormat.KEY_COLOR_TRANSFER) else 0
      if (Build.VERSION.SDK_INT >= 31 && (transfer == MediaFormat.COLOR_TRANSFER_HLG || transfer == MediaFormat.COLOR_TRANSFER_ST2084)) {
        format.setInteger(MediaFormat.KEY_COLOR_TRANSFER_REQUEST, MediaFormat.COLOR_TRANSFER_SDR_VIDEO)
      }
      codec = MediaCodec.createDecoderByType(format.getString(MediaFormat.KEY_MIME)!!).also {
        it.configure(format, surface, null, 0)
        it.start()
      }
    } catch (e: Exception) {
      close()
      throw e
    }
  }

  /** Puts the picture of this moment on the texture. False when it is already there. */
  fun show(time: Long): Boolean {
    val codec = codec ?: return false
    var chosen: Int? = null
    while (true) {
      val next = ahead ?: decode(codec) ?: break
      if (next.second > time && (any || chosen != null)) {
        ahead = next
        break
      }
      ahead = null
      // Only the last one that is not too late is shown.
      chosen?.let { codec.releaseOutputBuffer(it, false) }
      chosen = next.first
      if (next.second > time) break
    }
    codec.releaseOutputBuffer(chosen ?: return false, true)
    if (!arrived.tryAcquire(3, TimeUnit.SECONDS)) throw VideoFrameProcessingException("A video layer gave no picture")
    holder.updateTexImage()
    any = true
    return true
  }

  /** The next picture of the file and its time, or null at the end. */
  private fun decode(codec: MediaCodec): Pair<Int, Long>? {
    val since = SystemClock.elapsedRealtime()
    while (!ended) {
      if (!fed) {
        val i = codec.dequeueInputBuffer(0)
        if (i >= 0) {
          val size = reader.readSampleData(codec.getInputBuffer(i)!!, 0)
          fed = size < 0
          codec.queueInputBuffer(i, 0, maxOf(size, 0), maxOf(reader.sampleTime, 0), if (fed) MediaCodec.BUFFER_FLAG_END_OF_STREAM else 0)
          reader.advance()
        }
      }
      val o = codec.dequeueOutputBuffer(info, 5000)
      if (o >= 0) {
        if (info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM != 0) ended = true
        if (info.size > 0) return o to info.presentationTimeUs
        codec.releaseOutputBuffer(o, false)
      } else if (SystemClock.elapsedRealtime() - since > 5000) {
        throw VideoFrameProcessingException("A video layer could not be read")
      }
    }
    return null
  }

  /** How the picture lies in the texture; also turns videos that were filmed upright. */
  fun turned() = FloatArray(16).also { holder.getTransformMatrix(it) }

  fun close() {
    runCatching { codec?.release() }
    codec = null
    reader.release()
    surface.release()
    holder.release()
    thread.quitSafely()
    GLES20.glDeleteTextures(1, intArrayOf(texture), 0)
  }
}
