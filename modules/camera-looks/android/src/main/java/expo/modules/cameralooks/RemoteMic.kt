package expo.modules.cameralooks

import android.content.Context
import android.graphics.Bitmap
import android.os.Handler
import android.os.HandlerThread
import android.util.Base64
import android.util.Log
import com.google.zxing.BarcodeFormat
import com.google.zxing.EncodeHintType
import com.google.zxing.qrcode.QRCodeWriter
import org.json.JSONObject
import org.webrtc.AudioTrack
import org.webrtc.AudioTrackSink
import org.webrtc.DataChannel
import org.webrtc.IceCandidate
import org.webrtc.MediaConstraints
import org.webrtc.MediaStream
import org.webrtc.MediaStreamTrack
import org.webrtc.PeerConnection
import org.webrtc.PeerConnectionFactory
import org.webrtc.RtpReceiver
import org.webrtc.RtpTransceiver
import org.webrtc.SdpObserver
import org.webrtc.SessionDescription
import org.webrtc.audio.JavaAudioDeviceModule
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.RandomAccessFile
import java.net.HttpURLConnection
import java.net.URL
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.zip.CRC32

/**
 * Another phone used as a wireless microphone. That phone opens a web page (remote-mic-web) and sends its sound over
 * Wi-Fi with WebRTC. This side makes the offer, puts it in a short-lived room on the helper site, and waits for the
 * page's answer. After that the two phones talk directly; the site is not used any more.
 *
 * The sound arrives as plain 48 kHz pieces and waits in [feed] until a clip reads it, like a microphone.
 * While recording, the page also keeps a raw copy. After the clip, that copy is sent over and replaces the live sound
 * (see [AudioSwap]), because the live sound is compressed for the network.
 */
object RemoteMic {
  const val SITE = "https://creatorcam-mic.vercel.app"
  private const val TAG = "RemoteMic"

  /** off, starting, waiting (for the other phone), connected, lost, rejoining (a remembered phone), error */
  @Volatile var state = "off"
    private set
  @Volatile var code = ""
    private set
  @Volatile var device = ""
    private set
  @Volatile var channels = "mono"
    private set
  @Volatile var message = ""
    private set
  /** The page went to the background, so its microphone may have stopped. */
  @Volatile var hidden = false
    private set
  @Volatile var muted = false
    private set
  /** Round trip time over Wi-Fi in milliseconds, 0 while unknown. */
  @Volatile var rttMs = 0.0
    private set
  /** How long the sound takes from that phone's microphone to [feed], in nanoseconds. */
  @Volatile var delayNs = 120_000_000L
    private set
  /** Loudest point of the last moment, 0 to 1. */
  @Volatile var level = 0f
    private set
  var wantCopy = true
    private set
  /**
   * The phone this camera remembers, empty when none. After a drop, and each time the app opens, the camera keeps a
   * room open for it, and its page joins by itself (the two share a secret pair id, never shown).
   */
  @Volatile var remembered = ""
    private set

  /** Called on any change of the values above that people see. */
  @Volatile var onChange: (() -> Unit)? = null

  val connected get() = state == "connected"
  val link get() = "$SITE/c/$code"
  /** For the microphone list and the clip's sound label. */
  val label get() = if (device.isBlank()) "Other phone" else device

  /** Sound waiting for a clip: 48 kHz, two channels, 16 bits. */
  val feed = Feed()

  private val thread = HandlerThread("remote-mic").apply { start() }
  private val work = Handler(thread.looper)
  private var factory: PeerConnectionFactory? = null
  private var speaker: JavaAudioDeviceModule? = null
  private var peer: PeerConnection? = null
  private var channel: DataChannel? = null
  /** Goes up on every start and stop, so late answers of an older try are ignored. */
  @Volatile private var round = 0

  // ---------------------------------------------------------------- connect

  private class Setup(val name: String, val stereo: Boolean, val copy: Boolean)
  private var app: Context? = null
  private var setup = Setup("Camera", false, true)
  private var pair = ""
  private fun prefs() = app!!.getSharedPreferences("remote-mic", Context.MODE_PRIVATE)

  /** Reads what was saved. Safe to call more than once. */
  private fun load(context: Context) {
    if (app != null) return
    app = context.applicationContext
    cacheDir = app!!.cacheDir
    val p = prefs()
    pair = p.getString("pair", null) ?: ""
    remembered = p.getString("device", null) ?: ""
    setup = Setup(p.getString("name", null) ?: "Camera", p.getBoolean("stereo", false), p.getBoolean("copy", true))
  }

