package io.github.stevenwright1243.iris.data

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Deferred
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.channels.ReceiveChannel
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.supervisorScope
import kotlinx.coroutines.withTimeoutOrNull

// The picture, on the phone's side: the `/picture` WebSocket to the PC app
// (contract/README.md) and the WebRTC call it sets up. This file decides
// what happens when; the bytes travel through a PictureTransport, and the
// call itself is a PictureCall (the real one is WebRTC, in picture/), so
// tests can stand fakes in for both.

/** How the picture stands. */
sealed interface PictureState {
    /** No PC address saved yet (the Settings screen sets it). */
    data object NoPcAddress : PictureState

    data object Connecting : PictureState

    /** The call is set up; [readout] is what it measures, once a second. */
    data class Showing(
        val readout: List<String> = emptyList(),
    ) : PictureState

    /** Opened on another viewer since, so this one stays off until asked. */
    data object Replaced : PictureState

    /** The PC app can't send the picture: why, in its words. */
    data class Failed(
        val message: String,
    ) : PictureState

    /** The PC app couldn't be reached, or closed the picture: why. Tried again shortly. */
    data class Lost(
        val reason: String,
    ) : PictureState
}

/** How the picture's bytes travel (the real one is KtorPcTransport). */
interface PictureTransport {
    /**
     * Opens `/picture` at [host] (`name:port`), sends each text from
     * [outgoing], and hands each text that comes to [onMessage]. Returns the
     * close code when the PC app closes it (null without one); throws if it
     * fails.
     */
    suspend fun followPicture(
        host: String,
        outgoing: ReceiveChannel<String>,
        onMessage: suspend (String) -> Unit,
    ): Int?
}

/** One WebRTC call: the PC app's picture and sound coming in. */
interface PictureCall {
    /** How the phone's decoder was asked to work, for the readout. */
    val decoderMode: String

    /** Takes the PC's offer, and gives the answer WebRTC makes to it. */
    suspend fun answer(offerSdp: String): String

    /** Uses [sdp] (the answer, amended) as this side's. */
    suspend fun useAnswer(sdp: String)

    fun addCandidate(candidate: PictureCandidate)

    fun setSoundOn(on: Boolean)

    /** The call's stats now (WebRTC's report). */
    suspend fun stats(): List<StatsEntry>

    fun close()
}

/**
 * Makes a call; it hands each of its own addresses to `onCandidate` as it
 * finds them, perhaps from another thread. (`fun interface`: one method, so
 * a lambda can stand for it.)
 */
fun interface PictureCalls {
    fun newCall(onCandidate: (PictureCandidate) -> Unit): PictureCall
}

/** The PC app's close code for a viewer another has replaced. */
const val REPLACED = 4000

// The PC app's error code for a picture it can't send.
private const val PICTURE_FAILED = "pictureFailed"

// The most presses of a key, and notches of the wheel, one message may ask
// for (the contract's limits).
private const val MAX_PRESSES = 200
private const val MAX_NOTCHES = 10

/**
 * The picture for as long as [run] runs: connects to the PC app at
 * [pcAddress], answers each offer with a fresh call, passes candidates
 * both ways, and asks for the [view] chosen. A lost PC is tried again after
 * [retryMs]; a viewer replaced by another stays off until [showHere].
 */
