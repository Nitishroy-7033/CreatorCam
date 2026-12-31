package expo.modules.cameralooks

import android.annotation.SuppressLint
import android.media.AudioDeviceInfo
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.AudioTimestamp
import android.media.CamcorderProfile
import android.media.MediaCodec
import android.media.MediaCodecInfo
import android.media.MediaCodecList
import android.media.MediaFormat
import android.media.MediaMuxer
import android.media.MediaRecorder
import android.media.audiofx.NoiseSuppressor
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.os.Process
import android.util.Log
import android.view.Surface
import java.io.File
import java.nio.ByteBuffer
import kotlin.concurrent.thread

/**
 * Writes one video file: pictures drawn on `surface` plus the microphone. It knows nothing about cameras, so the
 * camera can be swapped or missing for a moment while the file and the sound go on.
 *
 * The file lies on its side: `width` is the long side of the upright picture. All times are System.nanoTime. `held` is how far the phone is turned clockwise (0, 90, 180 or 270) at the start.
 */
class ClipWriter(
  private val output: File,
  val width: Int,
  val height: Int,
  /** The size the person picked (720, 1080, 1440 or 2160). It decides the bitrate; the picture itself can be cut. */
  tier: Int,
  hevc: Boolean,
  /** 1 is the phone maker's own bitrate. */
  quality: Float,
  val held: Int,
  sound: Boolean,
  private val choice: SoundChoice = SoundChoice(),
  fps: Int = 30,
  /** The clip is full after this many seconds, not counting pauses. 0 means it never is. */
  limit: Int = 0,
  /** Bits per second chosen by the person, or 0 to work it out from `quality`. */
  bitrate: Int = 0,
  /** Called once when the clip is full. Whoever draws the pictures then calls stop(). */
  private val onFull: () -> Unit = {},
  private val onDone: (Result<File>) -> Unit,
) {
  val surface: Surface
  var frames = 0
    private set
  /** False when the microphone was wanted but could not be opened. */
  val hasSound: Boolean

  private val helper = HandlerThread("clip-writer", Process.THREAD_PRIORITY_VIDEO).apply { start() }
  private val video: MediaCodec
  private var microphone: AudioRecord? = null
  private var cleaner: NoiseSuppressor? = null
  private var audio: MediaCodec? = null
  private var ears: Thread? = null
  /** True while the sound comes from another phone (RemoteMic) instead of a microphone. */
  @Volatile private var remote = false
  /** True while the sound comes from the microphone that StreamOut has open, because one phone should not open it twice. */
  @Volatile private var shared = false
  /** Called once with the moment of the first picture, in System.nanoTime. */
  @Volatile var onBegun: ((Long) -> Unit)? = null
  /** The full-quality copy the other phone records alongside, if any. */
  var copyId: String? = null
  /** How the phone moved, written behind the video. The engine fills it. */
  @Volatile var trail: TurnTrail? = null
  /** The other phone dropped during this clip and the phone's own microphone filled the rest, so its copy does not fit. */
  @Volatile var lostRemote = false
    private set
  /** The live sound's loudness, to place the full-quality copy exactly. Starts at clip time [traceStart]. */
  val trace = AudioSwap.Trace(20_000)
  @Volatile var traceStart = -1L
    private set

  init {
    val (format, encoder) = videoFormat(width, height, tier, hevc, quality, fps, bitrate)
    video = MediaCodec.createByCodecName(encoder)
    try {
      video.setCallback(VideoOut(), Handler(helper.looper))
      video.configure(format, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE)
      surface = video.createInputSurface()
    } catch (e: Exception) {
      video.release()
      helper.quitSafely()
      throw e
    }
    hasSound = sound && openSound()
  }

  // ---------------------------------------------------------------- time

  private val clock = Any()
  private var startAt = 0L // the time of the first picture
  private var lost = 0L // total time spent paused
  private var pausedAt = 0L
  private var resumedAt = 0L
  @Volatile private var lastPicture = -1L
  @Volatile private var stopping = false
  /** The microphone needs a moment to wake up. The clip starts once it hears, so its beginning is not silent. */
  @Volatile private var hearing = false
  private var pieces = 0
  private val most = if (limit > 0) limit * 1_000_000_000L else Long.MAX_VALUE
  private var full = false
  private var openedAt = 0L

  /** Where a moment falls in the clip, or null when it is not part of it. The first picture starts the clip. */
  fun timeOf(moment: Long, picture: Boolean): Long? = synchronized(clock) {
    if (stopping && picture) return null
    if (startAt == 0L) {
      if (!picture) return null
      if (hasSound && !hearing && System.nanoTime() - openedAt < 700_000_000L) return null
      startAt = moment
    }
    if (pausedAt != 0L && moment >= pausedAt) return null
    if (moment < resumedAt || moment < startAt) return null
    val at = moment - startAt - lost
    if (picture) {
      if (at >= most) {
        if (!full) onFull()
        full = true
        return null
      }
      if (at <= lastPicture) return null // after a camera swap a frame can carry an older time
      lastPicture = at
    }
    at
  }

  fun frameSent(at: Long) {
    if (frames++ == 0) {
      Log.i(TAG, "first picture at $at")
      onBegun?.invoke(startedAt)
    }
  }

  /** When the clip's first picture was taken, in System.nanoTime. 0 before that. */
  val startedAt get() = synchronized(clock) { startAt }
  /** True when the clip was paused at some point, so its time no longer runs with the clock. */
  val wasPaused get() = synchronized(clock) { lost > 0 || pausedAt != 0L }

  fun pause() = synchronized(clock) { if (pausedAt == 0L) pausedAt = System.nanoTime() }

  fun resume() = synchronized(clock) {
    if (pausedAt == 0L) return@synchronized
    resumedAt = System.nanoTime()
    lost += resumedAt - pausedAt
    pausedAt = 0L
  }

  // ---------------------------------------------------------------- start and stop

  fun start() {
    openedAt = System.nanoTime()
    try {
      video.start()
      if (hasSound) {
        if (remote) {
          RemoteMic.feed.clear()
          source = null
          remoteSource = RemoteMic.label
          copyId = RemoteMic.startCopy()
        } else if (shared) {
          StreamOut.feed.clear()
          source = null
          remoteSource = null
        } else {
          microphone!!.startRecording()
          source = microphone?.routedDevice
          remoteSource = null
        }
        audio!!.start()
        ears = thread(name = "clip-sound") { listen() }
      }
    } catch (e: Exception) {
      finish(e) // gives the encoders and the microphone back, or the next try would fail too
      throw e
    }
  }

  /** Call this after the last picture was drawn. onDone follows when the file is complete. */
  fun stop() {
    synchronized(clock) { stopping = true }
    if (frames == 0) return finish(LookFailedException("Too short. Record a little longer."))
    runCatching { video.signalEndOfInputStream() }.onFailure { finish(it) }
    // A stuck encoder must not leave the app waiting for ever.
    diskWork.postDelayed({ watch(-1L) }, 5000)
  }

  /** A slow phone may need a while for what is still waiting. Only when nothing more arrives is it really stuck. */
  private fun watch(before: Long) {
    if (over) return
    if (bytes == before) return finish(LookFailedException("The video could not be finished"))
    val now = bytes
    diskWork.postDelayed({ watch(now) }, 5000)
  }

  // Everything about the file happens on this thread, in order.
  private val disk = HandlerThread("clip-file").apply { start() }
  private val diskWork = Handler(disk.looper)
  private val muxer = MediaMuxer(output.path, MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4).apply { setOrientationHint((90 + held) % 360) }
  private var checked = 0L // bytes written when the free space was last looked at
  private var videoTrack = -1
  private var soundTrack = -1
  private var writing = false
  private var bytes = 0L
  @Volatile private var over = false
  private var videoEnded = false
  private var soundEnded = !hasSound
  private class Sample(val picture: Boolean, val data: ByteBuffer, val info: MediaCodec.BufferInfo)
  private val waiting = ArrayDeque<Sample>()

  private fun onDisk(block: () -> Unit) {
    diskWork.post {
      if (over) return@post
      try {
        block()
      } catch (e: Exception) {
        finish(e)
      }
    }
  }

  private fun addTrack(format: MediaFormat, picture: Boolean) = onDisk {
    if (writing) return@onDisk // sound that came much too late; the file went on without it
    if (picture) videoTrack = muxer.addTrack(format) else soundTrack = muxer.addTrack(format)
    begin()
  }

  private fun begin() {
    if (writing || videoTrack < 0 || (soundTrack < 0 && !soundEnded)) return
    muxer.start()
    writing = true
    while (true) write(waiting.removeFirstOrNull() ?: break)
  }

  private fun write(sample: Sample) {
    if (over || !writing) return
    val track = if (sample.picture) videoTrack else soundTrack
    if (track >= 0) muxer.writeSampleData(track, sample.data, sample.info)
    bytes += sample.info.size
    if (sample.picture) synchronized(spare) { if (spare.size < 8) spare += sample.data }
    // An MP4 from Android ends at 4 GB. Closing it just before keeps the whole clip.
    if (bytes > 3_900_000_000L) return finish(null)
    // A file can only be closed properly while there is still some space.
    if (bytes - checked > 10_000_000L) {
      checked = bytes
      if ((output.parentFile?.usableSpace ?: Long.MAX_VALUE) < 150_000_000L) finish(null)
    }
  }

  // Picture buffers are used again, because new ones for every frame keep the garbage collector busy.
  private val spare = ArrayList<ByteBuffer>()

  private fun room(size: Int): ByteBuffer {
    synchronized(spare) {
      val at = spare.indexOfFirst { it.capacity() >= size }
      if (at >= 0) return spare.removeAt(at).apply { clear() }
    }
    return ByteBuffer.allocateDirect(size + size / 4)
  }

  /** Takes a copy and gives the encoder its buffer back at once. A slow disk must not hold up the camera or the sound. */
  private fun keep(picture: Boolean, data: ByteBuffer, info: MediaCodec.BufferInfo) {
    if (info.size == 0 || info.flags and MediaCodec.BUFFER_FLAG_CODEC_CONFIG != 0) return
    val copy = room(info.size)
    data.position(info.offset).limit(info.offset + info.size)
    copy.put(data).flip()
    val sample = Sample(picture, copy, MediaCodec.BufferInfo().apply { set(0, info.size, info.presentationTimeUs, info.flags) })
    onDisk {
      // Both tracks must be known before the first sample can be written.
      if (writing) return@onDisk write(sample)
      waiting += sample
      // A microphone that never delivers must not keep the whole clip in memory.
      if (picture && soundTrack < 0 && !soundEnded && sample.info.presentationTimeUs > 3_000_000L) {
        Log.e(TAG, "No sound arrived, so the clip goes on without it")
        soundEnded = true
        begin()
      }
    }
  }

  private fun ended(picture: Boolean) = onDisk {
    if (picture) videoEnded = true else soundEnded = true
    begin()
    if (videoEnded && soundEnded) finish(null)
  }

  /** Closes the file, once, on the disk thread. */
  private fun finish(problem: Throwable?) {
    if (Thread.currentThread() !== disk) {
      diskWork.post { finish(problem) }
      return
    }
    if (over) return
    over = true
    stopping = true
    val closed = runCatching { if (writing) muxer.stop() }
    runCatching { muxer.release() }
    if (problem != null) Log.e(TAG, "The clip ended early", problem)
    // A file that closes properly can be played up to where the problem was, so it is kept.
    val good = closed.isSuccess && writing && frames > 0
    if (!good) output.delete() else runCatching { trail?.addTo(output) }
    onDone(
      if (good) Result.success(output)
      else Result.failure(problem ?: closed.exceptionOrNull() ?: LookFailedException("Too short. Record a little longer."))
    )
    thread(name = "clip-close") {
      ears?.join(2000)
      runCatching { video.stop() }
      runCatching { video.release() }
      runCatching { surface.release() }
      runCatching { audio?.stop() }
      runCatching { audio?.release() }
      runCatching { cleaner?.release() }
      runCatching { microphone?.release() }
      helper.quitSafely()
      disk.quitSafely()
    }
  }

  private inner class VideoOut : MediaCodec.Callback() {
    override fun onInputBufferAvailable(codec: MediaCodec, index: Int) = Unit
    override fun onOutputFormatChanged(codec: MediaCodec, format: MediaFormat) = guarded { addTrack(format, true) }
    override fun onError(codec: MediaCodec, e: MediaCodec.CodecException) = finish(e)

    override fun onOutputBufferAvailable(codec: MediaCodec, index: Int, info: MediaCodec.BufferInfo) = guarded {
      codec.getOutputBuffer(index)?.let { keep(true, it, info) }
      codec.releaseOutputBuffer(index, false)
      if (info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM != 0) ended(true)
    }
  }

  private fun guarded(block: () -> Unit) {
    try {
      block()
    } catch (e: Exception) {
      if (!over) Log.e(TAG, "Writing the clip failed", e)
      finish(e)
    }
  }

  // ---------------------------------------------------------------- sound

  @SuppressLint("MissingPermission") // asked for before a clip starts
  private fun openMicrophone(device: AudioDeviceInfo?): AudioRecord {
    // Two seconds of room, so a busy phone delays the sound but loses none of it.
    val room = AudioRecord.getMinBufferSize(RATE, AudioFormat.CHANNEL_IN_STEREO, AudioFormat.ENCODING_PCM_16BIT)
    val made = AudioRecord(MediaRecorder.AudioSource.CAMCORDER, RATE, AudioFormat.CHANNEL_IN_STEREO, AudioFormat.ENCODING_PCM_16BIT, maxOf(room * 4, RATE * FRAME * 2))
    microphone = made
    check(made.state == AudioRecord.STATE_INITIALIZED) { "The microphone is not available" }
    if (device != null && !made.setPreferredDevice(device)) Log.w(TAG, "The chosen microphone was refused")
    if (choice.clean && NoiseSuppressor.isAvailable()) cleaner = NoiseSuppressor.create(made.audioSessionId)?.apply { enabled = true }
    return made
  }

  /** The microphone broke off, for example because it was unplugged. The clip goes on with the phone's own. */
  private fun replaceMicrophone(): AudioRecord {
    Log.w(TAG, "The microphone went away, so the clip goes on with another one")
    runCatching { cleaner?.release() }
    cleaner = null
    runCatching { microphone?.release() }
    return openMicrophone(null).apply { startRecording(); source = routedDevice }
  }

  private fun openSound(): Boolean {
    try {
      remote = choice.remote && RemoteMic.connected
      shared = !remote && choice.shared && StreamOut.hears
      if (!remote && !shared) openMicrophone(choice.device)
      val format = MediaFormat.createAudioFormat(MediaFormat.MIMETYPE_AUDIO_AAC, RATE, 2).apply {
        setInteger(MediaFormat.KEY_AAC_PROFILE, MediaCodecInfo.CodecProfileLevel.AACObjectLC)
        setInteger(MediaFormat.KEY_BIT_RATE, 192_000)
        setInteger(MediaFormat.KEY_MAX_INPUT_SIZE, CHUNK * 16) // room to catch up, see feed()
        setInteger(MediaFormat.KEY_PRIORITY, 0) // as it happens, not when there is time
      }
      audio = MediaCodec.createEncoderByType(MediaFormat.MIMETYPE_AUDIO_AAC).apply { configure(format, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE) }
      return true
    } catch (e: Exception) {
      Log.e(TAG, "Recording without sound", e)
      runCatching { cleaner?.release() }
      runCatching { microphone?.release() }
      runCatching { audio?.release() }
      cleaner = null
      microphone = null
      audio = null
      return false
    }
  }

  /**
   * Fills one piece from the microphone. Gives an error when nothing comes for 1.5 s: a plain read would wait for ever
   * then, and the rest of the clip would have no sound.
   */
  private fun hear(mic: AudioRecord?, piece: ByteArray): Int {
    var have = 0
    var heardAt = System.nanoTime()
    while (have < CHUNK) {
      val got = if (mic == null) (if (remote) RemoteMic.feed else StreamOut.feed).read(piece, have, CHUNK - have) else mic.read(piece, have, CHUNK - have, AudioRecord.READ_NON_BLOCKING)
      if (got < 0) return got
      have += got
      if (have >= CHUNK) break
      val now = System.nanoTime()
      if (got > 0) heardAt = now
      if (over) return 0
      if (now - heardAt > 1_500_000_000L) return if (stopping) 0 else AudioRecord.ERROR
      Thread.sleep(2)
    }
    return have
  }

  /** Reads the microphone, gives each piece the time it was really heard, and encodes it. */
  private fun listen() {
    Process.setThreadPriority(Process.THREAD_PRIORITY_URGENT_AUDIO)
    // Null while the sound comes from the other phone, or from the microphone of the stream.
    var mic: AudioRecord? = if (remote || shared) null else microphone!!
    var replaced = 0
    val loudness = Loudness(choice.gain, choice.stereo)
    val codec = audio!!
    val info = MediaCodec.BufferInfo()
    val stamp = AudioTimestamp()
    val piece = ByteArray(CHUNK)
    val silence = ByteArray(CHUNK)
    // Sound waits here while the encoder is busy, so the microphone is always read in time and nothing is dropped.
    val queue = ArrayDeque<ByteArray>()
    val pieceTime = 1024 * 1_000_000_000L / RATE
    var read = 0L // sound frames so far
    var trusted = true
    var before = Long.MAX_VALUE // when sound frame 0 was heard, judged by when pieces arrive: the second before,
    var lately = Long.MAX_VALUE // and the current one
    var first = -1L // clip time of the first piece
    var kept = 0L // pieces that belong in the file
    var sent = 0L // pieces the encoder has

    /**
     * Hands waiting pieces to the encoder. The file's time is the count of pieces, which is what the encoder uses.
     * All that fit go in one buffer: one piece per buffer is too slow on a phone that is busy with 4K.
     */
    fun feed(wait: Long): Boolean {
      while (queue.isNotEmpty()) {
        val slot = codec.dequeueInputBuffer(wait)
        if (slot < 0) return false
        val room = codec.getInputBuffer(slot)!!.apply { clear() }
        var count = 0
        while (queue.isNotEmpty() && room.remaining() >= CHUNK) {
          room.put(queue.removeFirst())
          count++
        }
        codec.queueInputBuffer(slot, 0, count * CHUNK, (first + sent * pieceTime) / 1000, 0)
        sent += count
      }
      return true
    }

    try {
      // After the last picture there can still be sound on its way that belongs to the clip.
      var giveUp = Long.MAX_VALUE
      while (!over) {
        if (stopping) {
          if (giveUp == Long.MAX_VALUE) giveUp = System.nanoTime() + 2_500_000_000L
          if ((first >= 0 && first + kept * pieceTime >= lastPicture) || System.nanoTime() > giveUp) break
        }
        val got = hear(mic, piece)
        if (got < 0) {
          if (++replaced > 3) throw IllegalStateException("The microphone stopped ($got)")
          if (remote) {
            Log.w(TAG, "The other phone stopped sending sound, so the clip goes on with this phone's microphone")
            lostRemote = true
          }
          remote = false
          shared = false
          remoteSource = null
          mic = replaceMicrophone()
          // The new one counts from zero and at another moment. The hole is filled with silence below.
          read = 0
          before = Long.MAX_VALUE
          lately = Long.MAX_VALUE
          trusted = false
          continue
        }
        if (got < CHUNK) continue
        val now = System.nanoTime()
        // Pieces can arrive late but never early, so the earliest arrival of the last second or two is the best guess.
        // Looking no further back also corrects the time after the phone was too busy and lost some sound.
        val arrival = now - (read + 1024) * 1_000_000_000L / RATE
        if (read / 1024 % 50 == 0L) {
          before = lately
          lately = Long.MAX_VALUE
        }
        lately = minOf(lately, arrival)
        val earliest = minOf(before, lately)
        var heard = earliest + read * 1_000_000_000L / RATE
        // The other phone heard it a moment before it arrived here.
        if (mic == null) heard -= if (remote) RemoteMic.delayNs else StreamOut.micDelayNs
        if (trusted && mic != null && mic.getTimestamp(stamp, AudioTimestamp.TIMEBASE_MONOTONIC) == AudioRecord.SUCCESS) {
          val told = stamp.nanoTime + (read - stamp.framePosition) * 1_000_000_000L / RATE
          // Some phones (a TECNO LJ7 for one) name a time that is still to come, about 0.26 s ahead. Sound would
          // then play that much too late, so such a clock is not used.
          if (told + pieceTime > now + 5_000_000L || now - told > 400_000_000L) {
            trusted = false
            Log.i(TAG, "the microphone's own clock is off by ${(told + pieceTime - now) / 1_000_000} ms and is not used")
          } else heard = told
        }
        read += 1024
        if (read > 10L * RATE) replaced = 0 // the new microphone works
        if (++pieces >= 5) hearing = true
        val at = timeOf(heard, false)
        if (at != null) {
          if (first < 0) {
            first = at
            if (remote) traceStart = at
          }
          // The encoder counts samples and ignores later times, so the count itself has to stay right, also after a pause.
          var ahead = at - (first + kept * pieceTime)
          while (ahead > pieceTime) {
            queue += silence
            if (traceStart >= 0) trace.add(silence, true)
            kept++
            ahead -= pieceTime
          }
          if (ahead > -pieceTime) {
            if (traceStart >= 0) trace.add(piece, false)
            queue += piece.copyOf().also {
              loudness.apply(it)
              level = peakOf(it)
              if (muted) it.fill(0)
            }
            kept++
          }
          feed(0)
        }
        drainSound(codec, info, 0)
      }
      Log.i(TAG, "sound: ${kept * pieceTime / 1_000_000} ms heard, ${queue.size} pieces still to encode, picture ${lastPicture / 1_000_000} ms")
      mic?.stop()
      if (first < 0) { // a sound track with nothing in it would spoil the file
        first = 0
        queue += silence
      }
      // All waiting sound belongs in the file. Only an encoder that takes nothing for 3 s is given up.
      var counted = sent
      var movedAt = System.nanoTime()
      while (!feed(10_000)) {
        drainSound(codec, info, 0)
        val now = System.nanoTime()
        if (sent != counted) {
          counted = sent
          movedAt = now
        } else if (now - movedAt > 3_000_000_000L) break
      }
      var slot = -1
      for (tries in 0 until 50) {
        slot = codec.dequeueInputBuffer(20_000)
        if (slot >= 0) break
        drainSound(codec, info, 0)
      }
      if (slot >= 0) {
        codec.queueInputBuffer(slot, 0, 0, 0, MediaCodec.BUFFER_FLAG_END_OF_STREAM)
        for (tries in 0 until 100) if (drainSound(codec, info, 20_000)) break
      }
    } catch (e: Exception) {
      // The picture is worth keeping even when the sound breaks off.
      Log.e(TAG, "The sound ended early", e)
    }
    runCatching { ended(false) }.onFailure { finish(it) }
  }

  /** True when the last piece came out. */
  private fun drainSound(codec: MediaCodec, info: MediaCodec.BufferInfo, wait: Long): Boolean {
    while (true) {
      val index = codec.dequeueOutputBuffer(info, wait)
      if (index == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) addTrack(codec.outputFormat, false)
      if (index < 0) return false
      codec.getOutputBuffer(index)?.let { keep(false, it, info) }
      codec.releaseOutputBuffer(index, false)
      if (info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM != 0) return true
    }
  }

  companion object {
    /** How loud the microphone is right now, 0 to 1, measured after the gain and before mute. */
    @Volatile var level = 0f
    /** While true, the clip keeps recording but its sound is silence. */
    @Volatile var muted = false
    /** The microphone the clip being recorded really hears through, once it has started. */
    @Volatile var source: AudioDeviceInfo? = null
    /** The other phone's name while a clip records its sound, else null. */
    @Volatile var remoteSource: String? = null

    private fun peakOf(piece: ByteArray): Float {
      val sound = java.nio.ByteBuffer.wrap(piece).order(java.nio.ByteOrder.nativeOrder()).asShortBuffer()
      var peak = 0
      for (i in 0 until sound.limit()) peak = maxOf(peak, kotlin.math.abs(sound[i].toInt()))
      return peak / 32_767f
    }

    private const val TAG = "ClipWriter"
    private const val RATE = 48_000
    private const val FRAME = 4 // bytes: two channels of 16 bits
    private const val CHUNK = 1024 * FRAME // one AAC piece

    /** Bits of picture per second that the phone maker uses for this size (720, 1080, 1440 or 2160). */
    fun makerRate(tier: Int): Int {
      val maker = when {
        tier >= 2160 -> CamcorderProfile.QUALITY_2160P
        // Android has a name for 1440p from version 11 on. Before that the rate is worked out below.
        tier >= 1440 -> if (Build.VERSION.SDK_INT >= 30) CamcorderProfile.QUALITY_QHD else null
        tier >= 1080 -> CamcorderProfile.QUALITY_1080P
        else -> CamcorderProfile.QUALITY_720P
      }
      @Suppress("DEPRECATION")
      val profile = if (maker != null && CamcorderProfile.hasProfile(maker)) CamcorderProfile.get(maker) else null
      return profile?.videoBitRate ?: (tier * (tier * 16 / 9) * 8)
    }

    /**
     * The format to record in and the encoder for it: the wanted kind where the phone can, else the other one.
     * The bitrate starts from the phone maker's own. It throws when the phone has no encoder for this size.
     */
    private fun videoFormat(width: Int, height: Int, tier: Int, hevc: Boolean, quality: Float, fps: Int, bitrate: Int): Pair<MediaFormat, String> {
      val whole = tier * (tier * 16 / 9)
      // A cut picture has fewer points and needs less. Never below the full rate of a picture half the size.
      val share = (width.toFloat() * height / whole).coerceIn(0.5f, 1f)
      val rate = if (bitrate > 0) bitrate.coerceIn(1_000_000, 200_000_000) else (makerRate(tier) * quality * share).toInt()
      val (format, encoder) = encoderFor(width, height, tier, hevc, fps)
        ?: throw LookFailedException("This phone cannot record ${width}x$height video")
      // Android gives no encoder to a format that asks for more than the encoder's most. So the encoder is found
      // first, and then the rate goes down to what that encoder can do: a high rate never stops a recording.
      val fits = runCatching { rateRange(encoder, format.getString(MediaFormat.KEY_MIME)!!)?.clamp(rate) }.getOrNull() ?: rate
      format.setInteger(MediaFormat.KEY_BIT_RATE, fits)
      Log.i(TAG, "${format.getString(MediaFormat.KEY_MIME)} ${width}x$height at ${fits / 1_000_000} Mbit/s by $encoder")
      return format to encoder
    }

    /** This phone can pack a video this high (720, 1080, 1440 or 2160) into a file. */
    fun canRecord(tier: Int) = encoderFor(tier * 16 / 9, tier, tier, true, 30) != null

    /** This phone can make H.265 files. */
    fun hasHevc() =
      MediaCodecList(MediaCodecList.REGULAR_CODECS).findEncoderForFormat(MediaFormat.createVideoFormat(MediaFormat.MIMETYPE_VIDEO_HEVC, 1280, 720)) != null

    /** The highest bitrate, in Mbit/s, that this phone takes for a video this high (720, 1080, 1440 or 2160). 0 when it does not say. */
    fun mostRate(tier: Int) = listOf(true, false).maxOf { hevc ->
      val (format, encoder) = encoderFor(tier * 16 / 9, tier, tier, hevc, 30) ?: return@maxOf 0
      (rateRange(encoder, format.getString(MediaFormat.KEY_MIME)!!)?.upper ?: 0) / 1_000_000
    }

    /** The lowest and the highest bitrate of an encoder. */
    private fun rateRange(encoder: String, mime: String) =
      MediaCodecList(MediaCodecList.REGULAR_CODECS).codecInfos.firstOrNull { it.name == encoder }?.getCapabilitiesForType(mime)?.videoCapabilities?.bitrateRange

    /**
     * A format without its bitrate, and the name of the encoder that takes it. Null when the phone has none for this size.
     * The wanted kind comes first, then the other one. H.264 is asked for in its High form first, at the levels of
     * [highLevels], and then as the phone likes it: small phones do not have the High form at every size.
     * The last try leaves the kind of bitrate to the encoder, for an encoder that only knows a steady one.
     */
    private fun encoderFor(width: Int, height: Int, tier: Int, hevc: Boolean, fps: Int): Pair<MediaFormat, String>? {
      val avc = MediaFormat.MIMETYPE_VIDEO_AVC
      val wanted = if (hevc) listOf(MediaFormat.MIMETYPE_VIDEO_HEVC, avc) else listOf(avc, MediaFormat.MIMETYPE_VIDEO_HEVC)
      val all = MediaCodecList(MediaCodecList.REGULAR_CODECS)
      // `changing` asks for a bitrate that follows the picture (VBR). A level of null is the form the phone likes.
      fun ask(mime: String, level: Int?, changing: Boolean): Pair<MediaFormat, String>? {
        val format = MediaFormat.createVideoFormat(mime, width, height).apply {
          setInteger(MediaFormat.KEY_COLOR_FORMAT, MediaCodecInfo.CodecCapabilities.COLOR_FormatSurface)
          setInteger(MediaFormat.KEY_FRAME_RATE, fps)
          setInteger(MediaFormat.KEY_I_FRAME_INTERVAL, 1)
          setInteger(MediaFormat.KEY_PRIORITY, 0) // as it happens, not when there is time
          setInteger(MediaFormat.KEY_OPERATING_RATE, fps)
          setInteger(MediaFormat.KEY_COLOR_STANDARD, MediaFormat.COLOR_STANDARD_BT709)
          setInteger(MediaFormat.KEY_COLOR_TRANSFER, MediaFormat.COLOR_TRANSFER_SDR_VIDEO)
          setInteger(MediaFormat.KEY_COLOR_RANGE, MediaFormat.COLOR_RANGE_LIMITED)
          if (changing) setInteger(MediaFormat.KEY_BITRATE_MODE, MediaCodecInfo.EncoderCapabilities.BITRATE_MODE_VBR)
          // Without this many phones use the oldest kind of H.264, which looks worse at the same size.
          if (level != null) {
            setInteger(MediaFormat.KEY_PROFILE, MediaCodecInfo.CodecProfileLevel.AVCProfileHigh)
            setInteger(MediaFormat.KEY_LEVEL, level)
            // Android 8 and 9 let High store its pictures in another order than they were taken (B-frames), and their
            // file writer has trouble with that. A delay of one picture leaves no room for another order.
            if (Build.VERSION.SDK_INT >= 26 && Build.VERSION.SDK_INT < 29) setInteger(MediaFormat.KEY_LATENCY, 1)
          }
        }
        return all.findEncoderForFormat(format)?.let { format to it }
      }
      for (mime in wanted) for (level in if (mime == avc) highLevels(tier) + null else listOf(null)) ask(mime, level, true)?.let { return it }
      // Android gives no encoder to a format that asks for a changing bitrate when the encoder only knows a steady one.
      // A video with a steady bitrate is better than no video, so the last try does not ask.
      for (mime in wanted) ask(mime, null, false)?.let { return it }
      return null
    }

    /**
     * The levels of H.264 High to ask for, the wanted one first. An encoder that stops at a lower level gets that level,
     * which is still High and still enough for the size. None on Android 7: there High can come with its pictures in
     * another order, and the file writer of Android 7 cannot store that.
     */
    internal fun highLevels(tier: Int, sdk: Int = Build.VERSION.SDK_INT): List<Int> = when {
      sdk < 26 -> emptyList()
      // Nothing below 5.1 can hold a 4K picture.
      tier >= 2160 -> listOf(MediaCodecInfo.CodecProfileLevel.AVCLevel51)
      // 1440p needs level 5 at the least.
      tier >= 1440 -> listOf(MediaCodecInfo.CodecProfileLevel.AVCLevel51, MediaCodecInfo.CodecProfileLevel.AVCLevel5)
      tier >= 1080 -> listOf(MediaCodecInfo.CodecProfileLevel.AVCLevel42, MediaCodecInfo.CodecProfileLevel.AVCLevel41, MediaCodecInfo.CodecProfileLevel.AVCLevel4)
      else -> listOf(
        MediaCodecInfo.CodecProfileLevel.AVCLevel42, MediaCodecInfo.CodecProfileLevel.AVCLevel41,
        MediaCodecInfo.CodecProfileLevel.AVCLevel4, MediaCodecInfo.CodecProfileLevel.AVCLevel31,
      )
    }
  }
}
