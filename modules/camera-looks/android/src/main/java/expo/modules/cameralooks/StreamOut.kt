package expo.modules.cameralooks

import android.content.Context
import android.os.Handler
import android.os.HandlerThread
import android.util.Log
import android.view.Surface
import org.json.JSONObject
import org.webrtc.AudioSource
import org.webrtc.AudioTrack
import org.webrtc.DataChannel
import org.webrtc.DefaultVideoDecoderFactory
import org.webrtc.DefaultVideoEncoderFactory
import org.webrtc.EglBase
import org.webrtc.IceCandidate
import org.webrtc.MediaConstraints
import org.webrtc.MediaStream
import org.webrtc.PeerConnection
import org.webrtc.PeerConnectionFactory
import org.webrtc.RtpParameters
import org.webrtc.RtpReceiver
import org.webrtc.RtpSender
import org.webrtc.RtpTransceiver
import org.webrtc.SessionDescription
import org.webrtc.SurfaceTextureHelper
import org.webrtc.VideoFrame
import org.webrtc.VideoSource
import org.webrtc.VideoTrack
import org.webrtc.audio.JavaAudioDeviceModule
import java.nio.ByteBuffer
import java.security.SecureRandom
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/**
 * The camera's finished picture (looks, beauty, filters; no buttons) sent live to laptops, for OBS.
 *
 * The link stays the same between streams: it names this phone's pairing id, and the page asks the helper site for the
 * newest offer of that pairing. The phone always keeps one offer waiting, so up to [MAX_VIEWERS] pages can watch at once
 * (OBS plus a control tab). Each page also gets a control lane (data channel "ctl"): commands come in and go to JS
 * through [onCommand]; the camera's state goes out with [report].
 *
 * It can also go to OneClick on a computer in the same Wi-Fi. Then the offer goes there directly over the encrypted line of
 * [Handoff], and neither the helper site nor the internet is used.
 */
object StreamOut {
  private const val TAG = "StreamOut"
  private const val MAX_VIEWERS = 2
  /** The stream stops by itself after this long with no laptop watching. */
  private const val IDLE_MS = 5 * 60_000L
  /** No 0/O or 1/I, so the code is easy to read out and type. */
  private const val CODE_LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"

  /** off, starting, waiting (for a laptop), live, error */
  @Volatile var state = "off"
    private set
  @Volatile var message = ""
    private set
  @Volatile var width = 1280
    private set
  @Volatile var height = 720
    private set
  @Volatile var fps = 30
    private set
  @Volatile var sound = false
    private set
  @Volatile var pair = ""
    private set
  /** The code of OneClick while the picture goes there, or null for the page of the site. */
  @Volatile private var computer: String? = null
  val toComputer get() = computer != null
  /** Stays the same for ever, so OneClick knows this phone again: after a lost connection, and when its recordings arrive. */
  @Volatile var id = ""
    private set
  private var microphone: android.media.AudioDeviceInfo? = null
  /** Only the sound goes out. The phone is a microphone then. */
  @Volatile private var soundOnly = false
  @Volatile private var met = false // OneClick had the picture once, so a lost connection is worth another try
  /** A clip is being recorded meanwhile. */
  @Volatile var recording = false

  // One phone, one open microphone: a clip that is recorded for OneClick hears along here.
  val feed = RemoteMic.Feed()
  @Volatile private var heardAt = 0L
  /** How long the sound takes from the microphone to [feed], in nanoseconds. */
  @Volatile var micDelayNs = 0L
    private set
  val hears get() = toComputer && System.nanoTime() - heardAt < 500_000_000L
  /** Paused: no new pictures go out, so the laptop keeps the last one. Each stream starts paused. */
  @Volatile var paused = true
    private set

  fun pause(on: Boolean) {
    paused = on
  }
  val viewers get() = peers.count { it.live }
  val link get() = if (pair.isEmpty()) "" else "${RemoteMic.SITE}/obs/$pair"
  /** The pairing id as people type it: K7QM-4XPA. */
  val code get() = if (pair.length == 8) "${pair.take(4)}-${pair.drop(4)}" else pair

  @Volatile var onChange: (() -> Unit)? = null
  /** A command from a laptop page, as its JSON text. */
  @Volatile var onCommand: ((String) -> Unit)? = null

