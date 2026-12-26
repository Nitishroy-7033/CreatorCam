package expo.modules.cameralooks

import android.annotation.SuppressLint
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import android.util.Log
import kotlin.math.abs

/**
 * Listens to the microphone only to measure how loud it is, while expo-camera records a normal video.
 * Nothing it hears is kept. Android lets one app read the microphone twice, so the video's own sound goes on.
 */
object MicProbe {
  private const val RATE = 44_100
  @Volatile private var running = false
  private var thread: Thread? = null

  /** Loudest point of the last moment, 0 to 1. */
  @Volatile var level = 0f
    private set

  /** The microphone the phone gave the meter, which is the one a normal video records with too. */
  @Volatile var source: android.media.AudioDeviceInfo? = null
    private set

  @SuppressLint("MissingPermission") // a video with sound already asked for the microphone
  @Synchronized
  fun start() {
    if (running) return
    running = true
    level = 0f
    thread = Thread {
      val size = maxOf(AudioRecord.getMinBufferSize(RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT), 4096)
      val mic = try {
        AudioRecord(MediaRecorder.AudioSource.CAMCORDER, RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, size)
      } catch (e: Exception) {
        Log.w("MicProbe", "no microphone for the meter", e)
        running = false
        return@Thread
      }
      try {
        if (mic.state != AudioRecord.STATE_INITIALIZED) return@Thread
        mic.startRecording()
        source = mic.routedDevice
        val piece = ShortArray(2048)
        while (running) {
          val got = mic.read(piece, 0, piece.size)
          if (got <= 0) { Thread.sleep(20); continue }
          var peak = 0
          for (i in 0 until got) peak = maxOf(peak, abs(piece[i].toInt()))
          level = peak / 32_767f
        }
        mic.stop()
      } catch (e: Exception) {
        Log.w("MicProbe", "meter stopped", e)
      } finally {
        mic.release()
        level = 0f
      }
    }.apply { name = "MicProbe"; start() }
  }

  @Synchronized
  fun stop() {
    running = false
    source = null
    thread = null
  }
}