class PictureSession(
    private val pcAddress: Flow<String?>,
    private val transport: PictureTransport,
    private val calls: PictureCalls,
    private val retryMs: Long = 1000,
    private val statsMs: Long = 1000,
    private val viewGapMs: Long = 50,
) {
    private val mutableState = MutableStateFlow<PictureState>(PictureState.Connecting)
    val state: StateFlow<PictureState> = mutableState.asStateFlow()

    // The top-left quarter until the user picks another.
    private val mutableView = MutableStateFlow(View.quarter(right = false, bottom = false))
    val view: StateFlow<View> = mutableView.asStateFlow()

    private val mutableSoundOn = MutableStateFlow(true)
    val soundOn: StateFlow<Boolean> = mutableSoundOn.asStateFlow()

    // The LG's resolution as the PC app last said (null: unknown, or
    // neither of the two), for the zoom pad to light its button.
    private val mutableLgMode = MutableStateFlow<LgMode?>(null)
    val lgMode: StateFlow<LgMode?> = mutableLgMode.asStateFlow()

    // Something to tell the user over the picture, until shown.
    private val mutableNotice = MutableStateFlow<String?>(null)
    val notice: StateFlow<String?> = mutableNotice.asStateFlow()

    /** The notice has been shown. */
    fun noticeShown() {
        mutableNotice.value = null
    }

    /** The zoom pad's resolution buttons: the LG to [mode]; the picture then starts afresh. */
    fun setLgResolution(mode: LgMode) = sendInput(PictureLgResolution(mode))

    // The call now, the way to the PC app now, the opening now, and the
    // PC's latest stats. (`CONFLATED`: a request waiting counts once.)
    private var call: PictureCall? = null
    private var outgoing: Channel<String>? = null
    private var connection: Deferred<Int?>? = null
    private var senderStats: SenderStats? = null
    private val showHereRequests = Channel<Unit>(Channel.CONFLATED)

    /** Runs the picture until cancelled (when the page closes). */
    suspend fun run(): Unit =
        coroutineScope {
            val address = pcAddress.first()
            if (address.isNullOrBlank()) {
                mutableState.value = PictureState.NoPcAddress
                awaitCancellation()
            }
            launch { readStats() }
            launch { sendViews() }
            val host = withPort(address.trim())
            // `try ... finally`: the call ends however the run does,
            // including the page closing (which cancels it).
            try {
                while (isActive) {
                    mutableState.value = PictureState.Connecting
                    // Paused (out of sight): nothing until it's seen again.
                    seen.first { it }
                    val ending = follow(host)
                    endCall()
                    when (ending) {
                        // Asked to start afresh: straight away.
                        null -> {}

                        PictureState.Replaced -> {
                            mutableState.value = ending
                            showHereRequests.receive()
                        }

                        else -> {
                            mutableState.value = ending
                            delay(retryMs)
                        }
                    }
                }
            } finally {
                endCall()
            }
        }

    // One opening of `/picture`, until it ends: how it ended, or null when
    // `reconnect` cut it short. (`supervisorScope`: its failing doesn't fail
    // the whole run, only this opening.)
    private suspend fun follow(host: String): PictureState? {
        val out = Channel<String>(Channel.UNLIMITED)
        outgoing = out
        return try {
            val code =
                supervisorScope {
                    val opening = async { transport.followPicture(host, out) { text -> onText(text, out) } }
                    connection = opening
                    opening.await()
                }
            if (code == REPLACED) PictureState.Replaced else PictureState.Lost("The PC app closed the picture.")
        } catch (cut: CancellationException) {
            // Cut short by `reconnect`, unless the whole run is being cancelled.
            currentCoroutineContext().ensureActive()
            null
        } catch (failure: Exception) {
            PictureState.Lost(failure.message ?: failure.javaClass.simpleName)
        } finally {
            out.close()
        }
    }

    // What the PC app sent. Anything this version can't read is skipped.
    private suspend fun onText(
        text: String,
        out: Channel<String>,
    ) {
        val message = runCatching { decodePictureFromPc(text) }.getOrNull() ?: return
        when (message) {
            is PictureOffer -> {
                answer(message, out)
            }

            is PictureCandidate -> {
                call?.addCandidate(message)
            }

            is SenderStats -> {
                senderStats = message
            }

            is PictureLg -> {
                mutableLgMode.value =
                    LgMode.entries.firstOrNull { it.width == message.width && it.height == message.height }
            }

            // Only `pictureFailed` stops the picture; any other error (the
            // LG's resolution not changed) is a notice over a picture that
            // goes on.
            is PictureError -> {
                if (message.code == PICTURE_FAILED) {
                    mutableState.value = PictureState.Failed(message.message)
                } else {
                    mutableNotice.value = message.message
                }
            }
        }
    }

    // A fresh call for the PC's offer: its answer, asking for stereo sound
    // (the phone's own answer must ask, the picture trial found), then the
    // view chosen. Its candidates go out as WebRTC finds them.
    private suspend fun answer(
        offer: PictureOffer,
        out: Channel<String>,
    ) {
        endCall()
        val fresh = calls.newCall { candidate -> out.trySend(encodePictureFromPhone(candidate)) }
        call = fresh
        fresh.setSoundOn(mutableSoundOn.value)
        val sdp = withStereoSound(fresh.answer(offer.sdp))
        fresh.useAnswer(sdp)
        out.send(encodePictureFromPhone(PictureAnswer(sdp)))
        out.send(encodePictureFromPhone(PictureViewRequest(mutableView.value)))
        mutableState.value = PictureState.Showing()
    }

    private fun endCall() {
        call?.close()
        call = null
        senderStats = null
    }

    // Once a second while a call is showing: its readout, from this
    // second's stats and the last's (none for a new call).
    private suspend fun readStats() {
        var last: Pair<PictureCall, List<StatsEntry>>? = null
        while (true) {
            delay(statsMs)
            val now = call ?: continue
            // A call ended meanwhile never answers, so it isn't waited for
            // past the next look. (`?: continue`: skip this second then.)
            val sample = withTimeoutOrNull(statsMs) { now.stats() } ?: continue
            val before = last?.takeIf { it.first === now }?.second
            last = now to sample
            if (mutableState.value is PictureState.Showing && call === now) {
                mutableState.value = PictureState.Showing(readout(before, sample, senderStats, now.decoderMode))
            }
        }
    }

    // Each new view goes to the PC app, at most one every [viewGapMs]: a
    // pinch or a slide changes it at every finger move, and each change of
    // zoom makes the PC's encoder start afresh at a new size. The latest
    // waiting is sent, those in between skipped (a StateFlow keeps only its
    // newest value). Without a call, the answer sends the view instead.
    private suspend fun sendViews() {
        mutableView.collect { view ->
            if (call != null) {
                outgoing?.trySend(encodePictureFromPhone(PictureViewRequest(view)))
                delay(viewGapMs)
            }
        }
    }

    /** Shows [view] instead. */
    fun chooseView(view: View) {
        mutableView.value = view
    }

    fun setSoundOn(on: Boolean) {
        mutableSoundOn.value = on
        call?.setSoundOn(on)
    }

    /**
     * A tap ([MouseButton.Left]) or long press ([MouseButton.Right]) at [x],
     * [y] on the picture, as fractions of it: clicks the LG there, by the
     * view shown.
     */
    fun click(
        x: Double,
        y: Double,
        button: MouseButton,
    ) {
        val (lgX, lgY) = aimAt(x, y)
        sendInput(PictureClick(lgX, lgY, button))
    }

    /**
     * A drag in drag mode at [x], [y] on the picture (fractions of it): the
     * LG's left button goes down at its start, follows it, and comes up at
     * its end.
     */
    fun drag(
        stage: DragStage,
        x: Double,
        y: Double,
    ) {
        val (lgX, lgY) = aimAt(x, y)
        sendInput(PictureDrag(stage, lgX, lgY))
    }

    /**
     * The zoom pad's scroll buttons: the wheel turned [notches] (positive is
     * up) where the user last aimed (tapped or dragged) if that's in view,
     * else in the middle of the view, so the scroll is always where the user
     * can see. (Hermit Purple's rule; the PC's cursor can't be asked, since
     * Iris moves it.)
     */
    fun scroll(notches: Int) {
        val view = mutableView.value
        val (x, y) = aim?.takeIf { view.shows(it) } ?: view.middle
        sendInput(PictureScroll(x, y, notches.coerceIn(-MAX_NOTCHES, MAX_NOTCHES)))
    }

    // Where the user last aimed on the LG (fractions), if anywhere yet.
    private var aim: Pair<Double, Double>? = null

    // A point on the picture as a point on the LG, by the view shown, kept
    // as the aim.
    private fun aimAt(
        x: Double,
        y: Double,
    ): Pair<Double, Double> = mutableView.value.onLg(x.coerceIn(0.0, 1.0), y.coerceIn(0.0, 1.0)).also { aim = it }

    /** Types [text] into the program with keyboard focus on the PC. */
    fun type(text: String) {
        if (text.isNotEmpty()) sendInput(PictureText(text))
    }

    /** Presses [key] [times] times on the PC (more than 200 go as several messages). */
    fun pressKey(
        key: PictureKeyName,
        times: Int = 1,
    ) {
        var left = times
        while (left > 0) {
            val now = minOf(left, MAX_PRESSES)
            sendInput(PictureKey(key, now))
            left -= now
        }
    }

    // Clicks and keys go only while a call shows the picture: without one,
    // the user can't see where they'd land.
    private fun sendInput(message: PictureFromPhone) {
        if (call != null) outgoing?.trySend(encodePictureFromPhone(message))
    }

    /** After another viewer took over: take the picture back. */
    fun showHere() {
        showHereRequests.trySend(Unit)
    }

    /** Starts afresh with a new call (e.g. after the decoder setting changed). */
    fun reconnect() {
        connection?.cancel()
    }

    // Whether the picture can be seen: on the page, or floating in
    // picture-in-picture.
    private val seen = MutableStateFlow(true)

    /**
     * Out of sight (the screen off, the floating picture closed, another
     * app over it): the call ends, so the PC app stops capturing and the
     * sound stops, until [resume].
     */
    fun pause() {
        seen.value = false
        connection?.cancel()
    }

    /** In sight again: the picture starts afresh. */
    fun resume() {
        seen.value = true
    }
}
