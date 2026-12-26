package expo.modules.cameralooks

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.ColorMatrixColorFilter
import android.graphics.Paint
import android.graphics.RenderEffect
import android.net.Uri
import android.os.Build
import android.os.SystemClock
import android.util.Log
import android.view.Choreographer
import android.view.TextureView
import android.view.View
import android.view.ViewGroup
import android.widget.ImageView
import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackException
import androidx.media3.common.PlaybackParameters
import androidx.media3.common.Player
import androidx.media3.common.VideoSize
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.exoplayer.source.MediaSource
import androidx.media3.exoplayer.source.SilenceMediaSource
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import kotlin.concurrent.thread
import kotlin.math.abs
import kotlin.math.roundToInt

/** The live preview of a video editor project: plays the clips after each other with their looks, speed, transitions and sounds. */
@OptIn(UnstableApi::class)
class EditPlayer(context: Context, appContext: AppContext) : ExpoView(context, appContext), Choreographer.FrameCallback {
  private val onTick by EventDispatcher()
  private val onEnded by EventDispatcher()
  private val onFail by EventDispatcher()

  private val screen = TextureView(context)
  private val photo = ImageView(context).apply { visibility = View.GONE }

  /** Holds the picture. Looks and transitions are put on this view, so a slider move costs nothing. */
  private val stage = object : ViewGroup(context) {
    override fun onLayout(changed: Boolean, l: Int, t: Int, r: Int, b: Int) = Unit
  }
  private val cover = View(context).apply { alpha = 0f }

  private val player = ExoPlayer.Builder(context).build()
  private val sources = DefaultMediaSourceFactory(context)
  private var plan: EditPlan? = null
  private var loaded = emptyList<String>() // keys of the clips that the player holds
  private var shown = -1 // the clip whose look is on the stage
  private var videoShape = 0f // width divided by height of the current video
  private var closed = false
  private var ticking = false
  private var lastTick = 0L

  // One seek at a time. While the finger moves the timeline only the newest wish is kept.
  private var target: Double? = null
  private var next: Double? = null
  private var targetSince = 0L

  private class Voice(val sound: EditPlan.Sound, val player: ExoPlayer, val pace: Pace)

  /** When a player was last moved by a jump, and whether it now runs a bit faster or slower to catch up. */
  private class Pace(var jumped: Long = 0, var off: Boolean = false)
  private val voices = HashMap<String, Voice>()

  /** The view and player of one video layer. The view stays as large as fits; its size on the canvas is a scale, so changing it costs nothing. */
  private inner class Layer(val uri: Uri, val isPhoto: Boolean) {
    val pace = Pace()
    val inside: View = if (isPhoto) ImageView(context).apply { scaleType = ImageView.ScaleType.FIT_XY } else TextureView(context)
    val box = object : ViewGroup(context) {
      override fun onLayout(changed: Boolean, l: Int, t: Int, r: Int, b: Int) = Unit
    }.apply { addView(inside) }
    val player: ExoPlayer? = if (isPhoto) null else ExoPlayer.Builder(context).build()
    var dressed: EditPlan.Clip? = null

    fun close() {
      player?.release()
      layerBox.removeView(box)
    }
  }
  private val layers = HashMap<String, Layer>()
  private val layerBox = object : ViewGroup(context) {
    override fun onLayout(changed: Boolean, l: Int, t: Int, r: Int, b: Int) = Unit
  }

  private val photos = HashMap<Uri, Bitmap?>()

  var playing = false
    set(on) {
      field = on
      player.playWhenReady = on
      if (!on) hush()
      watch()
      if (!on) frame()
    }