  /** Connects a phone with a new code (the Add new source sheet). */
  fun start(context: Context, name: String, stereo: Boolean, copy: Boolean) {
    load(context)
    work.post {
      if (pair.isEmpty()) {
        val bytes = ByteArray(16).also { java.security.SecureRandom().nextBytes(it) }
        pair = bytes.joinToString("") { "%02x".format(it) }
      }
      setup = Setup(name, stereo, copy)
      prefs().edit().putString("pair", pair).putString("name", name).putBoolean("stereo", stereo).putBoolean("copy", copy).apply()
      begin(auto = false)
    }
  }

  /** When the app opens: waits for the remembered phone, if there is one. */
  fun resume(context: Context) {
    load(context)
    work.post { if (state == "off" && remembered.isNotEmpty() && pair.isNotEmpty()) begin(auto = true) }
  }

  private fun begin(auto: Boolean) {
    close()
    val mine = ++round
    wantCopy = setup.copy
    channels = if (setup.stereo) "stereo" else "mono"
    device = if (auto) remembered else ""
    hidden = false
    muted = false
    rttMs = 0.0
    code = ""
    set(if (auto) "rejoining" else "starting", if (auto) "Waiting for $remembered" else "")
    try {
      open(app!!, mine, setup.name, setup.stereo, setup.copy, auto)
    } catch (e: Exception) {
      fail(mine, "Could not start: ${e.message}", e)
    }
  }

  /** A remembered phone dropped or its room ran out: wait for it again with a fresh room. */
  private fun again(mine: Int, afterMs: Long) {
    work.postDelayed({ if (mine == round && remembered.isNotEmpty()) begin(auto = true) }, afterMs)
  }

  /** Disconnects the other phone and forgets it, so it does not come back by itself. */
  fun stop() {
    work.post {
      round++
      close()
      code = ""
      device = ""
      remembered = ""
      pair = ""
      app?.let { prefs().edit().remove("pair").remove("device").apply() }
      set("off")
    }
  }

  private fun set(next: String, why: String = "") {
    state = next
    message = why
    onChange?.invoke()
  }

  private fun fail(mine: Int, why: String, e: Throwable? = null) {
    if (mine != round) return
    Log.w(TAG, why, e)
    close()
    if (remembered.isNotEmpty()) {
      // Not an error for people: the remembered phone simply is not here yet.
      set("rejoining", "Waiting for $remembered")
      again(mine, 3000)
    } else set("error", why)
  }

  private fun factory(context: Context): PeerConnectionFactory {
    factory?.let { return it }
    PeerConnectionFactory.initialize(PeerConnectionFactory.InitializationOptions.builder(context).createInitializationOptions())
    // The sound is only listened to through the sink, never played out loud.
    val module = JavaAudioDeviceModule.builder(context).setUseStereoOutput(true).createAudioDeviceModule()
    module.setSpeakerMute(true)
    speaker = module
    val made = PeerConnectionFactory.builder().setAudioDeviceModule(module).createPeerConnectionFactory()
    // The network list fills in a moment after the factory starts. Asking for addresses
    // before that finds none, so the other phone would have nothing to connect to.
    Thread.sleep(800)
    return made.also { factory = it }
  }

