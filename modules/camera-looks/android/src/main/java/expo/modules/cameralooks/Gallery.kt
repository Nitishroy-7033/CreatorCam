package expo.modules.cameralooks

import android.app.Activity
import android.content.ContentUris
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.net.Uri
import android.provider.MediaStore
import android.util.Size
import androidx.exifinterface.media.ExifInterface
import java.io.File
import java.io.FileOutputStream

/**
 * The photos and videos this app put in the phone's gallery. The app can read, change and delete its own items
 * without any permission, so the gallery page works even when gallery access was never given.
 */
object Gallery {
  private const val ALBUM = "Creator Camera"

  /** Every item, newest first. `turned` photos are already given in their upright size. */
  fun list(context: Context): List<Map<String, Any?>> {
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

  /** A small picture of an item, kept in the cache. `changed` is part of the name, so an edited item gets a new one. */
  fun thumb(context: Context, uri: String, changed: Long): String {
    val parsed = Uri.parse(uri)
    val file = File(context.cacheDir, "gallery/${parsed.pathSegments.joinToString("-")}-$changed.jpg")
    if (file.exists()) return Uri.fromFile(file).toString()
    file.parentFile?.mkdirs()
    val picture = context.contentResolver.loadThumbnail(parsed, Size(384, 384), null)
    FileOutputStream(file).use { picture.compress(Bitmap.CompressFormat.JPEG, 85, it) }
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

  private val KEPT = arrayOf(
    ExifInterface.TAG_DATETIME, ExifInterface.TAG_DATETIME_ORIGINAL, ExifInterface.TAG_OFFSET_TIME_ORIGINAL,
    ExifInterface.TAG_MAKE, ExifInterface.TAG_MODEL, ExifInterface.TAG_EXPOSURE_TIME, ExifInterface.TAG_F_NUMBER,
    ExifInterface.TAG_PHOTOGRAPHIC_SENSITIVITY, ExifInterface.TAG_FOCAL_LENGTH, ExifInterface.TAG_GPS_LATITUDE,
    ExifInterface.TAG_GPS_LATITUDE_REF, ExifInterface.TAG_GPS_LONGITUDE, ExifInterface.TAG_GPS_LONGITUDE_REF,
  )
}
