package expo.modules.cameralooks

import android.annotation.SuppressLint
import android.content.Context
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.net.Uri
import android.os.Bundle
import android.os.Looper
import android.os.SystemClock
import android.util.Log
import androidx.exifinterface.media.ExifInterface
import java.io.File
import java.io.RandomAccessFile
import java.nio.ByteBuffer
import java.util.Locale

/** Where the phone is, for the Location Tag setting. It looks only while the camera screen is open. */
object Place : LocationListener {
  private const val TAG = "Place"
  private const val EVERY_MS = 5_000L
  private const val OLD_NS = 5 * 60_000_000_000L // an older place could be a wrong one
  private const val BETTER_AFTER_NS = 30_000_000_000L
  @Volatile private var newest: Location? = null

  private fun manager(context: Context) = context.getSystemService(Context.LOCATION_SERVICE) as LocationManager

  /** Does nothing for a source that is switched off or that the user has not allowed. */
  @SuppressLint("MissingPermission")
  fun watch(context: Context) {
    val manager = manager(context)
    manager.removeUpdates(this)
    for (source in manager.allProviders) {
      if (source == LocationManager.PASSIVE_PROVIDER) continue
      try {
        manager.getLastKnownLocation(source)?.let { onLocationChanged(it) }
        manager.requestLocationUpdates(source, EVERY_MS, 0f, this, Looper.getMainLooper())
      } catch (e: SecurityException) {
        Log.i(TAG, "$source is not allowed")
      }
    }
  }

  fun unwatch(context: Context) = manager(context).removeUpdates(this)

  override fun onLocationChanged(new: Location) {
    val old = newest
    val later = new.elapsedRealtimeNanos - (old?.elapsedRealtimeNanos ?: 0L)
    if (old == null || later > BETTER_AFTER_NS || later >= 0 && new.accuracy <= old.accuracy) newest = new
  }

  // Android before 11 calls these and crashes when they are missing.
  @Deprecated("Needed by old Android versions")
  override fun onStatusChanged(source: String?, status: Int, extras: Bundle?) = Unit
  override fun onProviderEnabled(source: String) = Unit
  override fun onProviderDisabled(source: String) = Unit

  /** Writes the place into a finished photo or video. False when the phone does not know where it is. */
  fun tag(uri: String, video: Boolean): Boolean {
    val place = newest?.takeIf { SystemClock.elapsedRealtimeNanos() - it.elapsedRealtimeNanos < OLD_NS } ?: return false
    val file = File(Uri.parse(uri).path ?: throw LookFailedException("Bad file address"))
    if (video) {
      tagVideo(file, place.latitude, place.longitude)
    } else {
      val exif = ExifInterface(file.path)
      exif.setLatLong(place.latitude, place.longitude)
      if (place.hasAltitude()) exif.setAltitude(place.altitude)
      exif.saveAttributes()
    }
    return true
  }

  // ---------------------------------------------------------------- MP4

  private const val MOOV = 0x6D6F6F76
  private const val FREE = 0x66726565
  private const val UDTA = 0x75647461
  private const val XYZ = 0xA978797A.toInt()

  /**
   * An MP4 keeps its details in a part called "moov", and the pictures at fixed places in the file. So the pictures
   * must not move: a new moov goes to the end, and only then the old one is marked as free space.
   */
  internal fun tagVideo(file: File, latitude: Double, longitude: Double) = RandomAccessFile(file, "rw").use { f ->
    val end = f.length()
    var at = 0L
    var found = -1L
    var size = 0L
    while (at + 8 <= end) {
      f.seek(at)
      var length = f.readInt().toLong() and 0xFFFFFFFFL
      val type = f.readInt()
      if (length == 1L) length = f.readLong()
      if (length < 8 || at + length > end) throw LookFailedException("This video file has an unknown form")
      if (type == MOOV) {
        found = at
        size = length
      }
      at += length
    }
    if (found < 0 || at != end || size > 64_000_000) throw LookFailedException("This video file has an unknown form")
    val old = ByteArray(size.toInt())
    f.seek(found)
    f.readFully(old)
    if (ByteBuffer.wrap(old).getInt(0) == 1) throw LookFailedException("This video file has an unknown form")
    try {
      f.seek(end)
      f.write(withPlace(old, latitude, longitude))
      f.fd.sync()
    } catch (e: Exception) {
      f.setLength(end) // for example a full phone: the video stays as it was
      throw e
    }
    f.seek(found + 4)
    f.writeInt(FREE)
  }

  /** A copy of the moov with this place in its user data, in place of an earlier one. */
  internal fun withPlace(moov: ByteArray, latitude: Double, longitude: Double): ByteArray {
    val text = String.format(Locale.US, "%+08.4f%+09.4f/", latitude, longitude).toByteArray()
    val place = ByteBuffer.allocate(12 + text.size).putInt(12 + text.size).putInt(XYZ).putShort(text.size.toShort()).putShort(0x15C7).put(text).array()
    val kept = ArrayList<ByteArray>()
    var extras = ByteArray(0)
    for ((type, box) in boxes(moov, 8)) {
      if (type != UDTA) kept.add(box)
      else for ((inner, part) in boxes(box, 8)) if (inner != XYZ) extras += part
    }
    val data = ByteBuffer.allocate(8 + extras.size + place.size).putInt(8 + extras.size + place.size).putInt(UDTA).put(extras).put(place).array()
    kept.add(data)
    val size = 8 + kept.sumOf { it.size }
    return ByteBuffer.allocate(size).putInt(size).putInt(MOOV).apply { kept.forEach { put(it) } }.array()
  }

  private fun boxes(from: ByteArray, start: Int): List<Pair<Int, ByteArray>> {
    val view = ByteBuffer.wrap(from)
    val all = ArrayList<Pair<Int, ByteArray>>()
    var at = start
    while (at + 8 <= from.size) {
      val length = view.getInt(at)
      if (length == 0) break // four zeros may end the user data
      if (length < 8 || at + length > from.size) throw LookFailedException("This video file has an unknown form")
      all.add(view.getInt(at + 4) to from.copyOfRange(at, at + length))
      at += length
    }
    return all
  }
}
