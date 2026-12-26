package expo.modules.cameralooks

import android.app.Activity
import android.net.Uri
import android.os.Bundle
import android.util.Log
import java.io.File
import kotlin.concurrent.thread

/** Debug builds only. Joins clips the way Vlog mode does: --es clips a.mp4,b.mp4 (names in the cache folder). */
class JoinTestActivity : Activity() {
  override fun onCreate(state: Bundle?) {
    super.onCreate(state)
    val names = (intent.getStringExtra("clips") ?: return finish()).split(',')
    val context = applicationContext
    thread {
      val began = System.nanoTime()
      try {
        val joined = File(Uri.parse(Vlog.join(context, names.map { Uri.fromFile(File(context.cacheDir, it)).toString() }) {}).path!!)
        joined.copyTo(File(context.getExternalFilesDir(null), "joined.mp4"), overwrite = true)
        joined.delete()
        Log.i("JoinTest", "done in ${(System.nanoTime() - began) / 1_000_000} ms")
      } catch (e: Throwable) {
        Log.e("JoinTest", "failed", e)
      }
    }
    finish()
  }
}