  private val thread = HandlerThread("stream-out").apply { start() }
  private val work = Handler(thread.looper)
  private var egl: EglBase? = null
  private var factory: PeerConnectionFactory? = null
  private var source: VideoSource? = null
  private var video: VideoTrack? = null
  private var audio: AudioTrack? = null
  private var audioSource: AudioSource? = null
  private var helper: SurfaceTextureHelper? = null
  private var surface: Surface? = null
  /** Connections to OneClick that broke. They hold the microphone open until the next one is there, so a clip loses no sound. */
  private val broken = java.util.concurrent.CopyOnWriteArrayList<Viewer>()
  private val peers = java.util.concurrent.CopyOnWriteArrayList<Viewer>()
  @Volatile private var round = 0
  @Volatile private var held = 0
  @Volatile private var phoneHeld: Int? = null // how the phone was last held, kept while the stream is off
  @Volatile private var lastReport = ""
  @Volatile private var lastSaid = ""
  @Volatile private var idleSince = 0L

  /** One laptop page, or the offer waiting for the next one. */
  private class Viewer(val pc: PeerConnection, val ctl: DataChannel, val video: RtpSender?) {
    @Volatile var live = false
    @Volatile var gone = false
  }

  /** The link works before the first stream too, so it can be put in OBS once. */
  fun load(context: Context) {
    if (pair.isEmpty()) pair = loadPair(context.applicationContext)
    if (id.isEmpty()) {
      val prefs = context.applicationContext.getSharedPreferences("stream-out", Context.MODE_PRIVATE)
      id = prefs.getString("id", null) ?: java.util.UUID.randomUUID().toString().also { prefs.edit().putString("id", it).apply() }
    }
  }

  fun start(context: Context, long: Int, short: Int, fps: Int, held: Int, sound: Boolean, computer: String? = null, microphone: android.media.AudioDeviceInfo? = null, soundOnly: Boolean = false) {
    val app = context.applicationContext
    work.post {
      close()
      val mine = ++round
      this.computer = computer
      this.microphone = microphone
      this.soundOnly = soundOnly && computer != null
      met = false
      lastSaid = ""
      width = long
      height = short
      this.fps = fps
      this.held = phoneHeld ?: held
      this.sound = sound
      load(app)
      idleSince = System.currentTimeMillis()
      paused = true
      set("starting")
      try {
        prepare(app)
        openNext(mine)
        work.postDelayed({ idleCheck(mine) }, 30_000)
        if (toComputer) work.post { tellPower(app, mine) }
      } catch (e: Exception) {
        fail(mine, "Could not start: ${e.message}", e)
      }
    }
  }

  fun stop() {
    work.post {
      round++
      close()
      set("off")
    }
  }

  /** A new code: old links stop working. A running stream starts again on the new code. */
  fun newCode(context: Context) {
    val app = context.applicationContext
    work.post {
      pair = makePair(app)
      if (state == "off" || state == "error") onChange?.invoke()
      else start(app, width, height, fps, held, sound, computer, microphone, soundOnly)
    }
  }

  /** Stops the stream when no laptop has watched for [IDLE_MS]. */
  private fun idleCheck(mine: Int) {
    if (mine != round) return
    if (!recording && peers.none { it.live } && idleSince > 0 && System.currentTimeMillis() - idleSince > IDLE_MS) {
      round++
      close()
      set("off", "Stopped by itself: no laptop watched for 5 minutes")
      return
    }
    work.postDelayed({ idleCheck(mine) }, 30_000)
  }

  /** New picture size or frame rate, without a new connection. */
  fun quality(long: Int, short: Int, fps: Int) {
    work.post {
      width = long
      height = short
      this.fps = fps
      if (state == "off" || state == "error") return@post
      helper?.setTextureSize(long, short)
      VideoEngine.latest?.let { attach(it) }
      peers.forEach { v -> v.video?.let { runCatching { tune(it) } } }
      onChange?.invoke()
    }
  }

  /** The camera's state as JSON, sent to every page now and to each new one. */
  fun report(json: String) {
    lastReport = json
    work.post { peers.forEach { send(it, json) } }
  }

  /** Tells OneClick about the recording on this phone. While it runs, a new connection hears it too. */
  fun say(json: String, keep: Boolean) {
    lastSaid = if (keep) json else ""
    work.post { peers.forEach { send(it, json) } }
  }

