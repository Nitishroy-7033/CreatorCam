package expo.modules.cameralooks

import android.media.MediaCodec
import android.media.MediaCodecInfo
import android.media.MediaExtractor
import android.media.MediaFormat
import android.media.MediaMetadataRetriever
import android.media.MediaMuxer
import android.util.Log
import java.io.File
import java.io.RandomAccessFile
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.abs
import kotlin.math.sqrt

/**
 * Puts the other phone's full-quality recording (a WAV file) into a finished clip in place of its live sound.
 * The picture is copied as it is, sample for sample; only the sound is encoded again.
 */
object AudioSwap {
  private const val TAG = "AudioSwap"

  class Wav(val rate: Int, val channels: Int, val dataAt: Long, val dataBytes: Long) {
    val frames get() = dataBytes / (2 * channels)
  }

  fun readWav(file: File): Wav? = RandomAccessFile(file, "r").use { f ->
    val head = ByteArray(12)
    f.readFully(head)
    if (String(head, 0, 4) != "RIFF" || String(head, 8, 4) != "WAVE") return null
    var rate = 0
    var chans = 0
    while (f.filePointer + 8 <= f.length()) {
      val chunk = ByteArray(8)
      f.readFully(chunk)
      val id = String(chunk, 0, 4)
      val size = ByteBuffer.wrap(chunk, 4, 4).order(ByteOrder.LITTLE_ENDIAN).int.toLong() and 0xFFFFFFFFL
      if (id == "fmt ") {
        val fmt = ByteArray(16)
        f.readFully(fmt)
        val b = ByteBuffer.wrap(fmt).order(ByteOrder.LITTLE_ENDIAN)
        if (b.getShort(0).toInt() != 1 || b.getShort(14).toInt() != 16) return null // 16-bit PCM only
        chans = b.getShort(2).toInt()
        rate = b.getInt(4)
        f.seek(f.filePointer + size - 16 + (size and 1))
      } else if (id == "data") {
        if (rate <= 0 || chans !in 1..2) return null
        return Wav(rate, chans, f.filePointer, minOf(size, f.length() - f.filePointer))
      } else f.seek(f.filePointer + size + (size and 1))
    }
    null
  }

