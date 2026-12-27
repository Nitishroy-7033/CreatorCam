package expo.modules.cameralooks

import android.content.Context
import android.graphics.Bitmap
import android.graphics.PointF
import android.graphics.RenderEffect
import android.graphics.RuntimeShader
import androidx.annotation.RequiresApi
import com.google.android.gms.tasks.Tasks
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.facemesh.FaceMesh
import com.google.mlkit.vision.facemesh.FaceMeshDetection
import com.google.mlkit.vision.facemesh.FaceMeshDetectorOptions
import org.opencv.android.Utils
import org.opencv.core.CvType
import org.opencv.core.Mat
import org.opencv.core.Rect
import org.opencv.imgproc.Imgproc
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min

/**
 * How strong each face shape change is, each from 0 (off) to 1. Sent from JS in this order.
 * The slider is eased a little (value^1.2): low values stay natural, and the change still shows early on.
 */
class ShapeAmounts(private val values: FloatArray) {
  private fun eased(i: Int) = values.getOrElse(i) { 0f }.coerceIn(0f, 1f).let { Math.pow(it.toDouble(), 1.2).toFloat() }
  val slim = eased(0)
  val vFace = eased(1)
  val chin = eased(2)
  val eyes = eased(3)
  val nose = eased(4)
  val any get() = slim > 0f || vFace > 0f || chin > 0f || eyes > 0f || nose > 0f
}

/**
 * Face shape changes (slim face, V face, chin, bigger eyes, smaller nose) as small local warps.
 *
 * ML Kit Face Mesh finds 468 points on each face, and the FACES largest ones are changed. Each change becomes a
 * "warp": a circle that moves
 * the picture inside it a little (shift) or grows/shrinks it around its middle (scale), fading out to its edge.
 * The live preview, saved photos and saved videos all use the same warps, so they look the same.
 */
object FaceShape {
  /** How many faces are changed at once. More would cost too much time per picture. */
  const val FACES = 3
  private const val PER_FACE = 10
  /** The shaders hold this many warps. They are filled from the start, so the first empty one ends the list. */
  const val SLOTS = FACES * PER_FACE

  // Strength at 100 on the slider, as a share of the face width (moves) or a scale (eyes, nose tip).
  // Tune here: one place changes the preview, photos and videos together.
  private const val SLIM_MOVE = 0.09f      // cheeks in
  private const val SLIM_RADIUS = 0.34f
  private const val V_MOVE = 0.08f        // jaw in and down
  private const val V_RADIUS = 0.27f
  private const val CHIN_MOVE = 0.065f     // chin longer
  private const val CHIN_RADIUS = 0.20f
  private const val EYE_SCALE = 0.28f      // middle of the eye about 1.4x at 100
  private const val EYE_RADIUS = 1.15f      // times the eye width
  private const val NOSE_MOVE = 0.03f      // nose sides in
  private const val NOSE_RADIUS = 0.10f
  private const val NOSE_TIP_SCALE = -0.2f

  private val detector by lazy {
    FaceMeshDetection.getClient(FaceMeshDetectorOptions.Builder().setUseCase(FaceMeshDetectorOptions.FACE_MESH).build())
  }

  /** Finds the largest faces; calls back on the main thread with the points of each, or null when there is none. */
  fun detectAsync(bitmap: Bitmap, done: (List<Array<PointF>>?) -> Unit) {
    detector.process(InputImage.fromBitmap(bitmap, 0))
      .addOnSuccessListener { done(largest(it)) }
      .addOnFailureListener { done(null) }
  }

  /** Same as detectAsync but waits. Never call it on the main thread. */
  fun detect(bitmap: Bitmap): List<Array<PointF>>? =
    try { largest(Tasks.await(detector.process(InputImage.fromBitmap(bitmap, 0)))) } catch (e: Exception) { null }

  /** The FACES largest faces, largest first. */
  private fun largest(meshes: List<FaceMesh>): List<Array<PointF>>? =
    meshes.sortedByDescending { it.boundingBox.width() * it.boundingBox.height() }.take(FACES).map { face ->
      val points = Array(468) { PointF() }
      for (p in face.allPoints) if (p.index in points.indices) points[p.index].set(p.position.x, p.position.y)
      points
    }.ifEmpty { null }

  private fun width(p: Array<PointF>) = hypot(p[454].x - p[234].x, p[454].y - p[234].y)

