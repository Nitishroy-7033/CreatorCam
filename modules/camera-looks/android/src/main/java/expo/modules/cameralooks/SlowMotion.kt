package expo.modules.cameralooks

import android.content.Context
import android.graphics.SurfaceTexture
import android.media.MediaCodec
import android.media.MediaCodecInfo
import android.media.MediaExtractor
import android.media.MediaFormat
import android.media.MediaMuxer
import android.net.Uri
import android.opengl.EGL14
import android.opengl.EGLConfig
import android.opengl.EGLContext
import android.opengl.EGLDisplay
import android.opengl.EGLExt
import android.opengl.EGLSurface
import android.opengl.GLES11Ext
import android.opengl.GLES30.*
import android.os.Handler
import android.os.HandlerThread
import android.view.Surface
import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.concurrent.Semaphore
import java.util.concurrent.TimeUnit
import kotlin.math.roundToInt
import org.opencv.core.Core
import org.opencv.core.CvType
import org.opencv.core.Mat
import org.opencv.imgproc.Imgproc
import org.opencv.video.DISOpticalFlow
import org.opencv.video.Video

/**
 * Plays a clip slower without stutter. The phone records 30 pictures a second, so slowing down by 4 leaves gaps of
 * three pictures. This works out how every part of the picture moves between two frames and draws the missing ones.
 */