  init {
    clipChildren = true
    clipToPadding = false
    setBackgroundColor(Color.BLACK)
    stage.addView(screen)
    stage.addView(photo)
    addView(stage)
    addView(cover)
    addView(layerBox)
    player.setVideoTextureView(screen)
    player.addListener(object : Player.Listener {
      override fun onVideoSizeChanged(size: VideoSize) {
        if (size.width == 0 || size.height == 0) return
        videoShape = size.width * size.pixelWidthHeightRatio / size.height
        place()
      }

      override fun onMediaItemTransition(item: MediaItem?, reason: Int) = show(player.currentMediaItemIndex)

      override fun onPlaybackStateChanged(state: Int) {
        if (state == Player.STATE_READY) landed()
        if (state == Player.STATE_ENDED && playing && target == null) {
          playing = false
          onEnded(mapOf())
        }
      }

      override fun onPlayerError(error: PlaybackException) {
        Log.w("EditPlayer", "clip ${player.currentMediaItemIndex} failed", error)
        target = null
        loaded = emptyList() // the next change of the project loads everything again
        onFail(mapOf("clip" to player.currentMediaItemIndex, "message" to error.errorCodeName))
      }
    })
  }

  fun setPlan(json: String) {
    if (closed) return
    val at = now()
    val old = plan
    val new = EditPlan.parse(json)
    plan = new
    val keys = new.clips.map { it.key }
    voices.keys.retainAll { key -> new.sounds.any { it.key == key }.also { if (!it) voices[key]?.player?.release() } }
    if (keys != loaded) {
      loaded = keys
      val time = at.coerceIn(0.0, new.length)
      val i = new.indexAt(time)
      target = null
      if (new.clips.isEmpty()) {
        player.clearMediaItems()
      } else {
        player.setMediaSources(new.clips.map { source(it) }, i, ((time - new.starts[i]) * new.clips[i].speed * 1000).toLong())
        player.prepare()
      }
    } else if (old != null && old.clips.map { it.speed } != new.clips.map { it.speed }) {
      // Another speed moves everything on the timeline: show the picture that is now at this time.
      seek(at)
    }
    loadPhotos(new)
    shown = -1
    show(if (new.clips.isEmpty()) -1 else player.currentMediaItemIndex.coerceIn(0, new.clips.size - 1))
    frame()
  }

  private fun source(clip: EditPlan.Clip): MediaSource {
    // A photo has no picture track to play: silence keeps the time, and the photo view shows it.
    if (clip.photo) return SilenceMediaSource.Factory().setDurationUs(((clip.end - clip.start) * 1_000_000).toLong()).createMediaSource()
    val part = MediaItem.ClippingConfiguration.Builder().setStartPositionMs((clip.start * 1000).toLong()).setEndPositionMs((clip.end * 1000).toLong()).build()
    return sources.createMediaSource(MediaItem.Builder().setUri(clip.uri).setClippingConfiguration(part).build())
  }

  private fun loadPhotos(plan: EditPlan) {
    val wanted = (plan.clips + plan.layers.map { it.clip }).filter { it.photo }.map { it.uri }.toSet()
    photos.keys.retainAll(wanted)
    for (uri in wanted) {
      if (photos.containsKey(uri)) continue
      photos[uri] = null
      thread(name = "edit-photo") {
        val picture = runCatching { EditMedia.photo(context, uri, 1440) }.getOrNull()
        post {
          if (closed || !photos.containsKey(uri)) return@post
          photos[uri] = picture
          shown = -1
          if (loaded.isNotEmpty()) show(player.currentMediaItemIndex)
          frame()
          val layer = this.plan?.layers?.firstOrNull { it.clip.uri == uri }
          if (picture == null) onFail(if (layer != null) mapOf("clip" to -1, "layer" to layer.id, "message" to "PHOTO") else mapOf("clip" to (this.plan?.clips?.indexOfFirst { it.uri == uri } ?: -1), "message" to "PHOTO"))
        }
      }
    }
  }

  /** The time on the timeline that is on the screen, or that was asked for last. */
  private fun now(): Double {
    (next ?: target)?.let { return it }
    val plan = plan ?: return 0.0
    val i = player.currentMediaItemIndex
    val clip = plan.clips.getOrNull(i) ?: return 0.0
    return plan.starts[i] + (player.currentPosition / 1000.0 / clip.speed).coerceIn(0.0, clip.length)
  }

