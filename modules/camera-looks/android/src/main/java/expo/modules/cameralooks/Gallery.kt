package expo.modules.cameralooks

import android.app.Activity
import android.content.ContentUris
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.BitmapRegionDecoder
import android.graphics.Matrix
import android.graphics.Rect
import android.graphics.RectF
import android.net.Uri
import android.os.Build
import android.provider.MediaStore
import android.util.Size
import androidx.exifinterface.media.ExifInterface
import java.io.File
import java.io.FileOutputStream
import java.util.UUID

/**
 * The photos and videos this app put in the phone's gallery. The app can read, change and delete its own items
 * without any permission, so the gallery page works even when gallery access was never given.
 */
object Gallery {
  private const val ALBUM = "Creator Camera"
  /** Android keeps a list of the files of each app from version 10 on. This page reads that list. */
  private const val TOO_OLD = "The gallery of the app needs Android 10 or newer"

  /** Every item, newest first. `turned` photos are already given in their upright size. */
  fun list(context: Context): List<Map<String, Any?>> {
    if (Build.VERSION.SDK_INT < 29) throw LookFailedException(TOO_OLD)
    val items = mutableListOf<Map<String, Any?>>()
    read(context, MediaStore.Images.Media.EXTERNAL_CONTENT_URI, false, items)
    read(context, MediaStore.Video.Media.EXTERNAL_CONTENT_URI, true, items)
    return items.sortedByDescending { it["takenAt"] as Long }
  }

  private fun read(context: Context, table: Uri, video: Boolean, into: MutableList<Map<String, Any?>>) {
    val columns = mutableListOf(
      MediaStore.MediaColumns._ID, MediaStore.MediaColumns.DISPLAY_NAME, MediaStore.MediaColumns.DATE_ADDED,
      MediaStore.MediaColumns.DATE_MODIFIED, MediaStore.MediaColumns.WIDTH, MediaStore.MediaColumns.HEIGHT,
      MediaStore.MediaColumns.SIZE, MediaStore.MediaColumns.MIME_TYPE, MediaStore.MediaColumns.ORIENTATION,
      MediaStore.MediaColumns.DATE_TAKEN, MediaStore.MediaColumns.RELATIVE_PATH,
    )
    if (video) columns += MediaStore.Video.Media.DURATION
    // Own items, and anything in the album of the app (items saved before the owner was kept, or by an older version).
    val where = "${MediaStore.MediaColumns.OWNER_PACKAGE_NAME} = ? OR ${MediaStore.MediaColumns.RELATIVE_PATH} LIKE ?"
    val args = arrayOf(context.packageName, "%$ALBUM%")
    context.contentResolver.query(table, columns.toTypedArray(), where, args, null)?.use { c ->
      val at = { name: String -> c.getColumnIndexOrThrow(name) }
      while (c.moveToNext()) {
        val id = c.getLong(at(MediaStore.MediaColumns._ID))
        val turned = c.getInt(at(MediaStore.MediaColumns.ORIENTATION)) % 180 != 0
        val w = c.getInt(at(MediaStore.MediaColumns.WIDTH))
        val h = c.getInt(at(MediaStore.MediaColumns.HEIGHT))
        val taken = c.getLong(at(MediaStore.MediaColumns.DATE_TAKEN)).takeIf { it > 0 } ?: (c.getLong(at(MediaStore.MediaColumns.DATE_ADDED)) * 1000)
        into += mapOf(
          "id" to "${if (video) "v" else "p"}$id",
          "uri" to ContentUris.withAppendedId(table, id).toString(),
          "type" to if (video) "video" else "photo",
          "name" to c.getString(at(MediaStore.MediaColumns.DISPLAY_NAME)),
          "takenAt" to taken,
          "changed" to c.getLong(at(MediaStore.MediaColumns.DATE_MODIFIED)),
          "width" to if (turned) h else w,
          "height" to if (turned) w else h,
          "bytes" to c.getLong(at(MediaStore.MediaColumns.SIZE)),
          "mime" to c.getString(at(MediaStore.MediaColumns.MIME_TYPE)),
          "folder" to c.getString(at(MediaStore.MediaColumns.RELATIVE_PATH)),
          "seconds" to if (video) c.getLong(at(MediaStore.Video.Media.DURATION)) / 1000.0 else 0.0,
        )
      }
    }
  }

