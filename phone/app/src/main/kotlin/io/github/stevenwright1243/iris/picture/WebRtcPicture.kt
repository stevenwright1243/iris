package io.github.stevenwright1243.iris.picture

import android.content.Context
import android.media.AudioAttributes
import io.github.stevenwright1243.iris.data.PictureCall
import io.github.stevenwright1243.iris.data.PictureCalls
import io.github.stevenwright1243.iris.data.PictureCandidate
import io.github.stevenwright1243.iris.data.StatsEntry
import io.github.stevenwright1243.iris.data.View
import io.github.stevenwright1243.iris.data.micMid
import kotlinx.coroutines.suspendCancellableCoroutine
import org.webrtc.AudioSource
import org.webrtc.AudioTrack
import org.webrtc.DataChannel
import org.webrtc.DefaultVideoEncoderFactory
import org.webrtc.EglBase
import org.webrtc.IceCandidate
import org.webrtc.IrisVideoDecoderFactory
import org.webrtc.MediaConstraints
import org.webrtc.MediaStream
import org.webrtc.PeerConnection
import org.webrtc.PeerConnectionFactory
import org.webrtc.RtpTransceiver
import org.webrtc.SdpObserver
import org.webrtc.SessionDescription
import org.webrtc.VideoFrame
import org.webrtc.VideoSink
import org.webrtc.VideoTrack
import org.webrtc.audio.JavaAudioDeviceModule
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException
import kotlin.math.roundToInt

/**
 * The picture's WebRTC, made once for the app (IrisApp): the engine every
 * call shares (its decoders, its sound output) and where the picture's
 * frames go ([sink]: the page's renderer while it shows).
 */
class WebRtcPicture(
    context: Context,
) : PictureCalls {
    /** The drawing context the decoders and the page's renderer share. */
    val eglBase: EglBase = EglBase.create()

    /** Whether new calls ask for Android's low-latency decoding (the page's switch). */
    @Volatile
    var lowLatency = true

    // How the last decoder was set up, for the readout.
    @Volatile
    private var decoderMode = "not set up yet"

    /** Where each frame of the picture goes: the page's renderer, while it shows. */
    val sink = PictureSink()

    private val factory: PeerConnectionFactory

    init {
        PeerConnectionFactory.initialize(
            PeerConnectionFactory.InitializationOptions
                .builder(
                    context.applicationContext,
                ).createInitializationOptions(),
        )
        // The PC's sound, played as media (the loudspeaker, and the volume
        // keys' media volume), in stereo (mono unless asked) and with
        // Android's low-latency output.
        val sound =
            JavaAudioDeviceModule
                .builder(context.applicationContext)
                .setUseStereoOutput(true)
                .setUseLowLatency(true)
                .setAudioAttributes(
                    AudioAttributes
                        .Builder()
                        .setUsage(AudioAttributes.USAGE_MEDIA)
                        .setContentType(AudioAttributes.CONTENT_TYPE_MOVIE)
                        .build(),
                ).createAudioDeviceModule()
        factory =
            PeerConnectionFactory
                .builder()
                .setAudioDeviceModule(sound)
                .setVideoDecoderFactory(
                    IrisVideoDecoderFactory(eglBase.eglBaseContext, { lowLatency }, { decoderMode = it }),
                )
                // Nothing is sent from the phone yet; libwebrtc wants one anyway.
                .setVideoEncoderFactory(DefaultVideoEncoderFactory(eglBase.eglBaseContext, true, false))
                .createPeerConnectionFactory()
        sound.release()
    }

    override fun newCall(onCandidate: (PictureCandidate) -> Unit): PictureCall =
        WebRtcCall(factory, sink, onCandidate) { decoderMode }

    private val appContext = context.applicationContext

    /**
     * While the mic button is on: the mic's foreground service and call mode
     * (PhoneMicService). Turned on only from the button's tap, while Iris
     * is on screen. False if Android refused to start it (no mic
     * permission, or Iris not on screen).
     */
    fun micService(on: Boolean): Boolean =
        runCatching {
            if (on) PhoneMicService.start(appContext) else PhoneMicService.stop(appContext)
        }.isSuccess
}

