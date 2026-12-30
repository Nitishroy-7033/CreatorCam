package expo.modules.cameralooks

import java.io.File
import java.io.FileOutputStream
import java.nio.ByteBuffer

/**
 * How the phone was turned at each picture of a clip, kept at the end of its file. OneClick on the computer makes a shaky clip
 * steady with it (src/model/turns.ts there). It is an own box behind the video, which every other app leaves alone.
 * No Android classes, so it can be tested on a computer. Use it from one thread.
 */
class TurnTrail(
  private val held: Int,
  /** The front camera is saved as others see you, not as in a mirror. */
  private val flip: Boolean,
  /** The size of the video for an upright phone, when the long side of the camera picture counts as 1. */
  private val wide: Double,
  private val tall: Double,
) {
  private var data = ByteBuffer.allocate(ONE * 30 * 60)
  private var count = 0
  private var lastAt = 0L
  private var lastTaken = 0L
  /** A clip that was made steady while it was recorded must not be corrected once more. */
  private var spoiled = false

  fun spoil() {
    spoiled = true
  }

  /**
   * `at` in nanoseconds from the start of the clip, `taken` the time of the picture on the clock of the camera, `turn` as
   * ShakePath gives it. After a pause of the recording the time is written as a negative number.
   */
  fun add(at: Long, taken: Long, turn: DoubleArray, focal: Double, front: Boolean) {
    if (spoiled || count >= MOST) return
    if (data.remaining() < ONE) data = ByteBuffer.allocate(data.capacity() * 2).apply { put(data.flip() as ByteBuffer) }
    val paused = count > 0 && (taken - lastTaken) - (at - lastAt) > PAUSE
    lastAt = at
    lastTaken = taken
    data.putFloat((if (paused) -at / 1e9 else at / 1e9).toFloat()).putFloat((if (front) -focal else focal).toFloat())
    turn.forEach { data.putFloat(it.toFloat()) }
    count++
  }

  /** The box, or null when there is nothing worth keeping. */
  fun box(): ByteArray? {
    if (spoiled || count < 3) return null
    val size = 8 + 16 + HEAD + count * ONE
    return ByteBuffer.allocate(size).putInt(size).putInt(UUID).put(ID.toByteArray())
      .putInt(1).putInt(held).putInt(if (flip) 1 else 0).putFloat(wide.toFloat()).putFloat(tall.toFloat()).putInt(count)
      .put(data.array(), 0, count * ONE).array()
  }

  /** Writes it behind a finished video. When that fails, for example on a full phone, the video stays as it was. */
  fun addTo(file: File) {
    val box = box() ?: return
    val before = file.length()
    try {
      FileOutputStream(file, true).use { it.write(box) }
    } catch (e: Exception) {
      FileOutputStream(file, true).use { it.channel.truncate(before) }
    }
  }

  private companion object {
    const val ID = "OneClickTurns001"
    const val UUID = 0x75756964
    const val HEAD = 24
    const val ONE = 24
    const val PAUSE = 300_000_000L
    const val MOST = 60 * 60 * 60 // an hour with 60 pictures a second
  }
}