class SlowMotion(
  private val context: Context,
  private val uri: String,
  private val factor: Int,
  private val look: FloatArray?,
  private val onProgress: (Double) -> Unit
) {
  private var display: EGLDisplay = EGL14.EGL_NO_DISPLAY
  private var eglContext: EGLContext = EGL14.EGL_NO_CONTEXT
  private var surface: EGLSurface = EGL14.EGL_NO_SURFACE
  private var width = 0
  private var height = 0
  private var flowWidth = 0
  private var flowHeight = 0

  private lateinit var encoder: MediaCodec
  private lateinit var muxer: MediaMuxer
  private var track = -1
  // Kept for the whole run, because the graphics chip reads it on every draw.
  private val corners = ByteBuffer.allocateDirect(24).order(ByteOrder.nativeOrder()).asFloatBuffer()
    .apply { put(floatArrayOf(-1f, -1f, 3f, -1f, -1f, 3f)).rewind() }
  private val info = MediaCodec.BufferInfo()

  private class Frame(val texture: Int, val target: Int) {
    var time = 0L
    var gray = Mat()
  }

  fun run(): String {
    val output = File(context.cacheDir, "slow-${java.util.UUID.randomUUID()}.mp4")
    val extractor = MediaExtractor()
    var decoder: MediaCodec? = null
    val thread = HandlerThread("slow-motion").apply { start() }
    var ok = false
    try {
      extractor.setDataSource(context, Uri.parse(uri), null)
      val index = (0 until extractor.trackCount).first { extractor.getTrackFormat(it).getString(MediaFormat.KEY_MIME)!!.startsWith("video/") }
      extractor.selectTrack(index)
      val format = extractor.getTrackFormat(index)
      width = format.getInteger(MediaFormat.KEY_WIDTH)
      height = format.getInteger(MediaFormat.KEY_HEIGHT)
      val length = format.getLong(MediaFormat.KEY_DURATION).coerceAtLeast(1)
      val turn = if (format.containsKey(MediaFormat.KEY_ROTATION)) format.getInteger(MediaFormat.KEY_ROTATION) else 0
      // The decoder must not turn the picture itself; the finished file carries the same note about it.
      format.setInteger(MediaFormat.KEY_ROTATION, 0)
      val shrink = maxOf(width, height) / 480.0
      flowWidth = (width / shrink).toInt() / 8 * 8
      flowHeight = (height / shrink).toInt() / 8 * 8

      startEncoder(output, turn)
      startGl()
      val camera = texture(GLES11Ext.GL_TEXTURE_EXTERNAL_OES)
      val ready = Semaphore(0)
      val feed = SurfaceTexture(camera).apply {
        setDefaultBufferSize(width, height)
        setOnFrameAvailableListener({ ready.release() }, Handler(thread.looper))
      }
      val feedSurface = Surface(feed)
      decoder = MediaCodec.createDecoderByType(format.getString(MediaFormat.KEY_MIME)!!)
      decoder.configure(format, feedSurface, null, 0)
      decoder.start()

      val copy = program(COPY_VERTEX, COPY_FRAGMENT)
      val between = program(PLAIN_VERTEX, BETWEEN_FRAGMENT)
      var old = frame()
      var new = frame()
      val small = frame(flowWidth, flowHeight)
      val pixels = ByteBuffer.allocateDirect(flowWidth * flowHeight * 4).order(ByteOrder.nativeOrder())
      val forward = flowTexture()
      val back = flowTexture()
      val flow = DISOpticalFlow.create(DISOpticalFlow.PRESET_FAST)
      val there = Mat()
      val here = Mat()
      val matrix = FloatArray(16)

      var start = -1L
      var count = 0
      var inputDone = false
      while (true) {
        if (!inputDone) {
          val i = decoder.dequeueInputBuffer(0)
          if (i >= 0) {
            val size = extractor.readSampleData(decoder.getInputBuffer(i)!!, 0)
            if (size < 0) {
              decoder.queueInputBuffer(i, 0, 0, 0, MediaCodec.BUFFER_FLAG_END_OF_STREAM)
              inputDone = true
            } else {
              decoder.queueInputBuffer(i, 0, size, extractor.sampleTime, 0)
              extractor.advance()
            }
          }
        }
        val out = decoder.dequeueOutputBuffer(info, 5_000)
        if (out < 0) continue
        val last = info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM != 0
        val time = info.presentationTimeUs
        val hasPicture = info.size > 0
        decoder.releaseOutputBuffer(out, hasPicture)
        if (hasPicture) {
          if (!ready.tryAcquire(3, TimeUnit.SECONDS)) throw LookFailedException("The video stopped while it was read")
          feed.updateTexImage()
          feed.getTransformMatrix(matrix)
          if (start < 0) start = time

          val spare = old
          old = new
          new = spare
          new.time = time - start
          drawCopy(copy, camera, matrix, new.target, width, height)
          drawCopy(copy, camera, matrix, small.target, flowWidth, flowHeight)
          pixels.rewind()
          glReadPixels(0, 0, flowWidth, flowHeight, GL_RGBA, GL_UNSIGNED_BYTE, pixels)
          Imgproc.cvtColor(Mat(flowHeight, flowWidth, CvType.CV_8UC4, pixels), new.gray, Imgproc.COLOR_RGBA2GRAY)

          if (count > 0) {
            flow.calc(old.gray, new.gray, there)
            flow.calc(new.gray, old.gray, here)
            upload(forward, there)
            upload(back, here)
            // Always 30 pictures a second in the finished clip, also when the camera slowed down in dim light.
            val steps = ((new.time - old.time) * factor * 30 / 1e6).roundToInt().coerceIn(1, 60)
            val cut = isCut(old.gray, new.gray)
            for (step in 0 until steps) {
              drawBetween(between, old, new, forward, back, if (cut) 0f else step.toFloat() / steps)
              write((old.time + (new.time - old.time) * step / steps) * factor)
            }
            onProgress((new.time.toDouble() / length).coerceAtMost(1.0))
          }
          count++
        }
        if (last) break
      }
      if (count == 0) throw LookFailedException("The clip is too short")
      drawBetween(between, new, new, forward, back, 0f)
      write(new.time * factor)
      encoder.signalEndOfInputStream()
      drain(true)
      muxer.stop()
      feedSurface.release()
      feed.release()
      ok = true
      return Uri.fromFile(output).toString()
    } finally {
      runCatching { decoder?.stop() }
      runCatching { decoder?.release() }
      extractor.release()
      if (::encoder.isInitialized) {
        runCatching { encoder.stop() }
        runCatching { encoder.release() }
      }
      if (::muxer.isInitialized) runCatching { muxer.release() }
      stopGl()
      thread.quitSafely()
      if (!ok) output.delete()
    }
  }

  /** Two frames with nothing in common, so there is no movement to follow. */
  private fun isCut(a: Mat, b: Mat): Boolean {
    val difference = Mat()
    Core.absdiff(a, b, difference)
    return (Core.mean(difference).`val`[0] > 60).also { difference.release() }
  }

  private fun write(timeUs: Long) {
    EGLExt.eglPresentationTimeANDROID(display, surface, timeUs * 1000)
    EGL14.eglSwapBuffers(display, surface)
    drain(false)
  }

  private fun drain(toTheEnd: Boolean) {
    val out = MediaCodec.BufferInfo()
    while (true) {
      val index = encoder.dequeueOutputBuffer(out, if (toTheEnd) 50_000 else 0)
      if (index == MediaCodec.INFO_TRY_AGAIN_LATER) {
        if (!toTheEnd) return
      } else if (index == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
        track = muxer.addTrack(encoder.outputFormat)
        muxer.start()
      } else if (index >= 0) {
        if (out.size > 0 && track >= 0 && out.flags and MediaCodec.BUFFER_FLAG_CODEC_CONFIG == 0) {
          muxer.writeSampleData(track, encoder.getOutputBuffer(index)!!, out)
        }
        encoder.releaseOutputBuffer(index, false)
        if (out.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM != 0) return
      }
    }
  }

  private fun startEncoder(output: File, turn: Int) {
    val format = MediaFormat.createVideoFormat(MediaFormat.MIMETYPE_VIDEO_AVC, width, height).apply {
      setInteger(MediaFormat.KEY_COLOR_FORMAT, MediaCodecInfo.CodecCapabilities.COLOR_FormatSurface)
      setInteger(MediaFormat.KEY_BIT_RATE, width * height * 7)
      setInteger(MediaFormat.KEY_FRAME_RATE, 30)
      setInteger(MediaFormat.KEY_I_FRAME_INTERVAL, 1)
    }
    encoder = MediaCodec.createEncoderByType(MediaFormat.MIMETYPE_VIDEO_AVC)
    encoder.configure(format, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE)
    muxer = MediaMuxer(output.path, MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4)
    muxer.setOrientationHint(turn)
  }

  private fun startGl() {
    display = EGL14.eglGetDisplay(EGL14.EGL_DEFAULT_DISPLAY)
    EGL14.eglInitialize(display, IntArray(1), 0, IntArray(1), 0)
    val configs = arrayOfNulls<EGLConfig>(1)
    val wanted = intArrayOf(
      EGL14.EGL_RED_SIZE, 8, EGL14.EGL_GREEN_SIZE, 8, EGL14.EGL_BLUE_SIZE, 8,
      EGL14.EGL_RENDERABLE_TYPE, EGLExt.EGL_OPENGL_ES3_BIT_KHR,
      EGLExt.EGL_RECORDABLE_ANDROID, 1, EGL14.EGL_NONE
    )
    EGL14.eglChooseConfig(display, wanted, 0, configs, 0, 1, IntArray(1), 0)
    eglContext = EGL14.eglCreateContext(display, configs[0], EGL14.EGL_NO_CONTEXT, intArrayOf(EGL14.EGL_CONTEXT_CLIENT_VERSION, 3, EGL14.EGL_NONE), 0)
    surface = EGL14.eglCreateWindowSurface(display, configs[0], encoder.createInputSurface(), intArrayOf(EGL14.EGL_NONE), 0)
    if (!EGL14.eglMakeCurrent(display, surface, surface, eglContext)) throw LookFailedException("Could not start the graphics chip")
    encoder.start()
    // One triangle that covers the whole picture; its corners come from this buffer.
    glEnableVertexAttribArray(0)
    glVertexAttribPointer(0, 2, GL_FLOAT, false, 0, corners)
  }

  private fun stopGl() {
    if (display == EGL14.EGL_NO_DISPLAY) return
    EGL14.eglMakeCurrent(display, EGL14.EGL_NO_SURFACE, EGL14.EGL_NO_SURFACE, EGL14.EGL_NO_CONTEXT)
    if (surface != EGL14.EGL_NO_SURFACE) EGL14.eglDestroySurface(display, surface)
    if (eglContext != EGL14.EGL_NO_CONTEXT) EGL14.eglDestroyContext(display, eglContext)
    EGL14.eglReleaseThread()
  }

  private fun texture(kind: Int): Int {
    val id = IntArray(1)
    glGenTextures(1, id, 0)
    glBindTexture(kind, id[0])
    glTexParameteri(kind, GL_TEXTURE_MIN_FILTER, GL_LINEAR)
    glTexParameteri(kind, GL_TEXTURE_MAG_FILTER, GL_LINEAR)
    glTexParameteri(kind, GL_TEXTURE_WRAP_S, GL_CLAMP_TO_EDGE)
    glTexParameteri(kind, GL_TEXTURE_WRAP_T, GL_CLAMP_TO_EDGE)
    return id[0]
  }

  private fun frame(w: Int = width, h: Int = height): Frame {
    val picture = texture(GL_TEXTURE_2D)
    glTexStorage2D(GL_TEXTURE_2D, 1, GL_RGBA8, w, h)
    val target = IntArray(1)
    glGenFramebuffers(1, target, 0)
    glBindFramebuffer(GL_FRAMEBUFFER, target[0])
    glFramebufferTexture2D(GL_FRAMEBUFFER, GL_COLOR_ATTACHMENT0, GL_TEXTURE_2D, picture, 0)
    return Frame(picture, target[0])
  }

  private fun flowTexture(): Int {
    val id = texture(GL_TEXTURE_2D)
    glTexStorage2D(GL_TEXTURE_2D, 1, GL_RG16F, flowWidth, flowHeight)
    return id
  }

  private val flowBytes by lazy { ByteBuffer.allocateDirect(flowWidth * flowHeight * 8).order(ByteOrder.nativeOrder()) }

  private fun upload(texture: Int, flow: Mat) {
    val view = Mat(flowHeight, flowWidth, CvType.CV_32FC2, flowBytes)
    Imgproc.blur(flow, view, org.opencv.core.Size(5.0, 5.0)) // small wobbles in the movement would show as shimmer
    flowBytes.rewind()
    glBindTexture(GL_TEXTURE_2D, texture)
    glTexSubImage2D(GL_TEXTURE_2D, 0, 0, 0, flowWidth, flowHeight, GL_RG, GL_FLOAT, flowBytes)
  }

  private fun drawCopy(program: Int, source: Int, matrix: FloatArray, target: Int, w: Int, h: Int) {
    glBindFramebuffer(GL_FRAMEBUFFER, target)
    glViewport(0, 0, w, h)
    glUseProgram(program)
    glActiveTexture(GL_TEXTURE0)
    glBindTexture(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, source)
    glUniformMatrix4fv(glGetUniformLocation(program, "turn"), 1, false, matrix, 0)
    glDrawArrays(GL_TRIANGLES, 0, 3)
  }

  private fun drawBetween(program: Int, a: Frame, b: Frame, forward: Int, back: Int, t: Float) {
    glBindFramebuffer(GL_FRAMEBUFFER, 0)
    glViewport(0, 0, width, height)
    glUseProgram(program)
    listOf("before" to a.texture, "after" to b.texture, "forward" to forward, "back" to back).forEachIndexed { i, (name, id) ->
      glActiveTexture(GL_TEXTURE0 + i)
      glBindTexture(GL_TEXTURE_2D, id)
      glUniform1i(glGetUniformLocation(program, name), i)
    }
    glActiveTexture(GL_TEXTURE0)
    glUniform1f(glGetUniformLocation(program, "t"), t)
    glUniform2f(glGetUniformLocation(program, "size"), flowWidth.toFloat(), flowHeight.toFloat())
    val m = look ?: PLAIN
    glUniformMatrix3fv(glGetUniformLocation(program, "look"), 1, false, floatArrayOf(m[0], m[5], m[10], m[1], m[6], m[11], m[2], m[7], m[12]), 0)
    glUniform3f(glGetUniformLocation(program, "lift"), m[4] / 255, m[9] / 255, m[14] / 255)
    glDrawArrays(GL_TRIANGLES, 0, 3)
  }

  private fun program(vertex: String, fragment: String): Int {
    val id = glCreateProgram()
    for ((kind, text) in listOf(GL_VERTEX_SHADER to vertex, GL_FRAGMENT_SHADER to fragment)) {
      val shader = glCreateShader(kind)
      glShaderSource(shader, text)
      glCompileShader(shader)
      val done = IntArray(1)
      glGetShaderiv(shader, GL_COMPILE_STATUS, done, 0)
      if (done[0] == 0) throw LookFailedException("Shader: ${glGetShaderInfoLog(shader)}")
      glAttachShader(id, shader)
    }
    glBindAttribLocation(id, 0, "corner")
    glLinkProgram(id)
    return id
  }

  companion object {
    private val PLAIN = floatArrayOf(1f, 0f, 0f, 0f, 0f, 0f, 1f, 0f, 0f, 0f, 0f, 0f, 1f, 0f, 0f, 0f, 0f, 0f, 1f, 0f)

    private const val COPY_VERTEX = """#version 300 es
in vec2 corner; uniform mat4 turn; out vec2 at;
void main() { gl_Position = vec4(corner, 0.0, 1.0); at = (turn * vec4(corner * 0.5 + 0.5, 0.0, 1.0)).xy; }"""

    private const val COPY_FRAGMENT = """#version 300 es
#extension GL_OES_EGL_image_external_essl3 : require
precision highp float;
in vec2 at; uniform samplerExternalOES camera; out vec4 color;
void main() { color = texture(camera, at); }"""

    private const val PLAIN_VERTEX = """#version 300 es
in vec2 corner; out vec2 at;
void main() { gl_Position = vec4(corner, 0.0, 1.0); at = corner * 0.5 + 0.5; }"""

    // Follows the movement from both sides to the moment t and mixes the two results. Where they disagree, something
    // was hidden in one of the frames, and the nearer frame is used.
    private const val BETWEEN_FRAGMENT = """#version 300 es
precision highp float;
in vec2 at; out vec4 color;
uniform sampler2D before, after, forward, back;
uniform float t; uniform vec2 size; uniform mat3 look; uniform vec3 lift;
void main() {
  vec3 c;
  if (t <= 0.0) c = texture(before, at).rgb;
  else {
    vec2 f = texture(forward, at).rg / size;
    vec2 b = texture(back, at).rg / size;
    vec2 toBefore = -(1.0 - t) * t * f + t * t * b;
    vec2 toAfter = (1.0 - t) * (1.0 - t) * f - t * (1.0 - t) * b;
    vec3 p = texture(before, at + toBefore).rgb;
    vec3 q = texture(after, at + toAfter).rgb;
    vec3 even = mix(p, q, t);
    float doubt = smoothstep(0.12, 0.4, length(p - q));
    c = mix(even, t < 0.5 ? p : q, doubt);
  }
  color = vec4(clamp(look * c + lift, 0.0, 1.0), 1.0);
}"""
  }
}