  /**
   * Opens the gallery app of the phone, where the shots of this app also are. For Android 9 and older, which cannot
   * give the list of [list]. Says whether an app opened.
   */
  fun openPhoneGallery(activity: Activity): Boolean {
    val ways = listOf(
      Intent.makeMainSelectorActivity(Intent.ACTION_MAIN, Intent.CATEGORY_APP_GALLERY),
      Intent(Intent.ACTION_VIEW, MediaStore.Images.Media.EXTERNAL_CONTENT_URI), // older gallery apps answer to this
    )
    return ways.any { way -> runCatching { activity.startActivity(way.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }.isSuccess }
  }

  /** A small picture of an item, kept in the cache. `changed` is part of the name, so an edited item gets a new one. */
  fun thumb(context: Context, uri: String, changed: Long): String {
    if (Build.VERSION.SDK_INT < 29) throw LookFailedException(TOO_OLD)
    val parsed = Uri.parse(uri)
    val file = File(context.cacheDir, "gallery/${parsed.pathSegments.joinToString("-")}-$changed.jpg")
    if (file.exists()) return Uri.fromFile(file).toString()
    file.parentFile?.mkdirs()
    val picture = context.contentResolver.loadThumbnail(parsed, Size(384, 384), null)
    FileOutputStream(file).use { picture.compress(Bitmap.CompressFormat.JPEG, 85, it) }
    picture.recycle()
    return Uri.fromFile(file).toString()
  }

  /**
   * One part of a photo in as much detail as it has, for looking closely. `part` is left, top, width and height as
   * shares of the upright photo. A picture larger than `most` on both sides comes smaller: the screen cannot show more.
   */
  fun part(context: Context, uri: String, part: List<Double>, most: Int): String {
    val parsed = Uri.parse(uri)
    val open = { context.contentResolver.openInputStream(parsed) ?: throw LookFailedException("Could not read the photo") }
    val exif = open().use { ExifInterface(it) }
    val reader = open().use {
      @Suppress("DEPRECATION") // the new one needs Android 12
      BitmapRegionDecoder.newInstance(it, false)
    } ?: throw LookFailedException("This photo cannot be read in parts")
    val picture = try {
      // From the photo as it is stored to how it is shown, the same way as Pictures.load.
      val turn = Matrix().apply {
        if (exif.isFlipped) postScale(-1f, 1f)
        postRotate(exif.rotationDegrees.toFloat())
      }
      val whole = RectF(0f, 0f, reader.width.toFloat(), reader.height.toFloat())
      val shown = RectF().also { turn.mapRect(it, whole) }
      val wanted = RectF(
        shown.left + shown.width() * part[0].toFloat(),
        shown.top + shown.height() * part[1].toFloat(),
        shown.left + shown.width() * (part[0] + part[2]).toFloat(),
        shown.top + shown.height() * (part[1] + part[3]).toFloat(),
      )
      Matrix().also { turn.invert(it) }.mapRect(wanted)
      val area = Rect().also { wanted.round(it) }
      if (!area.intersect(0, 0, reader.width, reader.height)) throw LookFailedException("Nothing to show there")
      val options = BitmapFactory.Options().apply {
        inSampleSize = generateSequence(1) { it * 2 }.first { maxOf(area.width(), area.height()) / (it * 2) < most }
      }
      val raw = reader.decodeRegion(area, options) ?: throw LookFailedException("Could not read the photo")
      if (turn.isIdentity) raw else Bitmap.createBitmap(raw, 0, 0, raw.width, raw.height, turn, true).also { if (it !== raw) raw.recycle() }
    } finally {
      reader.recycle()
    }
    val folder = File(context.cacheDir, "closeup").apply { mkdirs() }
    // Only the newest ones can still be on the screen.
    folder.listFiles()?.sortedByDescending { it.lastModified() }?.drop(3)?.forEach { it.delete() }
    val file = File(folder, "${UUID.randomUUID()}.jpg")
    FileOutputStream(file).use { picture.compress(Bitmap.CompressFormat.JPEG, 97, it) }
    picture.recycle()
    return Uri.fromFile(file).toString()
  }

  /** Deletes the items for good. Gives how many could not be deleted. */
  fun delete(context: Context, uris: List<String>): Int = uris.count { uri ->
    runCatching { context.contentResolver.delete(Uri.parse(uri), null, null) > 0 }.getOrDefault(false).not()
  }

  /** The share sheet of the phone, for one or more items. */
  fun share(activity: Activity, uris: List<String>, video: Boolean) {
    val list = ArrayList(uris.map { Uri.parse(it) })
    val send = if (list.size == 1) {
      Intent(Intent.ACTION_SEND).putExtra(Intent.EXTRA_STREAM, list[0])
    } else {
      Intent(Intent.ACTION_SEND_MULTIPLE).putParcelableArrayListExtra(Intent.EXTRA_STREAM, list)
    }
    send.type = if (list.size == 1) activity.contentResolver.getType(list[0]) ?: if (video) "video/*" else "image/*" else "*/*"
    send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
    activity.startActivity(Intent.createChooser(send, null))
  }

  /** The camera details of a photo. Empty for a video or a photo without them. */
  fun details(context: Context, uri: String): Map<String, String> {
    val exif = runCatching { context.contentResolver.openInputStream(Uri.parse(uri))?.use { ExifInterface(it) } }.getOrNull() ?: return emptyMap()
    val out = mutableMapOf<String, String>()
    fun put(name: String, tag: String, show: (String) -> String = { it }) {
      exif.getAttribute(tag)?.takeIf { it.isNotBlank() }?.let { out[name] = show(it.trim()) }
    }
    put("camera", ExifInterface.TAG_MODEL)
    put("aperture", ExifInterface.TAG_F_NUMBER) { "f/" + (it.toDoubleOrNull()?.let { n -> "%.1f".format(n) } ?: it) }
    put("shutter", ExifInterface.TAG_EXPOSURE_TIME) { v -> v.toDoubleOrNull()?.let { if (it >= 1) "${"%.1f".format(it)} s" else "1/${Math.round(1 / it)} s" } ?: v }
    put("iso", ExifInterface.TAG_PHOTOGRAPHIC_SENSITIVITY) { "ISO $it" }
    put("focal", ExifInterface.TAG_FOCAL_LENGTH) { v -> v.split('/').let { p -> if (p.size == 2) "${Math.round(p[0].toDouble() / p[1].toDouble())} mm" else v } }
    exif.latLong?.let { out["place"] = "%.5f, %.5f".format(it[0], it[1]) }
    return out
  }

  /** Puts a new photo in the album of the app and gives its address. Keeps the date of `like`, so the copy sorts beside it. */
  fun addPhoto(context: Context, picture: Bitmap, quality: Int, name: String, like: String?): String {
    val values = ContentValues().apply {
      put(MediaStore.MediaColumns.DISPLAY_NAME, name)
      put(MediaStore.MediaColumns.MIME_TYPE, "image/jpeg")
      put(MediaStore.MediaColumns.RELATIVE_PATH, "Pictures/$ALBUM")
      put(MediaStore.MediaColumns.IS_PENDING, 1)
    }
    val resolver = context.contentResolver
    val uri = resolver.insert(MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY), values)
      ?: throw LookFailedException("The phone did not let the photo be saved")
    try {
      write(context, uri, picture, quality, like)
      resolver.update(uri, ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }, null, null)
    } catch (e: Exception) {
      resolver.delete(uri, null, null)
      throw e
    }
    return uri.toString()
  }

  /** Gives the photo file `to` the place that the photo file `from` has, if any. */
  fun copyPlace(from: String, to: String) {
    val old = ExifInterface(Uri.parse(from).path!!)
    val place = PLACE.mapNotNull { tag -> old.getAttribute(tag)?.let { tag to it } }
    if (place.isEmpty()) return
    ExifInterface(Uri.parse(to).path!!).apply {
      for ((tag, value) in place) setAttribute(tag, value)
      saveAttributes()
    }
  }

  /**
   * Puts the file `next` in the place of a photo that was just saved from the file `old`. Not when the person has
   * edited or deleted the photo meanwhile. Says whether it did. If the writing fails, the old photo is put back.
   */
  fun swap(context: Context, uri: String, old: String, next: String): Boolean {
    val parsed = Uri.parse(uri)
    val resolver = context.contentResolver
    val before = File(Uri.parse(old).path!!)
    val after = File(Uri.parse(next).path!!)
    val size = runCatching { resolver.openFileDescriptor(parsed, "r")?.use { it.statSize } }.getOrNull()
    if (size == null || size != before.length() || after.length() == 0L) return false
    val put = { file: File ->
      resolver.openOutputStream(parsed, "wt")?.use { out -> file.inputStream().use { it.copyTo(out) } } ?: throw LookFailedException("Could not write the photo")
    }
    try {
      put(after)
    } catch (e: Exception) {
      put(before)
      throw e
    }
    return true
  }

  /** Writes over a photo of the app. */
  fun replacePhoto(context: Context, uri: String, picture: Bitmap, quality: Int) {
    val parsed = Uri.parse(uri)
    val old = File(context.cacheDir, "replace-old.jpg")
    context.contentResolver.openInputStream(parsed)?.use { input -> old.outputStream().use { input.copyTo(it) } }
    write(context, parsed, picture, quality, Uri.fromFile(old).toString())
    old.delete()
  }

  /** The JPEG, then the camera details and the date of `like`. The new picture is upright, so it has no turn. */
  private fun write(context: Context, uri: Uri, picture: Bitmap, quality: Int, like: String?) {
    val resolver = context.contentResolver
    resolver.openOutputStream(uri, "wt")?.use { picture.compress(Bitmap.CompressFormat.JPEG, quality, it) } ?: throw LookFailedException("Could not write the photo")
    val old = like?.let { l -> runCatching { resolver.openInputStream(Uri.parse(l))?.use { ExifInterface(it) } }.getOrNull() }
    resolver.openFileDescriptor(uri, "rw")?.use { fd ->
      val exif = ExifInterface(fd.fileDescriptor)
      for (tag in KEPT) old?.getAttribute(tag)?.let { exif.setAttribute(tag, it) }
      exif.setAttribute(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL.toString())
      exif.saveAttributes()
    }
  }

  private val PLACE = arrayOf(
    ExifInterface.TAG_GPS_LATITUDE, ExifInterface.TAG_GPS_LATITUDE_REF, ExifInterface.TAG_GPS_LONGITUDE,
    ExifInterface.TAG_GPS_LONGITUDE_REF, ExifInterface.TAG_GPS_ALTITUDE, ExifInterface.TAG_GPS_ALTITUDE_REF,
    ExifInterface.TAG_GPS_DATESTAMP, ExifInterface.TAG_GPS_TIMESTAMP,
  )

  private val KEPT = arrayOf(
    ExifInterface.TAG_DATETIME, ExifInterface.TAG_DATETIME_ORIGINAL, ExifInterface.TAG_OFFSET_TIME_ORIGINAL,
    ExifInterface.TAG_MAKE, ExifInterface.TAG_MODEL, ExifInterface.TAG_EXPOSURE_TIME, ExifInterface.TAG_F_NUMBER,
    ExifInterface.TAG_PHOTOGRAPHIC_SENSITIVITY, ExifInterface.TAG_FOCAL_LENGTH, ExifInterface.TAG_GPS_LATITUDE,
    ExifInterface.TAG_GPS_LATITUDE_REF, ExifInterface.TAG_GPS_LONGITUDE, ExifInterface.TAG_GPS_LONGITUDE_REF,
  )
}
