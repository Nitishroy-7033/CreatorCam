package expo.modules.cameralooks

import android.content.Context
import android.graphics.Canvas
import android.graphics.ColorMatrixColorFilter
import android.graphics.Paint
import android.graphics.PointF
import android.graphics.Bitmap
import android.graphics.RenderEffect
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
    viewTreeObserver.removeOnGlobalLayoutListener(watchPreviews)
    super.onDetachedFromWindow()
  }

  private var smooth = 0f
  private var shape: ShapeAmounts? = null
  private var face: Array<PointF>? = null // in this view's pixels, softened over a few frames
  private var faceSeen = 0L
  private var finding = false

  // About 12 times a second: copy the preview, find the face, move the warps.
  private val track = object : Runnable {
    override fun run() {
      if (shape?.any != true) return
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
    removeCallbacks(track)
    if (shape?.any == true && Build.VERSION.SDK_INT >= 33) post(track) else face = null
    updateEffect()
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
        found.forEach { it.set(it.x / scale + left, it.y / scale + top) }
        val old = face
        // Move most of the way to the new points: steady, but still follows the face.
        face = if (old == null) found else Array(found.size) { i -> PointF(old[i].x + (found[i].x - old[i].x) * 0.6f, old[i].y + (found[i].y - old[i].y) * 0.6f) }
        faceSeen = now
      } else if (now - faceSeen > 500) {
        face = null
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

  private fun updateEffect() {
    if (Build.VERSION.SDK_INT < 33) return
    val table = lut
    // Imported colours come before the matrix, as in saved files, so then both are steps of the effect.
    val colours = if (table == null) null else table.liveEffect(lutAmount).let { first ->
      matrix?.let { RenderEffect.createChainEffect(RenderEffect.createColorFilterEffect(ColorMatrixColorFilter(it)), first) } ?: first
    }
    val amounts = shape
    val points = face
    val warp = if (amounts != null && amounts.any && points != null) FaceShape.warps(points, amounts).let { FaceShape.liveEffect(it.first, it.second) } else null
    val soft = if (smooth > 0f) Beauty.liveEffect(smooth, resources.displayMetrics.density) else null
    // The shape changes first, then the skin is smoothed.
    val effect = listOfNotNull(colours, warp, soft).reduceOrNull { done, next -> RenderEffect.createChainEffect(next, done) }
    super.setRenderEffect(effect)
  }

  // React Native clears the effect after every update of the view, because it only knows its own filters.
  override fun setRenderEffect(renderEffect: RenderEffect?) = Unit

  fun setMatrix(new: FloatArray?) {
    matrix = new
    paint = if (lut != null && Build.VERSION.SDK_INT >= 33) null else new?.let { Paint().apply { colorFilter = ColorMatrixColorFilter(it) } }
    if (lut != null) updateEffect()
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

  /** The cameras anywhere inside this view, also inside wrapper views. */
  private fun cameraViews(view: View = this): List<View> = when {
    view !== this && (view is ExpoCameraView || view is StudioView) -> listOf(view)
    view is ViewGroup -> (0 until view.childCount).flatMap { cameraViews(view.getChildAt(it)) }
    else -> emptyList()
  }
}
