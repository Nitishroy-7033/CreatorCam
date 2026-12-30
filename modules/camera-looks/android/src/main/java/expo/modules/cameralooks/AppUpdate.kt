package expo.modules.cameralooks

import android.app.Activity
import android.app.ActivityManager
import android.app.DownloadManager
import android.app.PendingIntent
import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInfo
import android.content.pm.PackageInstaller
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.PersistableBundle
import android.provider.Settings
import android.util.Log
import java.io.File
import java.security.MessageDigest
import kotlin.concurrent.thread
import kotlinx.coroutines.delay

/**
 * Updates this app without a store: downloads the new APK, checks it and hands it to Android.
 * Android itself refuses a file that was not signed with the key of the installed app.
 */
object AppUpdate {
  @Volatile private var cancelled = false
  @Volatile private var tell: ((String, String) -> Unit)? = null

  fun cancel() {
    cancelled = true
  }

  @Suppress("DEPRECATION")
  private fun codeOf(info: PackageInfo) = if (Build.VERSION.SDK_INT >= 28) info.longVersionCode else info.versionCode.toLong()

  fun version(context: Context): Map<String, Any> {
    val info = context.packageManager.getPackageInfo(context.packageName, 0)
    return mapOf("name" to (info.versionName ?: ""), "code" to codeOf(info).toDouble())
  }

  /** Before Android 8 there is one switch for the whole phone, and the install screen itself leads to it. */
  fun allowed(context: Context) = Build.VERSION.SDK_INT < 26 || context.packageManager.canRequestPackageInstalls()

  fun askAllowed(activity: Activity) {
    if (Build.VERSION.SDK_INT >= 26) {
      activity.startActivity(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${activity.packageName}")))
    }
  }

  private fun store(context: Context) = context.getSharedPreferences("app-update", Context.MODE_PRIVATE)
  private fun folder(context: Context) = File(context.getExternalFilesDir(null) ?: throw LookFailedException("The storage of the phone is not ready"), "update")

  /**
   * Downloads the new version with the downloader of Android, which goes on when the app is closed and after a lost
   * connection. Waits until the file is there and right. Asking again for the same version joins the running download.
   */
  suspend fun download(context: Context, url: String, name: String, size: Long, sha: String, wifiOnly: Boolean, report: (Int) -> Unit): String {
    if (!url.startsWith("https://")) throw LookFailedException("The address of the new version is not safe")
    cancelled = false
    val manager = context.getSystemService(DownloadManager::class.java)
    val store = store(context)
    val file = File(folder(context).apply { mkdirs() }, "$sha.apk")
    var id = store.getLong("id", -1)
    val same = store.getString("sha", null) == sha && (wifiOnly || !store.getBoolean("wifi", false))
    if (id < 0 || !same || statusOf(manager, id) == null) {
      if (id >= 0) manager.remove(id)
      if (!isRight(file, size, sha)) {
        folder(context).listFiles()?.forEach { it.delete() }
        if (folder(context).usableSpace < size * 2) throw LookFailedException("There is not enough free space on the phone")
        val request = DownloadManager.Request(Uri.parse(url))
          .setTitle("Creator Camera $name")
          .setDescription("Downloading the new version")
          .setDestinationInExternalFilesDir(context, null, "update/$sha.apk")
          .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE)
          .setAllowedOverMetered(!wifiOnly)
          .setAllowedOverRoaming(false)
        id = manager.enqueue(request)
        store.edit().putLong("id", id).putString("sha", sha).putBoolean("wifi", wifiOnly).apply()
      } else {
        id = -1
        store.edit().remove("id").apply()
      }
    }
    while (id >= 0) {
      if (cancelled) {
        manager.remove(id)
        store.edit().remove("id").apply()
        throw LookFailedException("Cancelled")
      }
      val (status, done) = statusOf(manager, id) ?: throw LookFailedException("Cancelled") // stopped in the notification
      if (status == DownloadManager.STATUS_SUCCESSFUL) break
      if (status == DownloadManager.STATUS_FAILED) {
        manager.remove(id)
        store.edit().remove("id").apply()
        throw LookFailedException("The download stopped. Check the internet connection and try again")
      }
      report((done * 100 / size).toInt().coerceIn(0, 100))
      delay(700)
    }
    if (!isRight(file, size, sha)) {
      if (id >= 0) manager.remove(id)
      file.delete()
      store.edit().remove("id").apply()
      throw LookFailedException("The downloaded file is damaged. Try again")
    }
    check(context, file)
    return file.path
  }

