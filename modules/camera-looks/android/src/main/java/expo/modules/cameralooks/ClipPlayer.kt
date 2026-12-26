package expo.modules.cameralooks

import android.content.Context
import android.graphics.Color
import android.graphics.Matrix
import android.graphics.SurfaceTexture
import android.media.MediaPlayer
import android.net.Uri
import android.util.Log
import android.view.Surface
import android.view.TextureView
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView

/** Plays one clip, fitted inside the view. */
class ClipPlayer(context: Context, appContext: AppContext) : ExpoView(context, appContext), TextureView.SurfaceTextureListener {
  private val onEnd by EventDispatcher<Map<String, Any?>>()
  private val glass = TextureView(context)
  private var player: MediaPlayer? = null
  private var surface: Surface? = null
  private var opened = ""
  private var ready = false

  var uri = ""
  var playing = true

  init {
    setBackgroundColor(Color.BLACK)
    glass.surfaceTextureListener = this
    addView(glass)
  }

  override val shouldUseAndroidLayout = true

  override fun onMeasure(w: Int, h: Int) {
    setMeasuredDimension(MeasureSpec.getSize(w), MeasureSpec.getSize(h))
    glass.measure(MeasureSpec.makeMeasureSpec(measuredWidth, MeasureSpec.EXACTLY), MeasureSpec.makeMeasureSpec(measuredHeight, MeasureSpec.EXACTLY))
  }

  override fun onLayout(changed: Boolean, l: Int, t: Int, r: Int, b: Int) {
    glass.layout(0, 0, r - l, b - t)
    fit()
  }

  fun update() {
    if (surface == null || uri.isEmpty()) return
    if (uri != opened) return open()
    val p = player ?: return
    if (!ready) return
    if (playing && !p.isPlaying) p.start() else if (!playing && p.isPlaying) p.pause()
  }

  private fun open() {
    stop()
    opened = uri
    try {
      MediaPlayer().also { player = it }.apply {
        setDataSource(context, Uri.parse(uri))
        setSurface(surface)
        setOnPreparedListener {
          ready = true
          fit()
          seekTo(0) // shows the first picture also while paused
          if (playing) start()
        }
        setOnVideoSizeChangedListener { _, _, _ -> fit() }
        setOnCompletionListener { onEnd(emptyMap()) }
        setOnErrorListener { _, what, extra ->
          Log.e("ClipPlayer", "The clip cannot be played ($what, $extra)")
          onEnd(mapOf("failed" to true))
          true
        }
        prepareAsync()
      }
    } catch (e: Exception) {
      Log.e("ClipPlayer", "The clip cannot be opened", e)
      onEnd(mapOf("failed" to true))
    }
  }

  private fun fit() {
    val w = player?.videoWidth ?: return
    val h = player?.videoHeight ?: return
    if (w == 0 || h == 0 || width == 0) return
    val scale = minOf(width.toFloat() / w, height.toFloat() / h)
    glass.setTransform(Matrix().apply { setScale(w * scale / width, h * scale / height, width / 2f, height / 2f) })
    glass.invalidate()
  }

  private fun stop() {
    ready = false
    opened = ""
    player?.release()
    player = null
  }

  fun close() {
    stop()
    surface?.release()
    surface = null
  }

  override fun onSurfaceTextureAvailable(s: SurfaceTexture, w: Int, h: Int) {
    surface = Surface(s)
    update()
  }

  override fun onSurfaceTextureSizeChanged(s: SurfaceTexture, w: Int, h: Int) = fit()
  override fun onSurfaceTextureUpdated(s: SurfaceTexture) = Unit
  override fun onSurfaceTextureDestroyed(s: SurfaceTexture): Boolean {
    close()
    return true
  }
}