  private fun open(context: Context, mine: Int, name: String, stereo: Boolean, copy: Boolean, auto: Boolean) {
    val config = PeerConnection.RTCConfiguration(listOf(PeerConnection.IceServer.builder("stun:stun.l.google.com:19302").createIceServer())).apply {
      sdpSemantics = PeerConnection.SdpSemantics.UNIFIED_PLAN
    }
    var gathered = CountDownLatch(1)
    val found = java.util.Collections.synchronizedList(mutableListOf<IceCandidate>())
    val pc = factory(context).createPeerConnection(config, object : PeerConnection.Observer {
      override fun onIceGatheringChange(s: PeerConnection.IceGatheringState) {
        Log.i(TAG, "gathering $s, ${found.size} addresses")
        if (s == PeerConnection.IceGatheringState.COMPLETE) gathered.countDown()
      }
      override fun onIceConnectionChange(s: PeerConnection.IceConnectionState) {
        work.post {
          if (mine != round) return@post
          when (s) {
            PeerConnection.IceConnectionState.CONNECTED, PeerConnection.IceConnectionState.COMPLETED -> if (state != "connected") {
              set("connected")
              watchQuality(mine)
            }
            PeerConnection.IceConnectionState.DISCONNECTED -> {
              set("lost", "The other phone is out of reach")
              // Wi-Fi often comes back by itself. If not, the page gives up after 6 s and asks for a new room.
              work.postDelayed({ if (mine == round && state == "lost") again(mine, 0) }, 7000)
            }
            PeerConnection.IceConnectionState.FAILED -> fail(mine, "Can't reach the other phone. Check both are on the same Wi-Fi, or try a hotspot.")
            else -> {}
          }
        }
      }
      override fun onTrack(transceiver: RtpTransceiver) {
        (transceiver.receiver.track() as? AudioTrack)?.addSink(feed)
      }
      override fun onSignalingChange(s: PeerConnection.SignalingState) {}
      override fun onIceConnectionReceivingChange(receiving: Boolean) {}
      override fun onIceCandidate(candidate: IceCandidate) {
        found.add(candidate)
      }
      override fun onIceCandidatesRemoved(candidates: Array<out IceCandidate>) {}
      override fun onAddStream(stream: MediaStream) {}
      override fun onRemoveStream(stream: MediaStream) {}
      override fun onDataChannel(dc: DataChannel) {}
      override fun onRenegotiationNeeded() {}
      override fun onAddTrack(receiver: RtpReceiver, streams: Array<out MediaStream>) {}
    }) ?: throw IllegalStateException("no connection")
    peer = pc
    pc.addTransceiver(MediaStreamTrack.MediaType.MEDIA_TYPE_AUDIO, RtpTransceiver.RtpTransceiverInit(RtpTransceiver.RtpTransceiverDirection.RECV_ONLY))
    channel = pc.createDataChannel("mic", DataChannel.Init().apply { ordered = true }).apply { registerObserver(Talk(mine, this)) }

    // One message holds every address (no trickle). Safari phones do the same.
    // If no address turned up (the network list was not ready), ask again a few times.
    for (attempt in 0 until 3) {
      if (attempt > 0) {
        Thread.sleep(700)
        gathered = CountDownLatch(1)
        pc.restartIce()
      }
      val offer = await<SessionDescription> { done -> pc.createOffer(Sdp(done), MediaConstraints()) }
      // Always stereo, so the page can switch between mono and stereo without a new offer.
      val tuned = SessionDescription(offer.type, tuneOpus(offer.description))
      await<Unit> { done -> pc.setLocalDescription(Sdp { done(Unit) }, tuned) }
      gathered.await(4, TimeUnit.SECONDS)
      if (mine != round) return
      if (found.isNotEmpty()) break
    }
    val sdp = withAddresses(pc.localDescription.description, found.toList())
    Log.i(TAG, "offer has ${sdp.lines().count { it.startsWith("a=candidate:") }} addresses")
    val body = JSONObject()
      .put("offer", sdp)
      .put("channels", if (stereo) "stereo" else "mono")
      .put("copy", copy)
      .put("name", name.take(40))
      .apply { if (pair.isNotEmpty()) put("pair", pair) }
    val room = JSONObject(http("POST", "$SITE/api/room", body.toString()).second)
    code = room.getString("code")
    if (auto) set("rejoining", "Waiting for $remembered") else set("waiting")
    poll(mine, room.getString("secret"), System.currentTimeMillis() + room.optLong("expiresIn", 600) * 1000)
  }

  /**
   * Some phones leave the addresses out of the finished description, so the page would have
   * nothing to connect to. Puts each gathered address into its own media section when missing.
   */
  internal fun withAddresses(sdp: String, found: List<IceCandidate>): String {
    if (sdp.contains("a=candidate:") || found.isEmpty()) return sdp
    val out = StringBuilder()
    var section = -1
    fun flush() {
      if (section < 0) return
      found.filter { it.sdpMLineIndex == section }.forEach { out.append("a=").append(it.sdp.removePrefix("a=")).append("\r\n") }
    }
    for (line in sdp.split("\r\n").filter { it.isNotEmpty() }) {
      if (line.startsWith("m=")) { flush(); section++ }
      out.append(line).append("\r\n")
    }
    flush()
    return out.toString()
  }