  /** Battery, free space and heat, so the person at the computer sees a phone that will not last. */
  private fun tellPower(context: Context, mine: Int) {
    if (mine != round) return
    runCatching {
      val now = context.registerReceiver(null, android.content.IntentFilter(android.content.Intent.ACTION_BATTERY_CHANGED))
      val level = now?.getIntExtra(android.os.BatteryManager.EXTRA_LEVEL, -1) ?: -1
      val scale = now?.getIntExtra(android.os.BatteryManager.EXTRA_SCALE, 100) ?: 100
      val warm = now?.getIntExtra(android.os.BatteryManager.EXTRA_TEMPERATURE, 0) ?: 0 // tenths of a degree
      val heat = if (android.os.Build.VERSION.SDK_INT >= 29) context.getSystemService(android.os.PowerManager::class.java).currentThermalStatus else 0
      val power = JSONObject()
        .put("charging", (now?.getIntExtra(android.os.BatteryManager.EXTRA_PLUGGED, 0) ?: 0) != 0)
        .put("free", context.filesDir.usableSpace)
        .put("hot", warm >= 450 || heat >= 3) // 3 is THERMAL_STATUS_SEVERE: the phone slows down
      if (level >= 0 && scale > 0) power.put("battery", level * 100 / scale)
      val text = JSONObject().put("state", JSONObject().put("power", power)).toString()
      peers.forEach { send(it, text) }
    }
    work.postDelayed({ tellPower(context, mine) }, 10_000)
  }

  /** Points a camera engine at the stream, when one is on. */
  fun attach(engine: VideoEngine) {
    val out = surface ?: return
    engine.streamHeld = held
    engine.stream(out, width, height, fps)
  }

  /** The phone was turned; the picture on the laptop turns with it. */
  fun turned(degrees: Int) {
    val next = ((degrees % 360) + 360) % 360
    if (next == held && phoneHeld == next) return
    Log.i(TAG, "turned $next")
    held = next
    phoneHeld = held
    VideoEngine.latest?.streamHeld = held
  }

  private fun set(next: String, why: String = "") {
    state = next
    message = why
    // The idle clock runs while no laptop watches.
    if (next == "live") idleSince = 0 else if (next == "waiting" && idleSince == 0L) idleSince = System.currentTimeMillis()
    onChange?.invoke()
  }

  private fun fail(mine: Int, why: String, e: Throwable? = null) {
    if (mine != round) return
    Log.w(TAG, why, e)
    close()
    set("error", why)
  }

  private fun loadPair(context: Context): String {
    val prefs = context.getSharedPreferences("stream-out", Context.MODE_PRIVATE)
    prefs.getString("pair", null)?.let { old -> if (old.length == 8 && old.all { it in CODE_LETTERS }) return old }
    return makePair(context)
  }

  private fun makePair(context: Context): String {
    val random = SecureRandom()
    val made = (1..8).map { CODE_LETTERS[random.nextInt(CODE_LETTERS.length)] }.joinToString("")
    context.getSharedPreferences("stream-out", Context.MODE_PRIVATE).edit().putString("pair", made).apply()
    return made
  }

  private var factoryFor = false // whether it was made for OneClick

  /** What the microphone hears, before WebRTC changes it, in 48 kHz stereo like ClipWriter wants it. */
  private fun hear(data: ByteBuffer, channels: Int, bytes: Int, captured: Long) {
    if (bytes <= 0 || channels !in 1..2) return
    val from = data.duplicate().order(java.nio.ByteOrder.nativeOrder()).apply { clear() }
    val frames = minOf(bytes, from.capacity()) / (2 * channels)
    if (twice.size < frames * 4) twice = ByteArray(frames * 4)
    val to = ByteBuffer.wrap(twice).order(java.nio.ByteOrder.nativeOrder())
    for (i in 0 until frames) {
      val left = from.getShort(i * 2 * channels)
      to.putShort(left)
      to.putShort(if (channels == 2) from.getShort(i * 4 + 2) else left)
    }
    val now = System.nanoTime()
    // A phone that names a wrong time (see ClipWriter) is not believed.
    val late = now - captured
    if (captured > 0 && late in 5_000_000L..200_000_000L) micDelayNs = if (micDelayNs == 0L) late else minOf(micDelayNs, late)
    feed.put(twice, frames * 4)
    heardAt = now
  }
  private var twice = ByteArray(0)