  fun seek(seconds: Double) {
    val plan = plan ?: return
    if (plan.clips.isEmpty()) return
    val time = seconds.coerceIn(0.0, plan.length)
    if (target != null && SystemClock.uptimeMillis() - targetSince < 700) {
      next = time
      return
    }
    next = null
    target = time
    targetSince = SystemClock.uptimeMillis()
    val i = plan.indexAt(time)
    // Not the very last picture: there the player would already be at its end.
    val into = (time - plan.starts[i]).coerceAtMost(plan.clips[i].length - 0.04).coerceAtLeast(0.0)
    player.seekTo(i, (into * plan.clips[i].speed * 1000).toLong())
    if (player.playbackState == Player.STATE_IDLE) player.prepare()
    hush()
    show(i)
    frame()
  }

  private fun landed() {
    if (target == null) return
    target = null
    next?.let {
      next = null
      seek(it)
    }
    frame()
  }

  /** Puts the look, speed and volume of this clip in use. */
  private fun show(index: Int) {
    val clip = plan?.clips?.getOrNull(index)
    if (clip == null) {
      photo.visibility = View.GONE
      screen.visibility = View.INVISIBLE
      return
    }
    if (shown == index) return
    shown = index
    if (player.playbackParameters.speed != clip.speed) player.playbackParameters = PlaybackParameters(clip.speed)
    player.volume = clip.volume.coerceIn(0f, 1f)
    if (clip.photo) photo.setImageBitmap(photos[clip.uri])
    photo.visibility = if (clip.photo) View.VISIBLE else View.GONE
    screen.visibility = if (clip.photo) View.INVISIBLE else View.VISIBLE
    dress(stage, clip)
    place()
  }

  /** Puts the look of a clip on a view. */
  private fun dress(view: View, clip: EditPlan.Clip) {
    val lut = clip.lut?.let { Lut.load(it) }
    val look = clip.matrix?.let { ColorMatrixColorFilter(it) }
    if (lut != null && Build.VERSION.SDK_INT >= 33) {
      val table = lut.liveEffect(clip.lutAmount)
      view.setLayerType(View.LAYER_TYPE_NONE, null)
      view.setRenderEffect(if (look == null) table else RenderEffect.createChainEffect(RenderEffect.createColorFilterEffect(look), table))
    } else {
      if (Build.VERSION.SDK_INT >= 31) view.setRenderEffect(null)
      view.setLayerType(if (look == null) View.LAYER_TYPE_NONE else View.LAYER_TYPE_HARDWARE, look?.let { Paint().apply { colorFilter = it } })
    }
  }

  override fun onLayout(changed: Boolean, l: Int, t: Int, r: Int, b: Int) {
    super.onLayout(changed, l, t, r, b)
    place()
    frame()
  }

  /** React Native does not lay out views made here, so it is done by hand. */
  private fun place() {
    if (width == 0 || height == 0) return
    for (v in listOf(stage, cover, layerBox)) fit(v, 0, 0, width, height)
    val clip = plan?.clips?.getOrNull(shown)
    val picture = clip?.takeIf { it.photo }?.let { photos[it.uri] }
    val known = if (picture != null) picture.width.toFloat() / picture.height else videoShape
    // Until the size is known it fills the canvas: a view without a size gets no surface, and then no video and no size would ever come.
    val shape = if (known > 0f) known else width.toFloat() / height
    val wide = shape > width.toFloat() / height
    // Fit: the long side touches the edges. Fill: the short side does, and the rest is cut off.
    val byWidth = wide != (clip?.fill ?: false)
    val w = if (byWidth) width else (height * shape).roundToInt()
    val h = if (byWidth) (width / shape).roundToInt() else height
    val isPhoto = clip?.photo == true
    val resized = fit(if (isPhoto) photo else screen, (width - w) / 2, (height - h) / 2, w, h)
    if (resized && clip != null && !isPhoto) redraw(clip)
  }

  /** A paused video keeps its old size on the screen until a new picture comes, so this asks for the same one again. */
  private fun redraw(clip: EditPlan.Clip) {
    if (playing || closed || target != null) return
    // One millisecond away: the player ignores a jump to where it already is.
    val last = ((clip.end - clip.start) * 1000).toLong() - 40
    val at = player.currentPosition.coerceAtMost(last)
    player.seekTo(if (at > 0) at - 1 else 1)
  }