/**
 * Hands each frame on to [target] (the page's renderer), cut to the [view]
 * shown, or drops it while there's none. The call's picture keeps this one
 * sink however often the page comes and goes.
 *
 * The PC app sends the whole LG, and the view is cut from each frame here,
 * as Hermit Purple's page zoomed its picture: a new view shows with the next
 * frame (the PC sends 60 a second), never waiting on the network. Cutting a
 * frame the hardware decoder made copies nothing: libwebrtc only changes
 * how it's drawn. (A frame can't be kept to draw again at a new view: the
 * decoder waits for each to be let go before making the next.)
 */
class PictureSink : VideoSink {
    @Volatile
    var target: VideoSink? = null

    @Volatile
    var view: View = View.WHOLE

    /** Theater's backdrop, which samples the whole LG while theater is on. */
    @Volatile
    var backdrop: Backdrop? = null

    override fun onFrame(frame: VideoFrame) {
        // A failed sample only costs the backdrop a frame.
        backdrop?.let { runCatching { it.offer(frame) } }
        val to = target ?: return
        val shown = view
        if (shown.same(View.WHOLE)) {
            to.onFrame(frame)
            return
        }
        val buffer = frame.buffer
        val width = buffer.width
        val height = buffer.height
        // The view in the frame's pixels, kept inside it.
        val cutWidth = (shown.size * width).roundToInt().coerceIn(2, width)
        val cutHeight = (shown.size * height).roundToInt().coerceIn(2, height)
        val left = (shown.x * width).roundToInt().coerceIn(0, width - cutWidth)
        val top = (shown.y * height).roundToInt().coerceIn(0, height - cutHeight)
        val cut =
            VideoFrame(
                buffer.cropAndScale(left, top, cutWidth, cutHeight, cutWidth, cutHeight),
                frame.rotation,
                frame.timestampNs,
            )
        // The renderer keeps what it needs; this cut is let go after.
        to.onFrame(cut)
        cut.release()
    }
}