  private fun factory(context: Context): PeerConnectionFactory {
    factory?.let {
      if (factoryFor == toComputer) return it
      factory = null
      runCatching { it.dispose() }
      runCatching { egl?.release() }
      egl = null
    }
    factoryFor = toComputer
    PeerConnectionFactory.initialize(PeerConnectionFactory.InitializationOptions.builder(context).createInitializationOptions())
    val base = EglBase.create().also { egl = it }
    val sounds = JavaAudioDeviceModule.builder(context)
    // For OneClick the sound is that of a video, not of a phone call, and a clip may record it too.
    if (toComputer) sounds
      .setAudioSource(android.media.MediaRecorder.AudioSource.CAMCORDER)
      .setInputSampleRate(48_000)
      .setUseStereoInput(true)
      .setUseHardwareAcousticEchoCanceler(false)
      .setUseHardwareNoiseSuppressor(false)
      .setAudioBufferCallback { data, _, channels, _, bytes, captured ->
        runCatching { hear(data, channels, bytes, captured) }
        captured
      }
    val module = sounds.createAudioDeviceModule()
    microphone?.let { module.setPreferredInputDevice(it) }
    val made = PeerConnectionFactory.builder()
      .setAudioDeviceModule(module)
      .setVideoEncoderFactory(DefaultVideoEncoderFactory(base.eglBaseContext, true, true))
      .setVideoDecoderFactory(DefaultVideoDecoderFactory(base.eglBaseContext))
      .createPeerConnectionFactory()
    Thread.sleep(800) // the network list fills in a moment after the factory starts (see RemoteMic)
    return made.also { factory = it }
  }

  /** The picture (and sound) shared by every page. */
  private fun prepare(context: Context) {
    micDelayNs = 0L
    val f = factory(context)
    if (soundOnly) {
      audio = f.createAudioTrack("sound", f.createAudioSource(MediaConstraints()).also { audioSource = it })
      return
    }
    val src = f.createVideoSource(false).also { source = it }
    val frames = SurfaceTextureHelper.create("stream-frames", egl!!.eglBaseContext).also { helper = it }
    frames.setTextureSize(width, height)
    src.capturerObserver.onCapturerStarted(true)
    frames.startListening { frame ->
      // The picture lies on its side like a clip; the rotation tells the page how to stand it up.
      src.capturerObserver.onFrameCaptured(VideoFrame(frame.buffer, (90 + held) % 360, frame.timestampNs))
    }
    surface = Surface(frames.surfaceTexture)
    VideoEngine.latest?.let { attach(it) } // else the next camera screen attaches itself
    video = f.createVideoTrack("camera", src)
    if (sound) {
      val a = f.createAudioSource(MediaConstraints()).also { audioSource = it }
      audio = f.createAudioTrack("sound", a)
    }
  }

  private fun tune(sender: RtpSender) {
    sender.parameters = sender.parameters.apply {
      encodings.forEach {
        it.maxBitrateBps = if (height >= 1080) 8_000_000 else 4_000_000
        it.maxFramerate = fps
      }
      degradationPreference = RtpParameters.DegradationPreference.MAINTAIN_RESOLUTION
    }
  }

  private fun send(v: Viewer, text: String) {
    if (v.gone || v.ctl.state() != DataChannel.State.OPEN) return
    runCatching { v.ctl.send(DataChannel.Buffer(ByteBuffer.wrap(text.toByteArray(Charsets.UTF_8)), false)) }
  }

  /** Keeps one offer waiting for the next page, while there is room. */
  private fun openNext(mine: Int) {
    if (mine != round) return
    peers.removeAll { it.gone }
    if (peers.any { !it.live } || peers.size >= (if (toComputer) 1 else MAX_VIEWERS)) return
    try {
      offer(mine)
    } catch (e: Exception) {
      Log.w(TAG, "offer failed", e)
      if (toComputer && met) {
        set("waiting", "Looking for OneClick…")
        work.postDelayed({ openNext(mine) }, 5000)
        return
      }
      if (peers.none { it.live }) return fail(mine, if (toComputer) e.message ?: "OneClick did not answer" else "Could not reach the site: ${e.message}", e)
      work.postDelayed({ openNext(mine) }, 5000)
    }
  }