  /** The status and the bytes so far, or null when Android does not know this download any more. */
  private fun statusOf(manager: DownloadManager, id: Long): Pair<Int, Long>? =
    manager.query(DownloadManager.Query().setFilterById(id))?.use {
      if (!it.moveToFirst()) return null
      it.getInt(it.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS)) to it.getLong(it.getColumnIndexOrThrow(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR))
    }

  /** Removes the files of an update that is over. */
  fun clean(context: Context) {
    val store = store(context)
    store.getLong("id", -1).let { if (it >= 0) context.getSystemService(DownloadManager::class.java).remove(it) }
    folder(context).deleteRecursively()
    File(context.cacheDir, "update").deleteRecursively() // where 1.1.0 and 1.1.1 kept it
    store.edit().clear().apply()
  }

  /** Android 12 and newer let an app update itself without asking. False once this phone wanted to ask anyway. */
  fun canBeQuiet(context: Context) = Build.VERSION.SDK_INT >= 31 && allowed(context) && !store(context).getBoolean("asks", false)

  /** True while the app is on the screen. A process that Android starts for the job alone never sets it. */
  @Volatile var inFront = false
    private set

  fun front(context: Context, on: Boolean) {
    inFront = on
    if (on) context.getSystemService(JobScheduler::class.java).cancel(JOB)
  }

  /** Installs the file some minutes from now, unless the user comes back before that. */
  fun later(context: Context, path: String) {
    if (inFront || !canBeQuiet(context)) return
    val job = JobInfo.Builder(JOB, ComponentName(context, UpdateJob::class.java))
      .setMinimumLatency(AWAY)
      .setExtras(PersistableBundle().apply { putString("path", path) })
      .build()
    context.getSystemService(JobScheduler::class.java).schedule(job)
  }

  /** An update closes the app, so nothing that still goes on behind the lock screen may be running. */
  fun mayInstall(context: Context): Boolean {
    if (inFront || RecordService.running || StreamOut.state !in RESTING) return false
    // A picker or a share page of another app can be open on top of this one: the user will come back.
    val tasks = context.getSystemService(ActivityManager::class.java).appTasks
    return tasks.none { task -> runCatching { task.taskInfo?.topActivity?.packageName }.getOrNull().let { it != null && it != context.packageName } }
  }

  private const val JOB = 7302
  private const val AWAY = 3 * 60_000L
  private val RESTING = setOf("off", "error")

  fun isRight(file: File, size: Long, sha: String) = file.length() == size && hashOf(file) == sha

  private fun hashOf(file: File): String {
    val hash = MessageDigest.getInstance("SHA-256")
    file.inputStream().use { input ->
      val block = ByteArray(1 shl 16)
      while (true) {
        val n = input.read(block)
        if (n < 0) break
        hash.update(block, 0, n)
      }
    }
    return hash.digest().joinToString("") { "%02x".format(it) }
  }

  /** Says in clear words what Android would refuse later. */
  @Suppress("DEPRECATION")
  private fun check(context: Context, file: File) {
    val pm = context.packageManager
    val flags = if (Build.VERSION.SDK_INT >= 28) PackageManager.GET_SIGNING_CERTIFICATES else 0
    val next = pm.getPackageArchiveInfo(file.path, flags)
    val now = pm.getPackageInfo(context.packageName, flags)
    if (next == null || next.packageName != context.packageName) throw LookFailedException("The downloaded file is not Creator Camera")
    if (codeOf(next) <= codeOf(now)) throw LookFailedException("The downloaded version is not newer than this one")
    if (Build.VERSION.SDK_INT >= 28) {
      // Some phones do not give the key of a file. Then the check of Android itself has to do.
      val a = next.signingInfo?.apkContentsSigners?.toSet() ?: return
      val b = now.signingInfo?.apkContentsSigners?.toSet() ?: return
      if (a != b) throw LookFailedException("This app was signed with a different key. Remove it and install the new version from the website")
    }
  }

  fun install(context: Context, path: String, tell: (String, String) -> Unit) {
    val file = File(path)
    val installer = context.packageManager.packageInstaller
    val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL)
    params.setAppPackageName(context.packageName)
    params.setSize(file.length())
    if (Build.VERSION.SDK_INT >= 31) params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)
    this.tell = tell
    val id = installer.createSession(params)
    try {
      installer.openSession(id).use { session ->
        session.openWrite("app", 0, file.length()).use { out ->
          file.inputStream().use { it.copyTo(out, 1 shl 16) }
          session.fsync(out)
        }
        // Android adds its answer to this intent, so it has to be changeable. It names our own receiver, so no other app gets it.
        val mutable = if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0
        val answer = PendingIntent.getBroadcast(context, id, Intent(context, UpdateReceiver::class.java), PendingIntent.FLAG_UPDATE_CURRENT or mutable)
        session.commit(answer.intentSender)
      }
    } catch (e: Exception) {
      runCatching { installer.abandonSession(id) }
      throw LookFailedException("The new version could not be handed to Android", e)
    }
  }

  @Suppress("DEPRECATION")
  fun answer(context: Context, intent: Intent) {
    when (val status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)) {
      PackageInstaller.STATUS_PENDING_USER_ACTION -> {
        // This phone wants to ask, and an app may not open a page from the background. The user gets the question in the app.
        if (Build.VERSION.SDK_INT >= 31) store(context).edit().putBoolean("asks", true).apply()
        if (!inFront) {
          val id = intent.getIntExtra(PackageInstaller.EXTRA_SESSION_ID, -1)
          runCatching { context.packageManager.packageInstaller.abandonSession(id) }
          return
        }
        val confirm = intent.getParcelableExtra<Intent>(Intent.EXTRA_INTENT)
        val shown = confirm != null && runCatching { context.startActivity(confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }.isSuccess
        if (!shown) tell?.invoke("failed", "Android could not show its install screen")
      }
      PackageInstaller.STATUS_SUCCESS -> {}
      PackageInstaller.STATUS_FAILURE_ABORTED -> tell?.invoke("stopped", "")
      else -> tell?.invoke("failed", reason(status))
    }
  }

  fun reason(status: Int) = when (status) {
    PackageInstaller.STATUS_FAILURE_STORAGE -> "There is not enough free space on the phone"
    PackageInstaller.STATUS_FAILURE_CONFLICT -> "This app was signed with a different key. Remove it and install the new version from the website"
    PackageInstaller.STATUS_FAILURE_INCOMPATIBLE -> "The new version does not work on this phone"
    PackageInstaller.STATUS_FAILURE_BLOCKED -> "The phone blocked the update"
    else -> "Android could not install the new version"
  }
}

/** Gets the answers of Android about an update. */
class UpdateReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) = AppUpdate.answer(context, intent)
}

/** Installs a downloaded version while nobody uses the app. Android starts it, also when the app is closed. */
class UpdateJob : JobService() {
  override fun onStartJob(params: JobParameters): Boolean {
    val path = params.extras.getString("path") ?: return false
    thread(name = "app-update") {
      var again = false
      try {
        if (!File(path).exists()) return@thread
        if (AppUpdate.mayInstall(this)) AppUpdate.install(this, path) { _, message -> Log.w("AppUpdate", "Not installed: $message") } else again = !AppUpdate.inFront
      } catch (e: Exception) {
        Log.w("AppUpdate", "Not installed", e)
      } finally {
        jobFinished(params, again)
      }
    }
    return true
  }

  override fun onStopJob(params: JobParameters) = false
}
