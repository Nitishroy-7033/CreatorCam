package expo.modules.cameralooks

import android.media.Image
import android.media.MediaCodec
import android.media.MediaCodecInfo
import android.media.MediaFormat
import android.media.MediaMuxer
import androidx.camera.core.ImageProxy
import java.io.File
import java.nio.ByteBuffer

/** Writes camera frames, taken far apart, into a video that plays them at 30 a second. */
class TimeLapse(private val file: File, first: ImageProxy) {
  private val width = first.width
  private val height = first.height
  private val codec: MediaCodec = MediaCodec.createEncoderByType(MediaFormat.MIMETYPE_VIDEO_AVC)
  private val muxer = MediaMuxer(file.path, MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4)
  private val info = MediaCodec.BufferInfo()
  private var track = -1
  var frames = 0
    private set

  init {
    val format = MediaFormat.createVideoFormat(MediaFormat.MIMETYPE_VIDEO_AVC, width, height).apply {
      setInteger(MediaFormat.KEY_COLOR_FORMAT, MediaCodecInfo.CodecCapabilities.COLOR_FormatYUV420Flexible)
      setInteger(MediaFormat.KEY_BIT_RATE, width * height * 10)
      setInteger(MediaFormat.KEY_FRAME_RATE, FPS)
      setInteger(MediaFormat.KEY_I_FRAME_INTERVAL, 1)
    }
    codec.configure(format, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE)
    codec.start()
    muxer.setOrientationHint(first.imageInfo.rotationDegrees)
  }

  fun add(frame: ImageProxy) {
    val index = codec.dequeueInputBuffer(1_000_000)
    if (index < 0) return
    val target = codec.getInputImage(index) ?: throw LookFailedException("The video encoder gave no picture to fill")
    for (i in 0..2) copy(frame, target, i)
    codec.queueInputBuffer(index, 0, width * height * 3 / 2, time(frames), 0)
    frames++
    drain(false)
  }

  /** Closes the video. Returns false when there was nothing in it. */
  fun finish(): Boolean {
    try {
      val index = codec.dequeueInputBuffer(2_000_000)
      if (index >= 0) codec.queueInputBuffer(index, 0, 0, time(frames), MediaCodec.BUFFER_FLAG_END_OF_STREAM)
      drain(true)
      if (track >= 0) muxer.stop()
    } finally {
      codec.stop()
      codec.release()
      muxer.release()
    }
    return frames > 0 && track >= 0
  }

  private fun time(frame: Int) = frame * 1_000_000L / FPS

  private fun drain(toTheEnd: Boolean) {
    val giveUp = System.nanoTime() + 5_000_000_000
    while (true) {
      val index = codec.dequeueOutputBuffer(info, if (toTheEnd) 10_000 else 0)
      if (index == MediaCodec.INFO_TRY_AGAIN_LATER) {
        if (!toTheEnd || System.nanoTime() > giveUp) return
      } else if (index == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
        track = muxer.addTrack(codec.outputFormat)
        muxer.start()
      } else if (index >= 0) {
        val isSetup = info.flags and MediaCodec.BUFFER_FLAG_CODEC_CONFIG != 0
        if (info.size > 0 && !isSetup && track >= 0) muxer.writeSampleData(track, codec.getOutputBuffer(index)!!, info)
        codec.releaseOutputBuffer(index, false)
        if (info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM != 0) return
      }
    }
  }

  // The camera and the encoder may lay their bytes out differently, so copy row by row.
  private fun copy(from: ImageProxy, to: Image, i: Int) {
    val source = from.planes[i]
    val target = to.planes[i]
    val w = if (i == 0) width else width / 2
    val h = if (i == 0) height else height / 2
    val input: ByteBuffer = source.buffer.duplicate()
    val output: ByteBuffer = target.buffer
    if (source.pixelStride == 1 && target.pixelStride == 1) {
      for (y in 0 until h) {
        input.limit(y * source.rowStride + w).position(y * source.rowStride)
        output.position(y * target.rowStride)
        output.put(input)
      }
      return
    }
    val readLine = ByteArray((w - 1) * source.pixelStride + 1)
    val writeLine = ByteArray((w - 1) * target.pixelStride + 1)
    for (y in 0 until h) {
      input.position(y * source.rowStride)
      input.get(readLine)
      // The bytes in between belong to the other colour, so read them before writing them back.
      output.position(y * target.rowStride)
      output.get(writeLine)
      for (x in 0 until w) writeLine[x * target.pixelStride] = readLine[x * source.pixelStride]
      output.position(y * target.rowStride)
      output.put(writeLine)
    }
  }

  companion object {
    const val FPS = 30
  }
}