/** One call: the PC's picture and sound coming in, and the phone's mic going out while it's on. */
private class WebRtcCall(
    private val factory: PeerConnectionFactory,
    private val sink: PictureSink,
    private val onCandidate: (PictureCandidate) -> Unit,
    private val mode: () -> String,
) : PictureCall {
    // WebRTC's callbacks come on its own thread, hence `@Volatile`.
    @Volatile
    private var soundOn = true

    @Volatile
    private var sound: AudioTrack? = null

    @Volatile
    private var picture: VideoTrack? = null

    @Volatile
    private var closed = false

    // The PC's stream for the phone's mic (none in an offer without one),
    // and the mic's track and its source while the mic is on.
    @Volatile
    private var micStream: RtpTransceiver? = null
    private var micTrack: AudioTrack? = null
    private var micSource: AudioSource? = null

    private val connection: PeerConnection

    init {
        // Only the addresses each side has (Tailscale's), no outside
        // servers; gathering goes on, so a switch between Wi-Fi and mobile
        // data finds the new one.
        val config =
            PeerConnection.RTCConfiguration(emptyList()).apply {
                sdpSemantics = PeerConnection.SdpSemantics.UNIFIED_PLAN
                continualGatheringPolicy = PeerConnection.ContinualGatheringPolicy.GATHER_CONTINUALLY
            }
        connection = checkNotNull(factory.createPeerConnection(config, Events())) { "WebRTC couldn't make a call" }
    }

    override val decoderMode get() = mode()

    override suspend fun answer(offerSdp: String): String {
        setDescription { observer ->
            connection.setRemoteDescription(observer, SessionDescription(SessionDescription.Type.OFFER, offerSdp))
        }
        // The mic's stream answered send-only from the start, with no track:
        // nothing goes until `setMic`, and turning it on or off needs no new
        // offer.
        micStream =
            micMid(offerSdp)?.let { mid ->
                connection.transceivers.firstOrNull { it.mid == mid }?.apply {
                    direction = RtpTransceiver.RtpTransceiverDirection.SEND_ONLY
                }
            }
        return suspendCancellableCoroutine { continuation ->
            connection.createAnswer(
                object : SdpCallbacks() {
                    override fun onCreateSuccess(description: SessionDescription) =
                        continuation.resume(description.description)

                    override fun onCreateFailure(error: String?) =
                        continuation.resumeWithException(IllegalStateException(error))
                },
                MediaConstraints(),
            )
        }
    }

    override suspend fun useAnswer(sdp: String) =
        setDescription { observer ->
            connection.setLocalDescription(observer, SessionDescription(SessionDescription.Type.ANSWER, sdp))
        }

    // Sets a description and waits until WebRTC has taken it.
    private suspend fun setDescription(set: (SdpObserver) -> Unit) =
        suspendCancellableCoroutine { continuation ->
            set(
                object : SdpCallbacks() {
                    override fun onSetSuccess() = continuation.resume(Unit)

                    override fun onSetFailure(error: String?) =
                        continuation.resumeWithException(IllegalStateException(error))
                },
            )
        }

    override fun addCandidate(candidate: PictureCandidate) {
        if (!closed) {
            connection.addIceCandidate(
                IceCandidate(candidate.sdpMid ?: "", candidate.sdpMLineIndex ?: 0, candidate.candidate),
            )
        }
    }

    override fun setSoundOn(on: Boolean) {
        soundOn = on
        sound?.setEnabled(on)
    }

    // WebRTC records the mic only while a track is on the sender: Android's
    // mic indicator shows only while it's on.
    @Synchronized
    override fun setMic(on: Boolean) {
        val stream = micStream ?: return
        if (closed || on == (micTrack != null)) return
        if (on) {
            // The audio device module's mic: VOICE_COMMUNICATION, with
            // Android's echo cancelling and noise suppression where the
            // phone has them, WebRTC's own otherwise.
            val source = factory.createAudioSource(MediaConstraints())
            val track = factory.createAudioTrack("iris-mic", source)
            stream.sender.setTrack(track, false)
            micSource = source
            micTrack = track
        } else {
            stream.sender.setTrack(null, false)
            micTrack?.dispose()
            micSource?.dispose()
            micTrack = null
            micSource = null
        }
    }

    override suspend fun stats(): List<StatsEntry> =
        if (closed) {
            emptyList()
        } else {
            suspendCancellableCoroutine { continuation ->
                connection.getStats { report ->
                    continuation.resume(
                        report.statsMap.values.map { StatsEntry(it.id, it.type, it.timestampUs, it.members) },
                    )
                }
            }
        }

    @Synchronized
    override fun close() {
        if (closed) return
        closed = true
        picture?.removeSink(sink)
        connection.dispose()
        // After the call, which held the track on its sender.
        micTrack?.dispose()
        micSource?.dispose()
        micTrack = null
        micSource = null
    }

    // What WebRTC says about the call. Only new addresses and incoming
    // tracks matter here; the rest is ignored.
    private inner class Events : PeerConnection.Observer {
        override fun onIceCandidate(candidate: IceCandidate) =
            onCandidate(PictureCandidate(candidate.sdp, candidate.sdpMid, candidate.sdpMLineIndex))

        override fun onTrack(transceiver: RtpTransceiver) {
            when (val track = transceiver.receiver.track()) {
                is VideoTrack -> {
                    picture = track
                    track.addSink(sink)
                }

                is AudioTrack -> {
                    sound = track
                    track.setEnabled(soundOn)
                }
            }
        }

        override fun onSignalingChange(state: PeerConnection.SignalingState) {}

        override fun onIceConnectionChange(state: PeerConnection.IceConnectionState) {}

        override fun onIceConnectionReceivingChange(receiving: Boolean) {}

        override fun onIceGatheringChange(state: PeerConnection.IceGatheringState) {}

        override fun onIceCandidatesRemoved(candidates: Array<out IceCandidate>) {}

        override fun onAddStream(stream: MediaStream) {}

        override fun onRemoveStream(stream: MediaStream) {}

        override fun onDataChannel(channel: DataChannel) {}

        override fun onRenegotiationNeeded() {}
    }
}

// WebRTC's description callbacks, each doing nothing unless overridden.
private open class SdpCallbacks : SdpObserver {
    override fun onCreateSuccess(description: SessionDescription) {}

    override fun onSetSuccess() {}

    override fun onCreateFailure(error: String?) {}

    override fun onSetFailure(error: String?) {}
}