  /** Asks the site once a second whether the page has answered. */
  private fun poll(mine: Int, secret: String, until: Long) {
    if (mine != round) return
    if (System.currentTimeMillis() > until) return fail(mine, "The code expired. Make a new one.")
    val (status, text) = try {
      http("GET", "$SITE/api/room/$code/answer?secret=$secret", null)
    } catch (e: Exception) {
      Log.w(TAG, "answer not read", e)
      0 to ""
    }
    if (status == 200) {
      val answer = SessionDescription(SessionDescription.Type.ANSWER, JSONObject(text).getString("answer"))
      peer?.setRemoteDescription(Sdp { }, answer)
      return
    }
    if (status == 403 || status == 404) return fail(mine, "The code is no longer valid. Make a new one.")
    work.postDelayed({ poll(mine, secret, until) }, 1000)
  }

  private fun close() {
    runCatching { channel?.unregisterObserver() }
    runCatching { channel?.close() }
    runCatching { channel?.dispose() }
    runCatching { peer?.close() }
    runCatching { peer?.dispose() }
    channel = null
    peer = null
    level = 0f
    copy?.let { runCatching { it.file.close() } }
    copy = null
  }

  /** Every second: how long the sound takes to arrive, from the network round trip and the jitter buffer. */
  private fun watchQuality(mine: Int) {
    val pc = peer ?: return
    if (mine != round || !connected && state != "lost") return
    pc.getStats { report ->
      var rtt = -1.0
      var buffered = -1.0
      for (s in report.statsMap.values) {
        val m = s.members
        if (s.type == "candidate-pair" && m["nominated"] == true && m["state"] == "succeeded") (m["currentRoundTripTime"] as? Double)?.let { rtt = it }
        if (s.type == "inbound-rtp" && m["kind"] == "audio") {
          val delay = (m["jitterBufferDelay"] as? Double) ?: 0.0
          val count = (m["jitterBufferEmittedCount"] as? java.math.BigInteger)?.toDouble() ?: (m["jitterBufferEmittedCount"] as? Number)?.toDouble() ?: 0.0
          if (count > 0) buffered = delay / count
        }
      }
      if (rtt >= 0) rttMs = rtt * 1000
      // Their capture and Opus framing add about 30 ms on top of the network and the buffer.
      if (rtt >= 0 && buffered >= 0) delayNs = ((rtt / 2 + buffered + 0.03) * 1e9).toLong()
      onChange?.invoke()
    }
    work.postDelayed({ watchQuality(mine) }, 1000)
  }

  // ---------------------------------------------------------------- talk with the page

  private class Copy(val id: String, val bytes: Long, val crc: Long, val file: RandomAccessFile, val path: File) {
    var got = 0L
    val check = CRC32()
  }

  private var copy: Copy? = null
  private val copies = java.util.concurrent.ConcurrentHashMap<String, CountDownLatch>()
  private val arrived = java.util.concurrent.ConcurrentHashMap<String, File>()
  /** When the camera asked the page to start the copy, in System.nanoTime. */
  private val startedAt = java.util.concurrent.ConcurrentHashMap<String, Long>()
  private var cacheDir: File? = null

  private class Talk(val mine: Int, val dc: DataChannel) : DataChannel.Observer {
    override fun onBufferedAmountChange(previous: Long) {}
    override fun onStateChange() {
      // The page closed it: it was reloaded or left. Its page comes back to a fresh room by itself.
      if (dc.state() == DataChannel.State.CLOSED) work.post { if (mine == round && (connected || state == "lost")) again(mine, 0) }
    }
    override fun onMessage(buffer: DataChannel.Buffer) {
      val data = ByteArray(buffer.data.remaining()).also { buffer.data.get(it) }
      work.post { if (mine == round) heard(data, buffer.binary) }
    }
  }