  /** Gives true when the size changed. */
  private fun fit(view: View, x: Int, y: Int, w: Int, h: Int): Boolean {
    if (view.left == x && view.top == y && view.width == w && view.height == h) return false
    val resized = view.width != w || view.height != h
    view.measure(MeasureSpec.makeMeasureSpec(w, MeasureSpec.EXACTLY), MeasureSpec.makeMeasureSpec(h, MeasureSpec.EXACTLY))
    view.layout(x, y, x + w, y + h)
    return resized
  }

  /** Runs with every screen picture while playing. */
  override fun doFrame(time: Long) {
    ticking = false
    if (closed || !playing) return
    frame()
    val t = SystemClock.uptimeMillis()
    if (t - lastTick >= 30 && target == null) {
      lastTick = t
      onTick(mapOf("time" to now()))
    }
    watch()
  }

  private fun watch() {
    if (ticking || !playing || closed) return
    ticking = true
    Choreographer.getInstance().postFrameCallback(this)
  }

  private fun frame() {
    val plan = plan ?: return
    val t = now()
    val m = plan.moment(t)
    cover.setBackgroundColor(if (m.white) Color.WHITE else Color.BLACK)
    cover.alpha = m.cover
    stage.translationX = m.slide * width
    stage.pivotX = width / 2f
    stage.pivotY = height / 2f
    stage.scaleX = m.scale
    stage.scaleY = m.scale
    val moving = playing && target == null && player.playbackState == Player.STATE_READY
    playLayers(plan, t, moving)
    playSounds(plan, t, moving)
  }

  /** Everything beside the main video waits. */
  private fun hush() {
    voices.values.forEach { it.player.pause() }
    layers.values.forEach { it.player?.pause() }
  }

  /**
   * Keeps a player on the time of the main video. A small difference is made up by playing slightly faster or slower,
   * which is not heard; a jump would be, and takes a moment itself.
   */
  private fun follow(player: ExoPlayer, want: Long, speed: Float, pace: Pace) {
    val time = SystemClock.uptimeMillis()
    val late = want - player.currentPosition
    if (!player.playWhenReady) {
      if (abs(late) > 30) {
        player.seekTo(want)
        pace.jumped = time
      }
      player.playbackParameters = PlaybackParameters(speed)
      pace.off = false
      player.playWhenReady = true
      return
    }
    if (player.playbackState != Player.STATE_READY) return
    val real = late / speed // on the timeline
    if (abs(real) > 600 && time - pace.jumped > 1500) {
      player.seekTo(want)
      pace.jumped = time
    } else if (abs(real) > 25 || (pace.off && abs(real) > 8)) {
      val by = (1 + real / 1000f).coerceIn(0.92f, 1.08f)
      if (abs(player.playbackParameters.speed - speed * by) > 0.01f) player.playbackParameters = PlaybackParameters(speed * by, 1f)
      pace.off = true
    } else if (pace.off) {
      player.playbackParameters = PlaybackParameters(speed)
      pace.off = false
    }
  }