  private fun offer(mine: Int) {
    val f = factory ?: return
    val helpers = if (toComputer) emptyList() else listOf(PeerConnection.IceServer.builder("stun:stun.l.google.com:19302").createIceServer())
    val config = PeerConnection.RTCConfiguration(helpers).apply {
      sdpSemantics = PeerConnection.SdpSemantics.UNIFIED_PLAN
    }
    var gathered = CountDownLatch(1)
    val found = java.util.Collections.synchronizedList(mutableListOf<IceCandidate>())
    var me: Viewer? = null
    val pc = f.createPeerConnection(config, object : PeerConnection.Observer {
      override fun onIceGatheringChange(s: PeerConnection.IceGatheringState) {
        if (s == PeerConnection.IceGatheringState.COMPLETE) gathered.countDown()
      }
      override fun onIceConnectionChange(s: PeerConnection.IceConnectionState) {
        work.post {
          val v = me ?: return@post
          if (mine != round || v.gone) return@post
          when (s) {
            PeerConnection.IceConnectionState.CONNECTED, PeerConnection.IceConnectionState.COMPLETED -> if (!v.live) {
              v.live = true
              met = true
              broken.forEach { dispose(it) }
              broken.clear()
              set("live")
              openNext(mine)
            }
            PeerConnection.IceConnectionState.FAILED, PeerConnection.IceConnectionState.CLOSED -> drop(mine, v)
            // The Wi-Fi often comes back by itself. If not, a new connection is faster than waiting for this one to give up.
            PeerConnection.IceConnectionState.DISCONNECTED -> if (toComputer) work.postDelayed({
              if (!v.gone && v.pc.iceConnectionState() == PeerConnection.IceConnectionState.DISCONNECTED) drop(mine, v)
            }, 5000)
            else -> {}
          }
        }
      }
      override fun onIceCandidate(candidate: IceCandidate) { found.add(candidate) }
      override fun onSignalingChange(s: PeerConnection.SignalingState) {}
      override fun onIceConnectionReceivingChange(receiving: Boolean) {}
      override fun onIceCandidatesRemoved(candidates: Array<out IceCandidate>) {}
      override fun onAddStream(stream: MediaStream) {}
      override fun onRemoveStream(stream: MediaStream) {}
      override fun onDataChannel(dc: DataChannel) {}
      override fun onRenegotiationNeeded() {}
      override fun onAddTrack(receiver: RtpReceiver, streams: Array<out MediaStream>) {}
    }) ?: throw IllegalStateException("no connection")
    val sender = video?.let { pc.addTransceiver(it, RtpTransceiver.RtpTransceiverInit(RtpTransceiver.RtpTransceiverDirection.SEND_ONLY, listOf("cam"))).sender }
    sender?.let { tune(it) }
    audio?.let { pc.addTransceiver(it, RtpTransceiver.RtpTransceiverInit(RtpTransceiver.RtpTransceiverDirection.SEND_ONLY, listOf("cam"))) }
    val ctl = pc.createDataChannel("ctl", DataChannel.Init().apply { ordered = true })
    val v = Viewer(pc, ctl, sender).also { me = it }
    ctl.registerObserver(object : DataChannel.Observer {
      override fun onBufferedAmountChange(previous: Long) {}
      override fun onStateChange() {
        if (ctl.state() == DataChannel.State.OPEN) work.post { for (text in listOf(lastReport, lastSaid)) if (text.isNotEmpty()) send(v, text) }
      }
      override fun onMessage(buffer: DataChannel.Buffer) {
        val bytes = ByteArray(buffer.data.remaining()).also { buffer.data.get(it) }
        val text = String(bytes, Charsets.UTF_8)
        // OneClick compares the clocks. The answer goes out at once, because every detour would count as a difference.
        if (text.startsWith("{\"clock\":")) {
          val at = System.nanoTime() / 1e6
          runCatching { v.ctl.send(DataChannel.Buffer(ByteBuffer.wrap(JSONObject(text).put("at", at).toString().toByteArray()), false)) }
          return
        }
        if (text.length < 4000) onCommand?.invoke(text)
      }
    })
    peers.add(v)

    for (attempt in 0 until 3) {
      if (attempt > 0) {
        Thread.sleep(700)
        gathered = CountDownLatch(1)
        pc.restartIce()
      }
      val offer = RemoteMic.await<SessionDescription> { done -> pc.createOffer(RemoteMic.Sdp(done), MediaConstraints()) }
      RemoteMic.await<Unit> { done -> pc.setLocalDescription(RemoteMic.Sdp { done(Unit) }, offer) }
      gathered.await(4, TimeUnit.SECONDS)
      if (mine != round) return
      if (found.isNotEmpty()) break
    }
    val sdp = RemoteMic.withAddresses(pc.localDescription.description, found.toList())
    Log.i(TAG, "offer: ${sdp.length} bytes, ${sdp.lines().count { it.startsWith("a=candidate:") }} addresses")
    computer?.let { return offerToComputer(mine, v, it, sdp) }
    val body = JSONObject().put("offer", sdp).put("channels", "mono").put("copy", false).put("name", "Camera").put("pair", pair)
    val (status, text) = RemoteMic.http("POST", "${RemoteMic.SITE}/api/room", body.toString())
    if (status != 200) throw IllegalStateException("The site said $status")
    val room = JSONObject(text)
    if (peers.none { it.live }) set("waiting")
    poll(mine, v, room.getString("code"), room.getString("secret"), System.currentTimeMillis() + room.optLong("expiresIn", 600) * 1000)
  }