  private fun heard(data: ByteArray, binary: Boolean) {
    if (binary) {
      val c = copy ?: return
      c.file.write(data)
      c.check.update(data)
      c.got += data.size
      return
    }
    val m = runCatching { JSONObject(String(data)) }.getOrNull() ?: return
    when (m.optString("t")) {
      "hello" -> {
        device = m.optString("device")
        channels = m.optString("channels", channels)
        if (pair.isNotEmpty() && device.isNotBlank()) {
          remembered = device
          prefs().edit().putString("device", device).apply()
        }
        onChange?.invoke()
      }
      "channels" -> { channels = m.optString("channels", channels); onChange?.invoke() }
      "muted" -> { muted = m.optBoolean("on"); onChange?.invoke() }
      "hidden" -> { hidden = m.optBoolean("on"); onChange?.invoke() }
      "error" -> Log.w(TAG, "page: ${m.optString("message")}")
      "copy" -> {
        val id = m.optString("id")
        val dir = cacheDir ?: return
        val path = File(dir, "remote-$id.wav")
        copy = Copy(id, m.optLong("bytes"), m.optLong("crc32"), RandomAccessFile(path, "rw").apply { setLength(0) }, path)
      }
      "copyDone" -> {
        val c = copy ?: return
        copy = null
        runCatching { c.file.close() }
        val good = c.got == c.bytes && c.check.value == (c.crc and 0xFFFFFFFFL)
        Log.i(TAG, "copy ${c.id}: ${c.got} of ${c.bytes} bytes, checksum ${if (good) "OK" else "wrong"}")
        if (good) arrived[c.id] = c.path else c.path.delete()
        copies[c.id]?.countDown()
      }
    }
  }

  private fun send(json: JSONObject): Boolean {
    val dc = channel ?: return false
    if (dc.state() != DataChannel.State.OPEN) return false
    return dc.send(DataChannel.Buffer(ByteBuffer.wrap(json.toString().toByteArray()), false))
  }

  /** A clip with this phone's sound starts: the page begins its full-quality copy. Null when there is none. */
  fun startCopy(): String? {
    if (!connected || !wantCopy || cacheDir == null) return null
    val id = System.currentTimeMillis().toString(36)
    val sent = CountDownLatch(1)
    var ok = false
    copies[id] = CountDownLatch(1)
    work.post {
      startedAt[id] = System.nanoTime()
      ok = send(JSONObject().put("t", "start").put("id", id))
      sent.countDown()
    }
    sent.await(1, TimeUnit.SECONDS)
    return if (ok) id else null
  }

  /** When the page was asked to start the copy, plus half the round trip: about when its copy really began. */
  fun copyBeganAt(id: String): Long? = startedAt[id]?.let { it + (rttMs / 2 * 1_000_000).toLong() }

  /**
   * The clip ended: asks for the copy and waits for it. Call it off the main thread. Null when it did not come in
   * time or was damaged, and then the clip keeps its live sound.
   */
  fun finishCopy(id: String, seconds: Long): File? {
    work.post { send(JSONObject().put("t", "stop").put("id", id)) }
    val waiting = copies[id] ?: return null
    waiting.await(seconds, TimeUnit.SECONDS)
    copies.remove(id)
    startedAt.remove(id)
    return arrived.remove(id)
  }

  // ---------------------------------------------------------------- helpers

  /** A QR code for the link, as a PNG the app can show. */
  fun qrImage(text: String, size: Int = 512): String {
    val bits = QRCodeWriter().encode(text, BarcodeFormat.QR_CODE, size, size, mapOf(EncodeHintType.MARGIN to 1))
    val pixels = IntArray(size * size) { if (bits[it % size, it / size]) 0xFF000000.toInt() else 0xFFFFFFFF.toInt() }
    val bitmap = Bitmap.createBitmap(pixels, size, size, Bitmap.Config.ARGB_8888)
    val out = ByteArrayOutputStream()
    bitmap.compress(Bitmap.CompressFormat.PNG, 100, out)
    return "data:image/png;base64," + Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
  }

  /** Same as tuneOpus in the web page: stereo allowed and a high bitrate. */
  fun tuneOpus(sdp: String): String {
    val pt = Regex("a=rtpmap:(\\d+) opus/48000", RegexOption.IGNORE_CASE).find(sdp)?.groupValues?.get(1) ?: return sdp
    val want = "stereo=1;sprop-stereo=1;maxaveragebitrate=256000;useinbandfec=1"
    val line = Regex("a=fmtp:$pt ([^\\r\\n]*)")
    val found = line.find(sdp) ?: return sdp.replace("a=rtpmap:$pt opus/48000/2", "a=rtpmap:$pt opus/48000/2\r\na=fmtp:$pt $want")
    val kept = found.groupValues[1].split(';').filter { p -> !Regex("^(stereo|sprop-stereo|maxaveragebitrate|useinbandfec)=").containsMatchIn(p.trim()) }
    return sdp.replaceRange(found.range, "a=fmtp:$pt ${(kept + want).filter { it.isNotBlank() }.joinToString(";")}")
  }