  /**
   * The newly found faces, each moved most of the way from where it was before: steady, but it still follows the
   * face. A face counts as the same one when its nose is within half a face width of an old one.
   */
  fun follow(old: List<Array<PointF>>?, found: List<Array<PointF>>): List<Array<PointF>> = found.map { now ->
    val reach = width(now) * 0.5f
    val before = old?.minByOrNull { hypot(it[4].x - now[4].x, it[4].y - now[4].y) }
      ?.takeIf { hypot(it[4].x - now[4].x, it[4].y - now[4].y) < reach }
    if (before == null) now else Array(now.size) { i -> PointF(before[i].x + (now[i].x - before[i].x) * 0.6f, before[i].y + (now[i].y - before[i].y) * 0.6f) }
  }

  /**
   * The warps for all faces: two arrays of SLOTS float4, (centreX, centreY, radius, 0) and (shiftX, shiftY, scale, 0).
   * The first slot with radius 0 ends the list. Positive scale makes the middle bigger, negative smaller.
   */
  fun warps(faces: List<Array<PointF>>, a: ShapeAmounts): Pair<FloatArray, FloatArray> {
    val circles = FloatArray(SLOTS * 4)
    val moves = FloatArray(SLOTS * 4)
    var n = 0
    for (p in faces.take(FACES)) n = warps(p, a, circles, moves, n)
    return circles to moves
  }

  /** Adds the warps of one face from slot `first` on, and gives the next free slot. */
  private fun warps(p: Array<PointF>, a: ShapeAmounts, circles: FloatArray, moves: FloatArray, first: Int): Int {
    var n = first
    fun add(c: PointF, radius: Float, dx: Float, dy: Float, scale: Float) {
      if (n >= SLOTS || radius <= 0f) return
      circles[n * 4] = c.x; circles[n * 4 + 1] = c.y; circles[n * 4 + 2] = radius
      moves[n * 4] = dx; moves[n * 4 + 1] = dy; moves[n * 4 + 2] = scale
      n++
    }
    fun toward(from: PointF, to: PointF, length: Float, c: PointF, radius: Float) {
      val d = hypot(to.x - from.x, to.y - from.y)
      if (d > 0f) add(c, radius, (to.x - from.x) / d * length, (to.y - from.y) / d * length, 0f)
    }

    val faceWidth = width(p)
    if (faceWidth < 8f) return n
    val middle = p[4] // just above the nose tip
    val chin = p[152]

    // Slim face: both cheeks move in toward the middle.
    if (a.slim > 0f) for (i in intArrayOf(93, 323)) toward(p[i], middle, faceWidth * SLIM_MOVE * a.slim, p[i], faceWidth * SLIM_RADIUS)
    // V face: the jaw moves in and down toward the chin.
    if (a.vFace > 0f) {
      val aim = PointF((middle.x + chin.x * 2f) / 3f, (middle.y + chin.y * 2f) / 3f)
      for (i in intArrayOf(172, 397)) toward(p[i], aim, faceWidth * V_MOVE * a.vFace, p[i], faceWidth * V_RADIUS)
    }
    // Chin: a little longer and slimmer.
    if (a.chin > 0f) toward(middle, chin, faceWidth * CHIN_MOVE * a.chin, chin, faceWidth * CHIN_RADIUS)
    // Eyes: grow around the middle of each eye.
    if (a.eyes > 0f) for ((outer, inner) in listOf(33 to 133, 362 to 263)) {
      val c = PointF((p[outer].x + p[inner].x) / 2f, (p[outer].y + p[inner].y) / 2f)
      val eyeWidth = hypot(p[inner].x - p[outer].x, p[inner].y - p[outer].y)
      add(c, eyeWidth * EYE_RADIUS, 0f, 0f, EYE_SCALE * a.eyes)
    }
    // Nose: the sides move in and the tip gets smaller.
    if (a.nose > 0f) {
      for (i in intArrayOf(129, 358)) toward(p[i], middle, faceWidth * NOSE_MOVE * a.nose, p[i], faceWidth * NOSE_RADIUS)
      add(middle, faceWidth * NOSE_RADIUS * 1.4f, 0f, 0f, NOSE_TIP_SCALE * a.nose)
    }
    return n
  }