  /** OneClick answers at once, so there is nothing to wait for. */
  private fun offerToComputer(mine: Int, v: Viewer, link: String, sdp: String) {
    val what = "live:" + JSONObject().put("id", id).put("name", android.os.Build.MODEL).put("offer", sdp)
    val told = try {
      Handoff.ask(link, what)
    } catch (e: Exception) {
      dispose(v)
      peers.remove(v)
      throw e
    }
    if (mine != round) return
    val answer = runCatching { JSONObject(told).getString("answer") }.getOrNull()
    if (answer == null) {
      dispose(v)
      peers.remove(v)
      throw IllegalStateException("OneClick did not answer. Open and update it on the computer")
    }
    v.pc.setRemoteDescription(RemoteMic.Sdp { }, SessionDescription(SessionDescription.Type.ANSWER, answer))
    if (!v.live) set("waiting")
    work.postDelayed({ if (!v.live && !v.gone) { dispose(v); peers.remove(v); if (met) openNext(mine) else fail(mine, "The picture does not get through to the computer. Allow OneClick in the firewall") } }, 20_000)
  }

  private fun poll(mine: Int, v: Viewer, code: String, secret: String, until: Long) {
    if (mine != round || v.gone) return
    // An offer nobody took in time is replaced, so the link keeps working.
    if (System.currentTimeMillis() > until - 5000) return drop(mine, v)
    val (status, text) = try {
      RemoteMic.http("GET", "${RemoteMic.SITE}/api/room/$code/answer?secret=$secret", null)
    } catch (e: Exception) {
      0 to ""
    }
    if (status == 200) {
      val answer = SessionDescription(SessionDescription.Type.ANSWER, JSONObject(text).getString("answer"))
      v.pc.setRemoteDescription(RemoteMic.Sdp { }, answer)
      // Not connected in 20 s (the page went away): make room for the next one.
      work.postDelayed({ if (!v.live) drop(mine, v) }, 20_000)
      return
    }
    if (status == 403 || status == 404) return drop(mine, v)
    work.postDelayed({ poll(mine, v, code, secret, until) }, 1000)
  }

  private fun dispose(v: Viewer) {
    v.gone = true
    runCatching { v.ctl.unregisterObserver() }
    runCatching { v.ctl.close() }
    runCatching { v.pc.close() }
    runCatching { v.pc.dispose() }
  }

  private fun drop(mine: Int, v: Viewer) {
    if (v.gone) return
    if (toComputer && v.live && mine == round) {
      v.gone = true
      broken += v
    } else dispose(v)
    peers.remove(v)
    if (mine != round) return
    set(if (peers.any { it.live }) "live" else "waiting")
    openNext(mine)
  }

  private fun close() {
    if (surface != null) {
      VideoEngine.latest?.stream(null, 0, 0, 1)
      Thread.sleep(150) // lets the engine stop drawing into the surface before it goes away
    }
    (peers + broken).forEach { dispose(it) }
    peers.clear()
    broken.clear()
    heardAt = 0L
    runCatching { video?.dispose() }
    video = null
    runCatching { audio?.dispose() }
    audio = null
    runCatching { audioSource?.dispose() }
    audioSource = null
    runCatching { helper?.stopListening() }
    runCatching { source?.capturerObserver?.onCapturerStopped() }
    runCatching { source?.dispose() }
    source = null
    runCatching { helper?.dispose() }
    helper = null
    runCatching { surface?.release() }
    surface = null
  }
}