  internal fun http(method: String, url: String, body: String?): Pair<Int, String> {
    val c = URL(url).openConnection() as HttpURLConnection
    try {
      c.requestMethod = method
      c.connectTimeout = 8000
      c.readTimeout = 8000
      if (body != null) {
        c.doOutput = true
        c.setRequestProperty("content-type", "application/json")
        c.outputStream.use { it.write(body.toByteArray()) }
      }
      val status = c.responseCode
      val text = (if (status >= 400) c.errorStream else c.inputStream)?.bufferedReader()?.use { it.readText() } ?: ""
      if (method == "POST" && status >= 400) {
        val why = runCatching { JSONObject(text).getString("error") }.getOrDefault("The helper site said $status")
        throw IllegalStateException(why)
      }
      return status to text
    } finally {
      c.disconnect()
    }
  }

  internal class Sdp(val done: (SessionDescription) -> Unit) : SdpObserver {
    override fun onCreateSuccess(d: SessionDescription) = done(d)
    override fun onSetSuccess() = done(SessionDescription(SessionDescription.Type.OFFER, ""))
    override fun onCreateFailure(error: String?) { Log.w(TAG, "create failed: $error") }
    override fun onSetFailure(error: String?) { Log.w(TAG, "set failed: $error") }
  }

  internal fun <T> await(run: ((T) -> Unit) -> Unit): T {
    val latch = CountDownLatch(1)
    var value: T? = null
    run { value = it; latch.countDown() }
    if (!latch.await(5, TimeUnit.SECONDS)) throw IllegalStateException("WebRTC did not answer")
    @Suppress("UNCHECKED_CAST")
    return value as T
  }

  // ---------------------------------------------------------------- the sound

  /**
   * Holds about four seconds of sound between WebRTC and a clip. WebRTC hands over 10 ms at a time on its own thread;
   * the clip reads whatever is there, like a microphone read without waiting.
   */
  class Feed : AudioTrackSink {
    private val ring = ByteArray(48_000 * 4 * 4)
    private var writeAt = 0L
    private var readAt = 0L
    private val lock = Any()

    /** Forgets what is waiting, so a new clip starts with fresh sound. */
    fun clear() = synchronized(lock) { readAt = writeAt }

    /** Up to `count` bytes, or 0 when nothing is waiting. */
    fun read(into: ByteArray, at: Int, count: Int): Int = synchronized(lock) {
      val have = (writeAt - readAt).toInt()
      val n = minOf(have, count) and 3.inv() // whole frames only
      for (i in 0 until n) into[at + i] = ring[((readAt + i) % ring.size).toInt()]
      readAt += n
      n
    }

    private fun put(bytes: ByteArray, count: Int) = synchronized(lock) {
      for (i in 0 until count) ring[((writeAt + i) % ring.size).toInt()] = bytes[i]
      writeAt += count
      if (writeAt - readAt > ring.size) readAt = writeAt - ring.size // nobody reads: keep only the newest
    }

    private var out = ByteArray(0)

    override fun onData(data: ByteBuffer, bits: Int, rate: Int, chans: Int, frames: Int, captureMs: Long) {
      if (bits != 16 || frames <= 0 || chans <= 0) return
      val samples = data.duplicate().order(ByteOrder.nativeOrder()).asShortBuffer()
      // Always 48 kHz stereo, like the phone's own microphone in ClipWriter.
      val made = if (rate == 48_000) frames else (frames.toLong() * 48_000 / rate).toInt()
      if (out.size < made * 4) out = ByteArray(made * 4)
      val buf = ByteBuffer.wrap(out).order(ByteOrder.nativeOrder())
      var peak = 0
      for (i in 0 until made) {
        val from = if (made == frames) i else minOf(frames - 1, (i.toLong() * rate / 48_000).toInt())
        val l = samples[from * chans].toInt()
        val r = if (chans > 1) samples[from * chans + 1].toInt() else l
        buf.putShort(l.toShort())
        buf.putShort(r.toShort())
        peak = maxOf(peak, kotlin.math.abs(l), kotlin.math.abs(r))
      }
      level = peak / 32_767f
      put(out, made * 4)
    }
  }
}