  /** How far to look back for a point, from all warps: the picture at p shows what was at p - offset. */
  fun offset(x: Float, y: Float, circles: FloatArray, moves: FloatArray, out: FloatArray) {
    var ox = 0f
    var oy = 0f
    for (i in 0 until SLOTS) {
      val r = circles[i * 4 + 2]
      if (r <= 0f) break
      val dx = x - circles[i * 4]
      val dy = y - circles[i * 4 + 1]
      var w = 1f - (dx * dx + dy * dy) / (r * r)
      if (w <= 0f) continue
      w *= w
      ox += moves[i * 4] * w + dx * moves[i * 4 + 2] * w
      oy += moves[i * 4 + 1] * w + dy * moves[i * 4 + 2] * w
    }
    out[0] = ox
    out[1] = oy
  }

  private const val SHADER = """
    uniform shader content;
    uniform float4 circles[30];
    uniform float4 moves[30];

    half4 main(float2 p) {
      float2 off = float2(0.0);
      for (int i = 0; i < 30; i++) {
        float4 c = circles[i];
        if (c.z <= 0.0) break;
        float2 d = p - c.xy;
        float w = max(0.0, 1.0 - dot(d, d) / (c.z * c.z));
        w *= w;
        off += moves[i].xy * w + d * moves[i].z * w;
      }
      return content.eval(p - off);
    }
  """

  @RequiresApi(33)
  fun liveEffect(circles: FloatArray, moves: FloatArray): RenderEffect {
    val shader = RuntimeShader(SHADER)
    shader.setFloatUniform("circles", circles)
    shader.setFloatUniform("moves", moves)
    return RenderEffect.createRuntimeShaderEffect(shader, "content")
  }

  /** Saves a reshaped copy of a photo. With no face found, gives back the same address. */
  fun shapePhoto(context: Context, uri: String, amounts: ShapeAmounts, quality: Int): String {
    if (!amounts.any) return uri
    val picture = Pictures.load(uri)
    // Faces are found on a small copy: faster, and plenty for 468 points.
    val scale = min(1f, 720f / max(picture.width, picture.height))
    val small = Bitmap.createScaledBitmap(picture, (picture.width * scale).toInt(), (picture.height * scale).toInt(), true)
    val found = detect(small)
    if (small !== picture) small.recycle()
    if (found == null) {
      picture.recycle()
      return uri
    }
    found.forEach { face -> face.forEach { it.set(it.x / scale, it.y / scale) } }
    val (circles, moves) = warps(found, amounts)

    // Only the faces and a margin around them can change, so only that part is worked on.
    val all = found.flatMap { it.asList() }
    val margin = found.maxOf { width(it) } * 0.45f
    val left = max(0f, all.minOf { it.x } - margin).toInt()
    val top = max(0f, all.minOf { it.y } - margin).toInt()
    val right = min(picture.width.toFloat(), all.maxOf { it.x } + margin).toInt()
    val bottom = min(picture.height.toFloat(), all.maxOf { it.y } + margin).toInt()
    val w = right - left
    val h = bottom - top
    if (w <= 1 || h <= 1) {
      picture.recycle()
      return uri
    }

    val xs = FloatArray(w * h)
    val ys = FloatArray(w * h)
    val off = FloatArray(2)
    for (y in 0 until h) for (x in 0 until w) {
      val px = (x + left).toFloat()
      val py = (y + top).toFloat()
      offset(px, py, circles, moves, off)
      xs[y * w + x] = px - off[0]
      ys[y * w + x] = py - off[1]
    }
    val mapX = Mat(h, w, CvType.CV_32FC1).apply { put(0, 0, xs) }
    val mapY = Mat(h, w, CvType.CV_32FC1).apply { put(0, 0, ys) }

    val rgba = Mat()
    Utils.bitmapToMat(picture, rgba)
    val part = Mat()
    Imgproc.remap(rgba, part, mapX, mapY, Imgproc.INTER_LINEAR, org.opencv.core.Core.BORDER_REPLICATE)
    part.copyTo(rgba.submat(Rect(left, top, w, h)))

    val out = Bitmap.createBitmap(rgba.width(), rgba.height(), Bitmap.Config.ARGB_8888)
    Utils.matToBitmap(rgba, out)
    picture.recycle()
    listOf(mapX, mapY, rgba, part).forEach { it.release() }
    return Pictures.save(context, out, quality, uri).also { out.recycle() }
  }
}
