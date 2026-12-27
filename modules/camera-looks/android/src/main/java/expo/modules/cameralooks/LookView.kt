package expo.modules.cameralooks

import android.content.Context
import android.graphics.Canvas
import android.graphics.ColorMatrixColorFilter
import android.graphics.Paint
import android.graphics.PointF
import android.graphics.Bitmap
import android.graphics.BlendMode
import android.graphics.RenderEffect
import android.graphics.RuntimeShader
import android.os.SystemClock
import android.os.Build
import android.view.SurfaceView
import android.view.View
import android.view.ViewGroup
import android.view.ViewTreeObserver
import java.util.Collections
import java.util.WeakHashMap
import androidx.camera.core.Camera
import androidx.camera.core.FocusMeteringAction
import androidx.camera.view.PreviewView
import androidx.core.content.ContextCompat
import expo.modules.camera.ExpoCameraView
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.views.ExpoView
import java.util.concurrent.TimeUnit
import kotlin.math.roundToInt

/** Draws everything inside it through a colour matrix, on the GPU. Works on the live camera and on images. */
class LookView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  private var paint: Paint? = null
  private val glide = ZoomGlide { cameraViews().firstOrNull() }

  /** Glides the camera inside this view to a zoom level, for example 2 for 2x. */
  fun zoomTo(level: Float, seconds: Float) = glide.moveTo(level, seconds)

  /**
   * Focuses there and sets the brightness and white from that spot, given as shares of the width and height.
   * With `lock`, focus, brightness and white then stay as they are until the next tap.
   */
  fun focusAt(x: Float, y: Float, lock: Boolean) {
    forEachCamera { child, camera ->
      val studio = child as? StudioView
      val preview = findPreview(child)
      if (preview == null && studio?.usesEngine != true) return@forEachCamera
      studio?.beforeFocus()
      Tuning.lock(camera, false)
      val point = if (studio?.usesEngine == true) studio.spot(x, y, camera) else preview!!.meteringPointFactory.createPoint(x * preview.width, y * preview.height)
      val flags = FocusMeteringAction.FLAG_AF or FocusMeteringAction.FLAG_AE or FocusMeteringAction.FLAG_AWB
      val action = FocusMeteringAction.Builder(point, flags).apply {
        if (lock) disableAutoCancel() else setAutoCancelDuration(5, TimeUnit.SECONDS)
      }.build()
      val done = camera.cameraControl.startFocusAndMetering(action)
      // Hold brightness and white only once they have settled on the new spot.
      if (lock) done.addListener({ Tuning.lock(camera, true) }, ContextCompat.getMainExecutor(context))
    }
  }

  /** Brighter or darker than the camera would choose, from -1 (darkest) to 1 (brightest). */
  fun setBrightness(amount: Float) {
    forEachCamera { _, camera ->
      val range = camera.cameraInfo.exposureState.exposureCompensationRange
      if (range.upper == 0 && range.lower == 0) return@forEachCamera
      val index = if (amount >= 0) (amount * range.upper).roundToInt() else (-amount * range.lower).roundToInt()
      camera.cameraControl.setExposureCompensationIndex(index.coerceIn(range.lower, range.upper))
    }
  }

  /** Back to normal: no lock, focus follows the picture again, brightness automatic. */
  fun resetFocus() {
    forEachCamera { _, camera ->
      Tuning.lock(camera, false)
      camera.cameraControl.cancelFocusAndMetering()
      camera.cameraControl.setExposureCompensationIndex(0)
    }
  }

  /** "Auto", or a light such as "5500K". It stays when the mode or camera changes. */
  fun setWhite(name: String) {
    Tuning.setWhite(null, name)
    forEachCamera { _, camera -> Tuning.setWhite(camera, name) }
  }

  private fun forEachCamera(block: (View, Camera) -> Unit) {
    for (child in cameraViews()) {
      val camera = (child as? StudioView)?.camera ?: (child as? ExpoCameraView)?.camera ?: continue
      block(child, camera)
    }
  }

  private fun findPreview(view: View): PreviewView? {
    if (view is PreviewView) return view
    if (view !is ViewGroup) return null
    return (0 until view.childCount).firstNotNullOfOrNull { findPreview(view.getChildAt(it)) }
  }

  override fun onDetachedFromWindow() {
    glide.stop()
    removeCallbacks(track)
    removeCallbacks(move)
    viewTreeObserver.removeOnGlobalLayoutListener(watchPreviews)
    super.onDetachedFromWindow()
  }

  private var smooth = 0f
  private var shape: ShapeAmounts? = null
  private var faces: List<Array<PointF>>? = null // in this view's pixels, softened over a few frames
  private var faceSeen = 0L
  private var finding = false

  // About 12 times a second: copy the preview, find the face, move the warps.
  private val track = object : Runnable {
    override fun run() {
      if (!wantsFaces) return
      findFace()
      postDelayed(this, 80)
    }
  }

  /** Skin smoothing from 0 (off) to 1. Needs Android 13; older phones show the picture unsmoothed. */
  fun setSmooth(strength: Float) {
    smooth = strength
    updateEffect()
  }

  /** Face shape amounts (slim, V face, chin, eyes, nose), each 0 to 1. Needs Android 13. */
  fun setShape(values: FloatArray?) {
    shape = values?.let { ShapeAmounts(it) }
    follow()
  }

  private var makeup: MakeupLook? = null
  private var makeupMap: Bitmap? = null
  private var makeupOf: Any? = null // the faces and makeup the map was drawn for

  /** Lipstick and blush, see MakeupLook, or null for none. Needs Android 13. */
  fun setMakeup(values: FloatArray?) {
    makeup = Makeup.of(values)
    follow()
  }

  private val wantsFaces get() = shape?.any == true || makeup != null

  /** Starts or stops looking for faces, as the shape and makeup need. */
  private fun follow() {
    removeCallbacks(track)
    if (wantsFaces && Build.VERSION.SDK_INT >= 33) post(track) else faces = null
    updateEffect()
  }

  /** The makeup step for the faces now, or null. The map is drawn again only when a face or the makeup changed. */
  @androidx.annotation.RequiresApi(33)
  private fun makeupEffect(): RenderEffect? {
    val look = makeup
    val points = faces
    if (look == null || points == null || width == 0 || height == 0) {
      makeupOf = null
      return null
    }
    val scale = 480f / maxOf(width, height)
    val key = points to look
    val map = makeupMap?.takeIf { makeupOf == key } ?: Makeup.map(points, look, (width * scale).toInt(), (height * scale).toInt(), scale).also {
      makeupMap = it // the old one may still be in use by the last effect, so it is left to the garbage collector
      makeupOf = key
    }
    return Makeup.liveEffect(map, scale, look)
  }

  private fun findFace() {
    if (finding) return
    val preview = (0 until childCount).firstNotNullOfOrNull { findPreview(getChildAt(it)) } ?: return
    val full = preview.bitmap ?: return
    val scale = 480f / maxOf(full.width, full.height)
    val small = Bitmap.createScaledBitmap(full, (full.width * scale).toInt().coerceAtLeast(1), (full.height * scale).toInt().coerceAtLeast(1), true)
    if (small !== full) full.recycle()
    // Where the preview sits inside this view.
    var left = 0f
    var top = 0f
    var v: View = preview
    while (v !== this) {
      left += v.left + v.translationX
      top += v.top + v.translationY
      v = v.parent as? View ?: break
    }
    finding = true
    FaceShape.detectAsync(small) { found ->
      finding = false
      small.recycle()
      val now = SystemClock.uptimeMillis()
      if (found != null) {
        found.forEach { face -> face.forEach { it.set(it.x / scale + left, it.y / scale + top) } }
        faces = FaceShape.follow(faces, found)
        faceSeen = now
      } else if (now - faceSeen > 500) {
        faces = null
      }
      updateEffect()
    }
  }

  private var lut: Lut? = null
  private var lutAmount = 1f
  private var matrix: FloatArray? = null

  /** An imported colour table and how much of it, 0 to 1. Needs Android 13. */
  fun setLut(path: String?) {
    lut = path?.let { Lut.load(it) }
    setMatrix(matrix)
    updateEffect()
  }

  fun setLutAmount(amount: Float) {
    lutAmount = amount
    updateEffect()
  }

  private var compare = 0f

  /**
   * Before and after: left of this share of the width the picture shows as it comes, with no look. 0 is off.
   * Needs Android 13.
   */
  fun setCompare(share: Float) {
    val was = compare > 0f
    compare = share.coerceIn(0f, 1f)
    if (was != compare > 0f) setMatrix(matrix) // the matrix moves into the effect, or back out of it
    updateEffect()
  }

  /** While comparing, the colour matrix has to be a step of the effect, so that it can be left off on one side. */
  private val matrixInEffect get() = (lut != null || compare > 0f) && Build.VERSION.SDK_INT >= 33

  private var fx: FloatArray? = null

  /** The amounts of an effect, see Fx. Needs Android 13. */
  fun setFx(values: FloatArray?) {
    fx = Fx.of(values)
    removeCallbacks(move)
    if (fx != null && Build.VERSION.SDK_INT >= 33) post(move)
    updateEffect()
  }

  // Grain, dust and light move about 24 times a second, but only over a live camera. The small pictures of the filter
  // list stand still.
  private val move = object : Runnable {
    override fun run() {
      if (fx == null || cameraViews().isEmpty()) return
      updateEffect()
      postDelayed(this, 42)
    }
  }

  override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
    super.onSizeChanged(w, h, oldw, oldh)
    if (fx != null || compare > 0f || makeup != null) updateEffect()
  }

  private fun updateEffect() {
    if (Build.VERSION.SDK_INT < 33) return
    val table = lut
    // Imported colours come before the matrix, as in saved files, so then both are steps of the effect.
    val tint = matrix?.takeIf { matrixInEffect }?.let { RenderEffect.createColorFilterEffect(ColorMatrixColorFilter(it)) }
    val colours = if (table == null) tint else table.liveEffect(lutAmount).let { first ->
      tint?.let { RenderEffect.createChainEffect(it, first) } ?: first
    }
    val amounts = shape
    val points = faces
    val warp = if (amounts != null && amounts.any && points != null) FaceShape.warps(points, amounts).let { FaceShape.liveEffect(it.first, it.second) } else null
    val soft = if (smooth > 0f) Beauty.liveEffect(smooth, resources.displayMetrics.density) else null
    // Makeup goes on the picture as it comes, where the face points were found. Then the shape changes, then the
    // skin is smoothed.
    val effect = listOfNotNull(makeupEffect(), colours, warp, soft).reduceOrNull { done, next -> RenderEffect.createChainEffect(next, done) }
    val effectNow = fx?.takeIf { width > 0 && height > 0 }
    val done = if (effectNow == null) effect else Fx.liveEffect(effectNow, width.toFloat(), height.toFloat(), Fx.time(System.nanoTime()), effect)
    super.setRenderEffect(if (done == null || compare <= 0f || width == 0) done else split(done))
  }

  /** The look on the right of the compare line, and the picture as it comes on the left. */
  @androidx.annotation.RequiresApi(33)
  private fun split(look: RenderEffect): RenderEffect {
    fun side(keepLeft: Boolean) = RuntimeShader(SIDE).apply {
      setFloatUniform("edge", compare * width)
      setFloatUniform("left", if (keepLeft) 1f else 0f)
    }
    val before = RenderEffect.createRuntimeShaderEffect(side(true), "content")
    val after = RenderEffect.createChainEffect(RenderEffect.createRuntimeShaderEffect(side(false), "content"), look)
    return RenderEffect.createBlendModeEffect(before, after, BlendMode.SRC_OVER)
  }

  // React Native clears the effect after every update of the view, because it only knows its own filters.
  override fun setRenderEffect(renderEffect: RenderEffect?) = Unit

  fun setMatrix(new: FloatArray?) {
    matrix = new
    paint = if (matrixInEffect) null else new?.let { Paint().apply { colorFilter = ColorMatrixColorFilter(it) } }
    if (matrixInEffect) updateEffect()
    invalidate()
  }

  // Not setLayerType(): React Native resets that on every update of the view.
  override fun dispatchDraw(canvas: Canvas) {
    val look = paint ?: return super.dispatchDraw(canvas)
    val saved = canvas.saveLayer(0f, 0f, width.toFloat(), height.toFloat(), look)
    super.dispatchDraw(canvas)
    canvas.restoreToCount(saved)
  }

  // ExpoView is a LinearLayout, which would resize and move the children. React Native has already placed them,
  // and measuring the camera again here would shrink its preview to nothing.
  override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) =
    setMeasuredDimension(MeasureSpec.getSize(widthMeasureSpec), MeasureSpec.getSize(heightMeasureSpec))

  override fun onLayout(changed: Boolean, l: Int, t: Int, r: Int, b: Int) = Unit

  // The camera may sit deeper than a direct child (inside a wrapper view), and may be put in after this view,
  // so every layout of the views inside is checked, not only the moment a child is added.
  private val watchPreviews = ViewTreeObserver.OnGlobalLayoutListener { useTexturePreview(this, null) }
  private val restarted = Collections.newSetFromMap(WeakHashMap<View, Boolean>()) // surfaces already replaced

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    viewTreeObserver.addOnGlobalLayoutListener(watchPreviews)
    useTexturePreview(this, null)
    if (fx != null) post(move)
  }

  override fun onViewAdded(child: View) {
    super.onViewAdded(child)
    useTexturePreview(child, null)
  }

  // By default the camera draws on its own surface behind the app, where no filter can reach it.
  // COMPATIBLE mode draws it as a normal view. This has to be set before the camera starts.
  // After a cold start or a reload the camera can begin before it is put in here, still on its own surface.
  // That surface stays black under the filter until the camera restarts (such as by flipping it), so restart it once.
  private fun useTexturePreview(view: View, owner: ExpoCameraView?) {
    val camera = view as? ExpoCameraView ?: owner
    if (view is PreviewView) {
      view.implementationMode = PreviewView.ImplementationMode.COMPATIBLE
      val surface = (0 until view.childCount).map { view.getChildAt(it) }.firstOrNull { it is SurfaceView }
      if (camera != null && surface != null && restarted.add(surface)) camera.resumePreview()
    } else if (view is ViewGroup) {
      for (i in 0 until view.childCount) useTexturePreview(view.getChildAt(i), camera)
    }
  }

  private companion object {
    /** Keeps one side of a line and makes the other side see-through. */
    const val SIDE = """
      uniform shader content;
      uniform float edge;
      uniform float left;
      half4 main(float2 p) {
        return (p.x < edge) == (left > 0.5) ? content.eval(p) : half4(0.0);
      }
    """
  }

  /** The cameras anywhere inside this view, also inside wrapper views. */
  private fun cameraViews(view: View = this): List<View> = when {
    view !== this && (view is ExpoCameraView || view is StudioView) -> listOf(view)
    view is ViewGroup -> (0 until view.childCount).flatMap { cameraViews(view.getChildAt(it)) }
    else -> emptyList()
  }
}
