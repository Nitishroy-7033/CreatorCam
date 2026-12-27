package expo.modules.cameralooks

import android.Manifest
import android.annotation.SuppressLint
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import android.util.Log

/**
 * Lets the camera and the microphone go on while the screen is locked. Android wants a service with a notification for
 * that, so everybody can see that the phone records. It holds nothing of the camera itself; StudioView does the work.
 */
class RecordService : Service() {
  private var wake: PowerManager.WakeLock? = null

  override fun onBind(intent: Intent?): IBinder? = null

  @SuppressLint("WakelockTimeout") // a clip may be long; onDestroy lets go of it
  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (intent?.action == STOP) {
      onStop?.invoke()
      return START_NOT_STICKY
    }
    try {
      show()
    } catch (e: Exception) {
      Log.w("RecordService", "no recording behind the lock screen", e)
      stopSelf()
      return START_NOT_STICKY
    }
    // The clip can be over before Android gets here. The notification had to come first, or Android stops the app.
    if (onStop == null) {
      stopSelf()
      return START_NOT_STICKY
    }
    running = true
    if (wake == null) {
      wake = getSystemService(PowerManager::class.java)
        .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "CreatorCamera:recording").also { it.acquire() }
    }
    return START_NOT_STICKY
  }

  private fun show() {
    if (Build.VERSION.SDK_INT < 30) return startForeground(NOTE, note())
    var kinds = ServiceInfo.FOREGROUND_SERVICE_TYPE_CAMERA
    if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
      kinds = kinds or ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE
    }
    startForeground(NOTE, note(), kinds)
  }

  private fun note(): Notification {
    val builder = if (Build.VERSION.SDK_INT >= 26) {
      getSystemService(NotificationManager::class.java).createNotificationChannel(
        NotificationChannel(CHANNEL, "Background recording", NotificationManager.IMPORTANCE_LOW).apply {
          lockscreenVisibility = Notification.VISIBILITY_PUBLIC
        }
      )
      Notification.Builder(this, CHANNEL)
    } else {
      @Suppress("DEPRECATION") Notification.Builder(this)
    }
    val fixed = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    val stop = PendingIntent.getService(this, 1, Intent(this, RecordService::class.java).setAction(STOP), fixed)
    packageManager.getLaunchIntentForPackage(packageName)?.let { builder.setContentIntent(PendingIntent.getActivity(this, 0, it, fixed)) }
    if (Build.VERSION.SDK_INT >= 31) builder.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE)
    @Suppress("DEPRECATION")
    return builder
      .setSmallIcon(android.R.drawable.presence_video_online)
      .setContentTitle("Recording video")
      .setContentText("Keeps recording when you lock the screen")
      .setVisibility(Notification.VISIBILITY_PUBLIC)
      .setCategory(Notification.CATEGORY_SERVICE)
      .setOngoing(true)
      .setShowWhen(true)
      .setWhen(System.currentTimeMillis())
      .setUsesChronometer(true)
      .addAction(Notification.Action.Builder(null, "Stop", stop).build())
      .build()
  }

  override fun onDestroy() {
    running = false
    wake?.let { if (it.isHeld) it.release() }
    wake = null
    super.onDestroy()
  }

  companion object {
    private const val STOP = "expo.modules.cameralooks.STOP_RECORDING"
    private const val CHANNEL = "background-recording"
    private const val NOTE = 7301

    /** True once Android really lets the camera go on. Without it a locked screen ends the clip. */
    @Volatile var running = false
      private set

    /** The Stop button of the notification. Only used on the main thread. */
    private var onStop: (() -> Unit)? = null

    /** Android allows this only while the app is on the screen. */
    fun start(context: Context, stop: () -> Unit) {
      onStop = stop
      val intent = Intent(context, RecordService::class.java)
      if (Build.VERSION.SDK_INT >= 26) context.startForegroundService(intent) else context.startService(intent)
    }

    fun end(context: Context) {
      if (onStop == null) return
      onStop = null
      // Not yet running: it sees by itself that there is nothing left to do.
      if (running) context.stopService(Intent(context, RecordService::class.java))
    }
  }
}
