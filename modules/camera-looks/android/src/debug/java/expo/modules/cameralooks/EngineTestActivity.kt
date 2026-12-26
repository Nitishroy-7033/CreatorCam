package expo.modules.cameralooks

import android.app.Activity
import android.graphics.BitmapFactory
import android.graphics.SurfaceTexture
import android.media.MediaPlayer
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.util.Log
import android.util.Size
import android.view.TextureView
import android.view.WindowManager
import java.io.File

/**
 * Debug builds only. Runs a known video through the engine as if it came from the camera, and records the result, so
 * the saved file can be compared with what went in. The video must lie on its side with a 90 degree note, like a clip.
 *
 * adb shell am start -n com.creatorcamera.app/expo.modules.cameralooks.EngineTestActivity --es src /path/in.mp4
 */
class EngineTestActivity : Activity() {
  private val main = Handler(Looper.getMainLooper())
  private lateinit var engine: VideoEngine
  private val players = ArrayList<MediaPlayer>()

  override fun onCreate(state: Bundle?) {
    super.onCreate(state)
    window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    val x = intent
    val short = x.getIntExtra("size", 1080)
    val long = short * 16 / 9
    engine = VideoEngine(applicationContext)
    engine.setSize(long, short)
    engine.onError = { Log.e(TAG, "ENGINE ERROR", it) }
    engine.onPerson = { Log.i(TAG, "person $it") }
    val matrix = if (x.getBooleanExtra("bw", false)) FloatArray(20) { if (it < 15 && it % 5 < 3) 1f / 3 else 0f } else null
    val shape = x.getStringExtra("shape")?.split(',')?.map { it.toFloat() }?.toFloatArray()?.let { ShapeAmounts(it) }
    engine.look = VideoLook(matrix, x.getFloatExtra("smooth", 0f), shape, x.getStringExtra("lut")?.let { path -> File(path).bufferedReader().use { Lut.parse(it) } }, x.getFloatExtra("lutAmount", 1f))
    if (x.hasExtra("blur")) engine.blur = x.getFloatExtra("blur", 0.5f)
    x.getStringExtra("box")?.let { kind ->
      engine.box = VideoBox(kind, x.getFloatExtra("boxX", 0.5f), x.getFloatExtra("boxY", 0.5f), x.getFloatExtra("boxW", 0.6f))
      engine.setBack(x.getStringExtra("back")?.let { BitmapFactory.decodeFile(it) } ?: Backdrops.plain())
    }
    engine.mirrorFront = x.getBooleanExtra("mirror", true)
    setContentView(TextureView(this).apply {
      surfaceTextureListener = object : TextureView.SurfaceTextureListener {
        override fun onSurfaceTextureAvailable(s: SurfaceTexture, w: Int, h: Int) = engine.setScreen(s, w, h)
        override fun onSurfaceTextureSizeChanged(s: SurfaceTexture, w: Int, h: Int) = engine.setScreen(s, w, h)
        override fun onSurfaceTextureUpdated(s: SurfaceTexture) = Unit
        override fun onSurfaceTextureDestroyed(s: SurfaceTexture): Boolean { engine.clearScreen(); return true }
      }
    })
    val front = x.getBooleanExtra("front", false)
    play(front)
    val seconds = x.getIntExtra("seconds", 8)
    val swaps = x.getIntExtra("swaps", 0)
    main.postDelayed({
      val cut = x.getFloatExtra("cut", 9f / 16)
      val across = if (cut * long < short - 8) Math.round(cut * long / 8) * 8 else short
      val down = if (across == short && short / cut < long - 8) Math.round(short / cut / 8) * 8 else long
      val out = File(getExternalFilesDir(null), "engine.mp4").apply { delete() }
      val clip = ClipWriter(out, down, across, short, x.getBooleanExtra("hevc", true), x.getFloatExtra("quality", 1f), x.getIntExtra("held", 0), false) {
        Log.i(TAG, "DONE $it")
        main.post { finish() }
      }
      clip.start()
      engine.record(clip)
      for (i in 1..swaps) main.postDelayed({
        engine.hold()
        main.postDelayed({ play(front != (i % 2 == 1)) }, 400)
      }, seconds * 1000L * i / (swaps + 1))
      main.postDelayed({ engine.endRecord { clip.stop() } }, seconds * 1000L)
    }, 1500)
  }

  private fun play(front: Boolean) {
    players.lastOrNull()?.stop()
    val player = MediaPlayer().apply {
      setDataSource(intent.getStringExtra("src"))
      isLooping = true
      setVolume(0f, 0f)
      prepare()
    }
    players += player
    engine.openSource(Size(player.videoHeight.coerceAtLeast(player.videoWidth), player.videoWidth.coerceAtMost(player.videoHeight)), front) {
      player.setSurface(it)
      player.start()
    }
  }

  override fun onDestroy() {
    players.forEach { it.release() }
    engine.release()
    super.onDestroy()
  }

  private companion object { const val TAG = "EngineTest" }
}
