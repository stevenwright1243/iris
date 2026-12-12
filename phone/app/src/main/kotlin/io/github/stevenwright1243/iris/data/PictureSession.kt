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
import kotlinx.coroutines.flow.combine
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

    /**
     * Sends the phone's mic to the PC ([on]), or stops ([on] false), on the
     * stream the PC's offer has for it, with no new offer. Nothing in a
     * call whose offer has none.
     */
    fun setMic(on: Boolean) {}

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
 * both ways, and keeps the [view] shown (which the page cuts from the
 * whole LG). A lost PC is tried again after [retryMs]; a viewer replaced
 * by another stays off until [showHere].
 */
class PictureSession(
    private val pcAddress: Flow<String?>,
    private val transport: PictureTransport,
    private val calls: PictureCalls,
    private val retryMs: Long = 1000,
    private val statsMs: Long = 1000,
) : PictureTouchActions,
    KeysBarActions,
    PanelRowActions,
    VlcPanelActions,
    CrunchyrollActions,
    ExplorerFolderActions,
    DiscordMenuActions,
    QbittorrentMenuActions {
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

    // The zoom pad's mic button: whether it's on, and whether the PC says
    // the mic is arriving (its `senderStats`).
    private val mutableMicOn = MutableStateFlow(false)
    val micOn: StateFlow<Boolean> = mutableMicOn.asStateFlow()
    private val mutableMicArriving = MutableStateFlow(false)
    val micArriving: StateFlow<Boolean> = mutableMicArriving.asStateFlow()

    /**
     * The mic button: the phone's mic sent to the PC on the picture's call,
     * and the PC told to make it Windows' mic ([on]), or both stopped.
     * Turned off by itself when the picture's run ends.
     */
    fun setMic(on: Boolean) {
        if (on == mutableMicOn.value) return
        mutableMicOn.value = on
        if (!on) mutableMicArriving.value = false
        call?.setMic(on)
        sendControl(PictureMic(on))
        // Kept going only for the mic while out of sight (`pause`).
        if (!on && !seen.value) connection?.cancel()
    }

    // The quadrants' apps and the programs open on the PC, as the PC app
    // last said (null until asked).
    private val mutableQuadrantChoices = MutableStateFlow<QuadrantChoices?>(null)
    val quadrantChoices: StateFlow<QuadrantChoices?> = mutableQuadrantChoices.asStateFlow()

    /**
     * A quadrant button: shows that quarter of the LG (File Explorer's at
     * its own view: [quadrantView]), and has the PC app bring the
     * quadrant's app forward into it (any notice comes back). If the app is
     * full screen, the PC app says so, and [showFullScreenApp] shows it all.
     */
    fun bringQuadrantApp(quadrant: Quadrant) {
        mutableBounds.value = View.quarter(right = quadrant.right, bottom = quadrant.bottom)
        chooseView(quadrantView(quadrant, mutableQuadrantChoices.value))
        sendControl(PictureQuadrantApp(quadrant))
    }

    // The app [quadrant]'s button brought forward fills the LG: the whole
    // LG (the user's ask, 2026-12-09). Not if the user has gone to another
    // quadrant or the whole LG since, as the bounds tell.
    private fun showFullScreenApp(quadrant: Quadrant) {
        if (mutableBounds.value.same(View.quarter(right = quadrant.right, bottom = quadrant.bottom))) {
            mutableBounds.value = View.WHOLE
            chooseView(View.WHOLE)
        }
    }

    // Where the zoom pad keeps the view (the user's ask, 2026-12-03): the
    // quadrant a quadrant button picked, so an arrow or a zoom never
    // overshoots into another app; the whole LG after the whole-LG and
    // Fill buttons (the app then fills the LG).
    private val mutableBounds = MutableStateFlow(View.WHOLE)
    val bounds: StateFlow<View> = mutableBounds.asStateFlow()

    /**
     * The whole-LG button: shows the whole LG, and the PC app gives the
     * front-most app on it focus, so the media buttons act on it.
     */
    fun showWholeLg() {
        mutableBounds.value = View.WHOLE
        chooseView(View.WHOLE)
        sendControl(PictureFocusLgFront)
    }

    /**
     * The zoom pad's Fill button: the whole LG, with the program in focus
     * maximized on it, or (a tap later) full screen, or out of full screen.
     */
    fun fill() {
        mutableBounds.value = View.WHOLE
        chooseView(View.WHOLE)
        sendControl(PictureFill)
    }

    /** Place all: the whole LG, so the apps are seen landing in their quadrants. */
    fun placeAll() {
        mutableBounds.value = View.WHOLE
        chooseView(View.WHOLE)
        sendControl(PicturePlaceAll)
    }

    /** Asks the PC app for [quadrantChoices] afresh. */
    fun askQuadrantChoices() = sendControl(PictureAskQuadrantChoices)

    /** Picks [quadrant]'s app: an open program's [exe], or null for none. */
    fun setQuadrantApp(
        quadrant: Quadrant,
        exe: String?,
    ) = sendControl(PictureSetQuadrantApp(quadrant, exe))

    // The panel's other rows, as the PC app last said (null until it has).
    private val mutableWebAddresses = MutableStateFlow<List<WebAddress>?>(null)
    val webAddresses: StateFlow<List<WebAddress>?> = mutableWebAddresses.asStateFlow()
    private val mutableProtonVpn = MutableStateFlow<PictureProtonVpn?>(null)
    val protonVpn: StateFlow<PictureProtonVpn?> = mutableProtonVpn.asStateFlow()
    private val mutableWatchHistory = MutableStateFlow<List<WatchedVideo>?>(null)
    val watchHistory: StateFlow<List<WatchedVideo>?> = mutableWatchHistory.asStateFlow()

    /**
     * Opens [address] in Chrome on the PC (saved first as [name] if [save]);
     * if Chrome is a quadrant's app, that quadrant is brought forward and
     * shown, as Hermit Purple did.
     */
    override fun openWebAddress(
        address: String,
        save: Boolean,
        name: String,
    ) {
        sendControl(PictureOpenWebAddress(address, save, name))
        quadrantOf("chrome.exe")?.let { bringQuadrantApp(it) }
    }

    // The quadrant whose app is the program [file] (e.g. `chrome.exe`), if any.
    private fun quadrantOf(file: String) =
        Quadrant.entries.firstOrNull { quadrant ->
            mutableQuadrantChoices.value
                ?.quadrants
                ?.get(quadrant)
                ?.exe
                ?.substringAfterLast('\\')
                .equals(file, ignoreCase = true)
        }

    override fun removeWebAddress(id: String) = sendControl(PictureRemoveWebAddress(id))

    /** Starts or quits Proton VPN; [protonVpn] says how it stands once done. */
    override fun protonVpn(what: ProtonVpnDo) {
        mutableProtonVpn.value = null
        sendControl(PictureProtonVpnDo(what))
    }

    override fun playWatched(file: String) = sendControl(PicturePlayWatched(file))

    // The VLC panel: VLC's state, the video library and a title's videos,
    // as the PC app last said (null until it has).
    private val mutableVlc = MutableStateFlow<PictureVlc?>(null)
    val vlc: StateFlow<PictureVlc?> = mutableVlc.asStateFlow()
    private val mutableLibrary = MutableStateFlow<PictureVideoLibrary?>(null)
    val library: StateFlow<PictureVideoLibrary?> = mutableLibrary.asStateFlow()
    private val mutableTitleVideos = MutableStateFlow<PictureTitleVideos?>(null)
    val titleVideos: StateFlow<PictureTitleVideos?> = mutableTitleVideos.asStateFlow()

    override fun askVlc() = sendControl(PictureAskVlc)

    override fun vlcButton(button: VlcButton) = sendControl(PictureVlcButton(button))

    override fun vlcTrack(
        kind: TrackKind,
        id: Int,
    ) = sendControl(PictureVlcTrack(kind, id))

    override fun askLibrary() = sendControl(PictureAskLibrary)

    override fun askTitle(path: String) {
        mutableTitleVideos.value = null
        sendControl(PictureAskTitle(path))
    }

    override fun playFromLibrary(file: String) = sendControl(PicturePlayFromLibrary(file))

    // The app button: the app in focus on the PC (told live once connected),
    // and File Explorer's menu of folder shortcuts.
    private val mutableFocusedApp = MutableStateFlow(PictureFocusedApp())
    val focusedApp: StateFlow<PictureFocusedApp> = mutableFocusedApp.asStateFlow()
    private val mutableAppLogos = MutableStateFlow(AppLogos())
    val appLogos: StateFlow<AppLogos> = mutableAppLogos.asStateFlow()
    private val mutableExplorerFolders = MutableStateFlow<PictureExplorerFolders?>(null)
    val explorerFolders: StateFlow<PictureExplorerFolders?> = mutableExplorerFolders.asStateFlow()

    override fun askExplorerFolders() = sendControl(PictureAskExplorerFolders)

    /** Adds [folder] (picked on the phone), or the folder File Explorer in focus shows (null). */
    override fun addExplorerFolder(folder: String?) = sendControl(PictureAddExplorerFolder(folder))

    override fun removeExplorerFolder(folder: String) = sendControl(PictureRemoveExplorerFolder(folder))

    override fun openExplorerFolder(folder: String) = sendControl(PictureOpenExplorerFolder(folder))

    override fun playExplorerSelection() = sendControl(PicturePlayExplorerSelection)

    // Discord's menu and Chrome's graphics acceleration switch.
    private val mutableDiscordVoice = MutableStateFlow<PictureDiscordVoice?>(null)
    val discordVoice: StateFlow<PictureDiscordVoice?> = mutableDiscordVoice.asStateFlow()
    private val mutableChromeGpu = MutableStateFlow<PictureChromeGpu?>(null)
    val chromeGpu: StateFlow<PictureChromeGpu?> = mutableChromeGpu.asStateFlow()

    override fun askDiscord() = sendControl(PictureAskDiscord)

    override fun discord(action: DiscordAction) = sendControl(PictureDiscord(action))

    // Discord's call, as the PC app last said (null until it has).
    private val mutableDiscordCall = MutableStateFlow<PictureDiscordCall?>(null)
    val discordCall: StateFlow<PictureDiscordCall?> = mutableDiscordCall.asStateFlow()

    override fun askDiscordCall(approve: Boolean) = sendControl(PictureAskDiscordCall(approve))

    override fun setDiscordPerson(
        id: String,
        volume: Int?,
        muted: Boolean?,
    ) = sendControl(PictureSetDiscordPerson(id, volume, muted))

    // The streams in it, the same way.
    private val mutableDiscordStreams = MutableStateFlow<PictureDiscordStreams?>(null)
    val discordStreams: StateFlow<PictureDiscordStreams?> = mutableDiscordStreams.asStateFlow()

    override fun askDiscordStreams(show: Boolean) = sendControl(PictureAskDiscordStreams(show))

    // The voice channels of the last servers joined, as the PC app last said
    // (null until it has).
    private val mutableDiscordServers = MutableStateFlow<PictureDiscordServers?>(null)
    val discordServers: StateFlow<PictureDiscordServers?> = mutableDiscordServers.asStateFlow()

    override fun askDiscordServers() = sendControl(PictureAskDiscordServers)

    override fun joinDiscordServer(link: String) = sendControl(PictureDiscordJoin(link))

    // What showed before a stream was watched: the bounds and the view.
    private var beforeStreams: Pair<View, View>? = null

    /**
     * Streams watched fill the LG, so the whole of it shows; closing the
     * last one brings back what showed before.
     */
    override fun discordStreams(
        action: DiscordStreamsAction,
        ids: List<String>,
    ) {
        when (action) {
            DiscordStreamsAction.Watch -> {
                // `?:`: only if nothing is kept from an earlier one.
                beforeStreams = beforeStreams ?: (mutableBounds.value to mutableView.value)
                mutableBounds.value = View.WHOLE
                chooseView(View.WHOLE)
            }

            DiscordStreamsAction.Close -> {
                val others =
                    discordStreams.value
                        ?.streams
                        .orEmpty()
                        .any { it.watching && it.id !in ids }
                if (!others) {
                    beforeStreams?.let { (bounds, view) ->
                        mutableBounds.value = bounds
                        chooseView(view)
                    }
                    beforeStreams = null
                }
            }
        }
        sendControl(PictureDiscordStreamsDo(action, ids))
    }

    override fun setDiscordStream(
        id: String,
        volume: Int,
    ) = sendControl(PictureSetDiscordStream(id, volume))

    override fun askChromeGpu() = sendControl(PictureAskChromeGpu)

    override fun setChromeGpu(on: Boolean) = sendControl(PictureSetChromeGpu(on))

    // Crunchyroll's dubs and subtitles, as the PC app last said. Asking
    // again forgets them (null until it answers): the episode may have
    // changed since.
    private val mutableCrunchyroll = MutableStateFlow<PictureCrunchyroll?>(null)
    val crunchyroll: StateFlow<PictureCrunchyroll?> = mutableCrunchyroll.asStateFlow()

    override fun askCrunchyroll() {
        mutableCrunchyroll.value = null
        sendControl(PictureAskCrunchyroll)
    }

    override fun crunchyrollTrack(
        kind: TrackKind,
        name: String,
    ) = sendControl(PictureCrunchyrollTrack(kind, name))

    // qBittorrent's menu, as the PC app last said (null until it has).
    private val mutableQbittorrent = MutableStateFlow<PictureQbittorrent?>(null)
    val qbittorrent: StateFlow<PictureQbittorrent?> = mutableQbittorrent.asStateFlow()

    /** qBittorrent's state, and Proton VPN's (its row tops the menu). */
    override fun askQbittorrent(torrentsOnly: Boolean) = sendControl(PictureAskQbittorrent(torrentsOnly))

    /**
     * A qBittorrent menu button. The latest download's folder also shows
     * File Explorer's quadrant (the user's ask, 2026-12-12; the picture
     * stayed on qBittorrent's before), the PC app bringing File Explorer
     * forward there: its whole quarter, not File Explorer's own closer view,
     * since a single file is shown selected, often at the bottom of the list.
     */
    override fun qbittorrent(action: QbittorrentAction) {
        sendControl(PictureQbittorrentDo(action))
        val explorer = quadrantOf("explorer.exe")
        if (action == QbittorrentAction.OpenLatest && explorer != null) {
            val quarter = View.quarter(right = explorer.right, bottom = explorer.bottom)
            mutableBounds.value = quarter
            chooseView(quarter)
        }
    }

    // The controls for the LG's apps go whenever the PC app is connected,
    // picture or not: the PC app answers what they did in words.
    private fun sendControl(message: PictureFromPhone) {
        outgoing?.trySend(encodePictureFromPhone(message))
    }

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
            val host = withPort(address.trim())
            // `try ... finally`: the call ends however the run does,
            // including the page closing (which cancels it).
            try {
                while (isActive) {
                    mutableState.value = PictureState.Connecting
                    // Paused (out of sight): nothing until it's seen again,
                    // or while the mic is on.
                    combine(seen, mutableMicOn) { inSight, mic -> inSight || mic }.first { it }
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
                // The PC app puts Windows' devices back as the viewer goes.
                mutableMicOn.value = false
            }
        }

    // One opening of `/picture`, until it ends: how it ended, or null when
    // `reconnect` cut it short. (`supervisorScope`: its failing doesn't fail
    // the whole run, only this opening.)
    private suspend fun follow(host: String): PictureState? {
        val out = Channel<String>(Channel.UNLIMITED)
        outgoing = out
        // The PC app lets go of every modifier for a new viewer.
        mutableModifiers.value = PictureModifiers()
        // And tells the app in focus, once asked: first thing, so the app
        // button follows it.
        out.trySend(encodePictureFromPhone(PictureWatchFocusedApp))
        // And the quadrants' apps, so File Explorer's quadrant button goes
        // to its own view from the first tap.
        out.trySend(encodePictureFromPhone(PictureAskQuadrantChoices))
        // And, just opened, whether the app on the LG is full screen.
        if (viewOnOpening != null) out.trySend(encodePictureFromPhone(PictureAskLgFullScreen))
        // The PC app switched Windows' mic back when the last opening
        // ended: on again, if the button is.
        if (mutableMicOn.value) out.trySend(encodePictureFromPhone(PictureMic(true)))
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
                mutableMicArriving.value = mutableMicOn.value && message.mic
            }

            is PictureLg -> {
                mutableLgMode.value =
                    LgMode.entries.firstOrNull { it.width == message.width && it.height == message.height }
            }

            is QuadrantChoices -> {
                mutableQuadrantChoices.value = message
            }

            is PictureQuadrantFullScreen -> {
                showFullScreenApp(message.quadrant)
            }

            is PictureLgFullScreen -> {
                showOnOpening(message.fullScreen)
            }

            is PictureNotice -> {
                mutableNotice.value = message.message
            }

            is PictureModifiers -> {
                mutableModifiers.value = message
            }

            is PictureFocusedWindow -> {
                centreOnFocused(message.middle)
            }

            is PictureFocusedApp -> {
                mutableFocusedApp.value = message
            }

            is PictureExplorerFolders -> {
                mutableExplorerFolders.value = message
            }

            is PictureAppIcons -> {
                mutableAppLogos.value = message.icons
            }

            is PictureDiscordVoice -> {
                mutableDiscordVoice.value = message
            }

            is PictureDiscordCall -> {
                mutableDiscordCall.value = message
            }

            is PictureDiscordStreams -> {
                mutableDiscordStreams.value = message
            }

            is PictureDiscordServers -> {
                mutableDiscordServers.value = message
            }

            is PictureChromeGpu -> {
                mutableChromeGpu.value = message
            }

            is PictureCrunchyroll -> {
                mutableCrunchyroll.value = message
            }

            is PictureQbittorrent -> {
                mutableQbittorrent.value = message
            }

            is PictureWebAddresses -> {
                mutableWebAddresses.value = message.addresses
            }

            is PictureProtonVpn -> {
                mutableProtonVpn.value = message
            }

            is PictureWatchHistory -> {
                mutableWatchHistory.value = message.videos
            }

            is PictureVlc -> {
                mutableVlc.value = message
            }

            is PictureVlcVolume -> {
                mutableVlc.value = mutableVlc.value?.copy(volume = message.volume)
            }

            is PictureVideoLibrary -> {
                mutableLibrary.value = message
            }

            is PictureTitleVideos -> {
                mutableTitleVideos.value = message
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
    // (the phone's own answer must ask, the picture trial found). Its
    // candidates go out as WebRTC finds them.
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
        fresh.setMic(mutableMicOn.value)
        out.send(encodePictureFromPhone(PictureAnswer(sdp)))
        mutableState.value = PictureState.Showing()
    }

    private fun endCall() {
        call?.close()
        call = null
        senderStats = null
        mutableMicArriving.value = false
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

    /**
     * Shows [view] instead. The PC app sends the whole LG and the page shows
     * this part of it, so a new view needs nothing from the PC: it shows at
     * once.
     */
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
    override fun click(
        x: Double,
        y: Double,
        button: MouseButton,
    ) {
        val (lgX, lgY) = aimAt(x, y)
        sendInput(PictureClick(lgX, lgY, button))
    }

    /** One finger sliding the picture by [byX], [byY]: the view moves by its rules (View.kt). */
    override fun pan(
        byX: Double,
        byY: Double,
    ) = chooseView(mutableView.value.pan(byX, byY))

    // Hermit Purple's pinch: the slide moves the view, then the spread
    // zooms it around the fingers.
    override fun pinch(
        factor: Double,
        atX: Double,
        atY: Double,
        byX: Double,
        byY: Double,
    ) = chooseView(mutableView.value.pan(byX, byY).zoomAround(factor, atX, atY))

    /**
     * Hover mode's tap at [x], [y] on the picture (fractions of it): the PC's
     * cursor moves to that point on the LG, with no click.
     */
    fun hover(
        x: Double,
        y: Double,
    ) {
        val (lgX, lgY) = aimAt(x, y)
        sendInput(PictureHover(lgX, lgY))
    }

    // The view the middle button last centred on the window in focus, while
    // it still shows: a second press then shows the whole LG.
    private var centred: View? = null

    /**
     * The zoom pad's middle button (the user's ask, 2026-12-03): the first
     * press centres the view, at its zoom, on the window in focus on the PC
     * (asked of the PC app); a second, with the view unchanged since, shows
     * the whole LG.
     */
    fun centreOrWhole() {
        if (centred?.same(mutableView.value) == true) {
            centred = null
            chooseView(mutableBounds.value)
        } else {
            sendControl(PictureAskFocusedWindow)
        }
    }

    // The PC app's answer: the view centred on the window (inside the zoom
    // pad's bounds), or the bounds when there's none there or centring
    // would change nothing.
    private fun centreOnFocused(middle: LgPoint?) {
        val now = mutableView.value
        val bounds = mutableBounds.value
        val next = middle?.let { now.centredOn(it.x to it.y).within(bounds) }
        if (next == null || next.same(now)) {
            centred = null
            chooseView(bounds)
        } else {
            centred = next
            chooseView(next)
        }
    }

    /** Hover mode turned off: the PC's cursor goes to the middle of its other monitor. */
    fun parkCursor() = sendControl(PictureParkCursor)

    /**
     * A drag in drag mode at [x], [y] on the picture (fractions of it): the
     * LG's left button goes down at its start, follows it, and comes up at
     * its end.
     */
    override fun drag(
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

    /** One press of [key] (the keys bar's). */
    override fun pressKey(key: PictureKeyName) = pressKey(key, 1)

    /** Presses [key] [times] times on the PC (more than 200 go as several messages). */
    fun pressKey(
        key: PictureKeyName,
        times: Int,
    ) {
        var left = times
        while (left > 0) {
            val now = minOf(left, MAX_PRESSES)
            sendInput(PictureKey(key, now))
            left -= now
        }
    }

    // The sticky modifiers' states, as the PC app last said (all off at first).
    private val mutableModifiers = MutableStateFlow(PictureModifiers())
    val modifiers: StateFlow<PictureModifiers> = mutableModifiers.asStateFlow()

    /** Holds [modifier] down on the PC, or lets it go (the click-mode button). */
    fun holdModifier(
        modifier: ModifierName,
        held: Boolean,
    ) = sendControl(PictureHoldModifier(modifier, held))

    /** A tap on a sticky modifier: once, locked on a quick second tap, or off. */
    override fun tapModifier(modifier: ModifierName) = sendInput(PictureModifier(modifier))

    /** A shortcut (Copy, Paste, the shortcuts menu's), with the modifiers that are on. */
    override fun pressShortcut(shortcut: ShortcutName) = sendInput(PictureShortcut(shortcut))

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
     * sound stops, until [resume]. Not while the mic is on: the call goes
     * on (the phone locked mid-talk), and ends when the mic goes off.
     */
    fun pause() {
        seen.value = false
        if (!mutableMicOn.value) connection?.cancel()
    }

    /**
     * In sight (again): the picture starts afresh, showing the whole LG if
     * the app on it is full screen (the user's ask, 2026-12-09).
     */
    fun resume() {
        if (seen.value) return
        viewOnOpening = mutableView.value
        seen.value = true
        // For a call the mic kept going; otherwise it's asked as it opens.
        sendControl(PictureAskLgFullScreen)
    }

    // The view as the picture came into sight, until the PC app has said
    // whether the app on the LG is full screen. (Not asked after a lost
    // connection, which leaves the view as the user has it.)
    private var viewOnOpening: View? = null

    // The PC app's answer: the whole LG for a full-screen app, unless the
    // user has already moved the view.
    private fun showOnOpening(fullScreen: Boolean) {
        if (fullScreen && viewOnOpening?.same(mutableView.value) == true) {
            mutableBounds.value = View.WHOLE
            chooseView(View.WHOLE)
        }
        viewOnOpening = null
    }
}