  private fun playLayers(plan: EditPlan, t: Double, moving: Boolean) {
    // Opened a second early, so it starts on time. Closed soon after: a phone has few video decoders.
    val near = plan.layers.filter { t - it.at > -1.2 && t - it.at < it.clip.length + 0.3 }
    layers.entries.removeAll { (id, layer) -> near.none { it.id == id && it.clip.uri == layer.uri }.also { if (it) layer.close() } }
    if (width == 0 || height == 0) return
    near.forEachIndexed { index, item ->
      val clip = item.clip
      val into = t - item.at
      val layer = layers.getOrPut(item.id) { open(item) }
      if (layer.dressed == null || layer.dressed?.lut != clip.lut || layer.dressed?.lutAmount != clip.lutAmount || !layer.dressed?.matrix.contentEquals(clip.matrix)) dress(layer.box, clip)
      layer.dressed = clip
      if (clip.photo) (layer.inside as ImageView).setImageBitmap(photos[clip.uri])
      val (w, h) = item.fit(width.toFloat(), height.toFloat(), 1f)
      fit(layer.box, ((width - w) / 2).roundToInt(), ((height - h) / 2).roundToInt(), w.roundToInt(), h.roundToInt())
      if (fit(layer.inside, 0, 0, w.roundToInt(), h.roundToInt()) && !moving) layer.player?.let { it.seekTo(maxOf(0, it.currentPosition - 1)) } // draws it at the new size
      layer.box.apply {
        translationX = (item.x - 0.5f) * this@EditPlayer.width
        translationY = (item.y - 0.5f) * this@EditPlayer.height
        scaleX = item.scale
        scaleY = item.scale
        rotation = item.turn
        translationZ = index.toFloat()
        // Not 0 while it waits: a view that is not drawn gets no surface, and its first picture would come late.
        alpha = if (into >= 0 && into < clip.length) 1f else 0.005f
      }
      val p = layer.player ?: return@forEachIndexed
      p.volume = if (into < 0) 0f else clip.volume.coerceIn(0f, 1f)
      val last = (clip.end * 1000).toLong() - 40
      val want = ((clip.start + into.coerceAtLeast(0.0) * clip.speed) * 1000).toLong().coerceAtMost(last)
      if (moving && into >= 0 && into < clip.length) return@forEachIndexed follow(p, want, clip.speed, layer.pace)
      if (p.playWhenReady) p.pause()
      // One jump at a time. When it is done the player reports ready, and this runs again.
      if (abs(p.currentPosition - want) > 15 && (p.playbackState == Player.STATE_READY || SystemClock.uptimeMillis() - layer.pace.jumped > 700)) {
        layer.pace.jumped = SystemClock.uptimeMillis()
        p.seekTo(want)
      }
    }
  }

  private fun open(item: EditPlan.Layer) = Layer(item.clip.uri, item.clip.photo).also { layer ->
    layerBox.addView(layer.box)
    val p = layer.player ?: return@also
    p.setVideoTextureView(layer.inside as TextureView)
    p.addListener(object : Player.Listener {
      override fun onPlaybackStateChanged(state: Int) {
        if (state == Player.STATE_READY && !playing) post { if (!closed) frame() }
      }

      override fun onPlayerError(error: PlaybackException) {
        Log.w("EditPlayer", "layer failed", error)
        onFail(mapOf("clip" to -1, "layer" to item.id, "message" to error.errorCodeName))
      }
    })
    p.setMediaItem(MediaItem.fromUri(item.clip.uri), (item.clip.start * 1000).toLong())
    p.prepare()
  }

  private fun playSounds(plan: EditPlan, t: Double, moving: Boolean) {
    for (sound in plan.sounds) {
      val into = t - sound.at
      val voice = voices[sound.key]
      // Opened a second early, so it starts on time.
      if (into < -1 || into > sound.length) {
        voice?.player?.pause()
        continue
      }
      val v = voice?.takeIf { it.sound === sound } ?: Voice(sound, voice?.player ?: open(sound), voice?.pace ?: Pace()).also { voices[sound.key] = it }
      v.player.volume = sound.gain(into).coerceIn(0f, 1f)
      if (moving && into >= 0) follow(v.player, ((sound.start + into * sound.speed) * 1000).toLong(), sound.speed, v.pace)
      else if (v.player.playWhenReady) v.player.pause()
    }
  }

  private fun open(sound: EditPlan.Sound) = ExoPlayer.Builder(context).build().apply {
    // The sound may come from a video. Its pictures are not needed.
    trackSelectionParameters = trackSelectionParameters.buildUpon().setTrackTypeDisabled(C.TRACK_TYPE_VIDEO, true).build()
    addListener(object : Player.Listener {
      override fun onPlayerError(error: PlaybackException) {
        Log.w("EditPlayer", "sound failed", error)
        onFail(mapOf("clip" to -1, "sound" to (plan?.sounds?.indexOfFirst { it.key == sound.key } ?: -1), "message" to error.errorCodeName))
      }
    })
    setMediaItem(MediaItem.fromUri(sound.uri), (sound.start * 1000).toLong())
    prepare()
  }

  fun close() {
    if (closed) return
    closed = true
    player.release()
    voices.values.forEach { it.player.release() }
    voices.clear()
    layers.values.forEach { it.close() }
    layers.clear()
    photos.clear()
  }
}