  /** Loudness of the recording, one value per millisecond, for its first `ms` milliseconds. */
  fun envelope(file: File, wav: Wav, ms: Int): FloatArray {
    val bins = minOf(ms.toLong(), wav.frames * 1000 / wav.rate).toInt()
    val need = (bins.toLong() * wav.rate / 1000).toInt()
    val out = FloatArray(bins)
    val bytes = ByteArray(need * 2 * wav.channels)
    RandomAccessFile(file, "r").use { f ->
      f.seek(wav.dataAt)
      f.readFully(bytes)
    }
    val s = ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN).asShortBuffer()
    for (i in 0 until bins) {
      // Bin i holds the frames of millisecond i, also at 44.1 kHz where that is not a whole number.
      val from = (i.toLong() * wav.rate / 1000).toInt()
      val to = ((i + 1L) * wav.rate / 1000).toInt()
      var sum = 0f
      for (k in from * wav.channels until to * wav.channels) sum += abs(s[k].toInt())
      out[i] = sum / ((to - from) * wav.channels)
    }
    return out
  }

  /**
   * Where the recording starts in the clip, in nanoseconds. `guess` comes from the clocks; `live` is the loudness of
   * the clip's own live sound (one value per ms, starting at `liveStart`). Matching the two finds the exact place
   * when there is enough sound to match; otherwise the guess is used.
   */
  fun align(guess: Long, live: FloatArray, liveStart: Long, copy: FloatArray): Long {
    if (live.size < 2000 || copy.size < 2000) return guess
    val g = (guess / 1_000_000).toInt()
    val ls = (liveStart / 1_000_000).toInt()
    var best = g
    var bestScore = -1.0
    for (o in g - 600..g + 600) {
      // live[i] is clip time ls + i; the copy holds that moment at (ls + i - o).
      var n = 0
      var sx = 0.0; var sy = 0.0; var sxx = 0.0; var syy = 0.0; var sxy = 0.0
      var i = maxOf(0, o - ls)
      while (i < live.size) {
        val j = ls + i - o
        if (j >= copy.size) break
        val x = live[i].toDouble()
        val y = copy[j].toDouble()
        sx += x; sy += y; sxx += x * x; syy += y * y; sxy += x * y
        n++
        i++
      }
      if (n < 1500) continue
      val cov = sxy - sx * sy / n
      val vx = sxx - sx * sx / n
      val vy = syy - sy * sy / n
      if (vx <= 0 || vy <= 0) continue
      val r = cov / sqrt(vx * vy)
      if (r > bestScore) {
        bestScore = r
        best = o
      }
    }
    Log.i(TAG, "clock guess $g ms, sound match $best ms (score ${"%.2f".format(bestScore)})")
    return if (bestScore >= 0.5) best * 1_000_000L else guess
  }

  /** Replaces the clip's sound with the recording, which starts at `offset` ns in the clip. True when it worked. */
  fun swap(clip: File, wavFile: File, wav: Wav, offset: Long): Boolean {
    val temp = File(clip.parentFile, clip.nameWithoutExtension + ".swap.mp4")
    val video = MediaExtractor()
    try {
      video.setDataSource(clip.path)
      val track = (0 until video.trackCount).firstOrNull { video.getTrackFormat(it).getString(MediaFormat.KEY_MIME)!!.startsWith("video/") } ?: return false
      val videoFormat = video.getTrackFormat(track)
      video.selectTrack(track)
      val length = videoFormat.getLong(MediaFormat.KEY_DURATION) // µs
      val turn = MediaMetadataRetriever().run {
        try { setDataSource(clip.path); extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_ROTATION)?.toIntOrNull() ?: 0 } finally { release() }
      }

      val (soundFormat, sound) = encode(wavFile, wav, offset, length)
      val muxer = MediaMuxer(temp.path, MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4)
      try {
        muxer.setOrientationHint(turn)
        val v = muxer.addTrack(videoFormat)
        val a = muxer.addTrack(soundFormat)
        muxer.start()
        val buf = ByteBuffer.allocate(videoFormat.getIntOrNull(MediaFormat.KEY_MAX_INPUT_SIZE) ?: (8 shl 20))
        val info = MediaCodec.BufferInfo()
        var s = 0
        while (true) {
          val size = video.readSampleData(buf, 0)
          if (size < 0) break
          val at = video.sampleTime
          // The sound up to this picture goes first, so the two are mixed evenly through the file.
          while (s < sound.size && sound[s].second.presentationTimeUs <= at) {
            muxer.writeSampleData(a, ByteBuffer.wrap(sound[s].first), sound[s].second)
            s++
          }
          info.set(0, size, at, if (video.sampleFlags and MediaExtractor.SAMPLE_FLAG_SYNC != 0) MediaCodec.BUFFER_FLAG_KEY_FRAME else 0)
          muxer.writeSampleData(v, buf, info)
          video.advance()
        }
        while (s < sound.size) {
          muxer.writeSampleData(a, ByteBuffer.wrap(sound[s].first), sound[s].second)
          s++
        }
        muxer.stop()
      } finally {
        runCatching { muxer.release() }
      }
      if (!temp.renameTo(clip)) {
        temp.copyTo(clip, overwrite = true)
        temp.delete()
      }
      return true
    } catch (e: Exception) {
      Log.e(TAG, "The full-quality sound could not be put in, so the clip keeps its live sound", e)
      temp.delete()
      return false
    } finally {
      video.release()
    }
  }

  private fun channelsOf(wav: Wav) = wav.channels

  /**
   * One steady gain for the whole recording. A web page gets the phone's mic raw (no auto gain, so no
   * pumping or noise boost), which is much quieter than a camera app's sound. This lifts the loud
   * parts (speech) to about -18 dB, never lets the loudest peak pass -1 dB, never adds more than
   * +24 dB and never makes it quieter. Same gain everywhere, so the iPhone's sound is not changed,
   * only made louder.
   */
  private fun gainFor(file: File, wav: Wav): Float {
    val block = wav.rate / 20 * wav.channels // 50 ms
    val levels = ArrayList<Double>()
    var peak = 0
    RandomAccessFile(file, "r").use { f ->
      f.seek(wav.dataAt)
      val buf = ByteArray(block * 2)
      var left = wav.dataBytes
      while (left >= buf.size) {
        f.readFully(buf); left -= buf.size
        var sum = 0.0
        for (k in 0 until block) {
          val v = ((buf[2 * k + 1].toInt() shl 8) or (buf[2 * k].toInt() and 0xff))
          sum += v.toDouble() * v; peak = maxOf(peak, abs(v))
        }
        levels.add(Math.sqrt(sum / block))
      }
    }
    if (levels.isEmpty() || peak == 0) return 1f
    levels.sort()
    val loud = levels[(levels.size * 0.9).toInt().coerceAtMost(levels.size - 1)] // speech, not the pauses
    if (loud < 1) return 1f
    val toTarget = 32768 * 0.126 / loud // -18 dB
    val toPeak = 32768 * 0.89 / peak // -1 dB
    return minOf(toTarget, toPeak, 16.0).coerceAtLeast(1.0).toFloat()
  }

  /** Scales 16-bit samples in place. */
  private fun amplify(b: ByteArray, at: Int, samples: Int, gain: Float) {
    for (k in 0 until samples) {
      val i = at + 2 * k
      val v = ((b[i + 1].toInt() shl 8) or (b[i].toInt() and 0xff))
      val o = (v * gain).toInt().coerceIn(-32768, 32767)
      b[i] = o.toByte(); b[i + 1] = (o shr 8).toByte()
    }
  }

  private fun MediaFormat.getIntOrNull(key: String) = if (containsKey(key)) getInteger(key) else null

  /** Encodes the recording to AAC for the clip's length. Silence fills a start before the recording began. */
  private fun encode(file: File, wav: Wav, offset: Long, length: Long): Pair<MediaFormat, List<Pair<ByteArray, MediaCodec.BufferInfo>>> {
    val frameBytes = 2 * wav.channels
    val total = length * wav.rate / 1_000_000 // frames the clip needs
    val lead = offset * wav.rate / 1_000_000_000 // > 0: silence first; < 0: skip that much of the recording
    val format = MediaFormat.createAudioFormat(MediaFormat.MIMETYPE_AUDIO_AAC, wav.rate, wav.channels).apply {
      setInteger(MediaFormat.KEY_AAC_PROFILE, MediaCodecInfo.CodecProfileLevel.AACObjectLC)
      setInteger(MediaFormat.KEY_BIT_RATE, if (wav.channels == 2) 256_000 else 160_000)
      setInteger(MediaFormat.KEY_MAX_INPUT_SIZE, 1024 * frameBytes * 8)
    }
    val codec = MediaCodec.createEncoderByType(MediaFormat.MIMETYPE_AUDIO_AAC)
    codec.configure(format, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE)
    codec.start()
    val out = ArrayList<Pair<ByteArray, MediaCodec.BufferInfo>>()
    var outFormat: MediaFormat? = null
    val gain = gainFor(file, wav)
    Log.i("AudioSwap", "level gain x%.2f".format(gain))
    val f = RandomAccessFile(file, "r")
    try {
      var made = 0L // frames handed to the encoder
      var ended = false
      val info = MediaCodec.BufferInfo()
      val piece = ByteArray(1024 * frameBytes)
      while (true) {
        if (!ended) {
          val slot = codec.dequeueInputBuffer(10_000)
          if (slot >= 0) {
            val room = codec.getInputBuffer(slot)!!.apply { clear() }
            val count = minOf(1024L, total - made).toInt()
            if (count <= 0) {
              codec.queueInputBuffer(slot, 0, 0, made * 1_000_000 / wav.rate, MediaCodec.BUFFER_FLAG_END_OF_STREAM)
              ended = true
            } else {
              java.util.Arrays.fill(piece, 0, count * frameBytes, 0)
              // Recording frame for clip frame `made` is made - lead.
              val from = made - lead
              val start = maxOf(0L, -from) // frames of silence at the front of this piece
              val src = maxOf(0L, from)
              val n = minOf(count - start, wav.frames - src).toInt()
              if (n > 0) {
                f.seek(wav.dataAt + src * frameBytes)
                f.readFully(piece, (start * frameBytes).toInt(), n * frameBytes)
                if (gain != 1f) amplify(piece, (start * frameBytes).toInt(), n * channelsOf(wav), gain)
              }
              room.put(piece, 0, count * frameBytes)
              codec.queueInputBuffer(slot, 0, count * frameBytes, made * 1_000_000 / wav.rate, 0)
              made += count
            }
          }
        }
        val index = codec.dequeueOutputBuffer(info, 10_000)
        if (index == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) outFormat = codec.outputFormat
        if (index < 0) continue
        val data = codec.getOutputBuffer(index)!!
        if (info.size > 0 && info.flags and MediaCodec.BUFFER_FLAG_CODEC_CONFIG == 0) {
          val bytes = ByteArray(info.size)
          data.position(info.offset)
          data.get(bytes)
          out += bytes to MediaCodec.BufferInfo().apply { set(0, info.size, info.presentationTimeUs, info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM.inv()) }
        }
        codec.releaseOutputBuffer(index, false)
        if (info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM != 0) break
      }
    } finally {
      f.close()
      runCatching { codec.stop() }
      codec.release()
    }
    return (outFormat ?: throw IllegalStateException("no sound format")) to out
  }

  /** The live sound's loudness per millisecond while a clip records, to match the copy against it afterwards. */
  class Trace(size: Int) {
    val bins = FloatArray(size)
    var count = 0
      private set
    private var sum = 0f
    private var frames = 0

    /** One piece of 48 kHz 16-bit stereo sound, or the same length of silence. */
    fun add(piece: ByteArray, silent: Boolean) {
      if (count >= bins.size) return
      val s = ByteBuffer.wrap(piece).order(ByteOrder.nativeOrder()).asShortBuffer()
      for (f in 0 until s.limit() / 2) {
        if (!silent) sum += (abs(s[f * 2].toInt()) + abs(s[f * 2 + 1].toInt())) / 2f
        if (++frames == 48) {
          bins[count++] = sum / 48
          sum = 0f
          frames = 0
          if (count >= bins.size) return
        }
      }
    }
  }
}
