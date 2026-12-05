package io.github.stevenwright1243.iris.ui.projects

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import io.github.stevenwright1243.iris.data.ActiveThreadKind
import io.github.stevenwright1243.iris.data.CommandAnswer
import io.github.stevenwright1243.iris.data.FullState
import io.github.stevenwright1243.iris.data.LgState
import io.github.stevenwright1243.iris.data.MemoryShortcutOrderStore
import io.github.stevenwright1243.iris.data.MemoryThreadDismissStore
import io.github.stevenwright1243.iris.data.PROTOCOL_VERSION
import io.github.stevenwright1243.iris.data.PcLink
import io.github.stevenwright1243.iris.data.PcLinkState
import io.github.stevenwright1243.iris.data.ProjectState
import io.github.stevenwright1243.iris.data.ShortcutKind
import io.github.stevenwright1243.iris.data.ShortcutOrderStore
import io.github.stevenwright1243.iris.data.ShortcutState
import io.github.stevenwright1243.iris.data.ThreadDismissStore
import io.github.stevenwright1243.iris.data.ThreadNewsKind
import io.github.stevenwright1243.iris.data.ThreadWatch
import io.github.stevenwright1243.iris.data.WebPageOpener
import io.github.stevenwright1243.iris.data.inOrder
import io.github.stevenwright1243.iris.data.isWebAddress
import io.github.stevenwright1243.iris.data.settleThread
import io.github.stevenwright1243.iris.data.shortcut
import io.github.stevenwright1243.iris.data.start
import io.github.stevenwright1243.iris.data.stop
import io.github.stevenwright1243.iris.watch.WarningWatch
import io.github.stevenwright1243.iris.watch.threadSummary
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.onEach
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

// Holds the projects screen's state, surviving screen rotations (a ViewModel
// outlives the screen's composables). It turns the PC link's state and the
// user's taps into what the screen shows; the screen itself only draws it.
class ProjectsViewModel(
    private val pcLink: PcLink,
    // Before `webPages` so the tests' trailing `{ }` still means `webPages`.
    private val warningWatch: WarningWatch = WarningWatch {},
    private val dismissStore: ThreadDismissStore = MemoryThreadDismissStore(),
    private val orderStore: ShortcutOrderStore = MemoryShortcutOrderStore(),
    private val webPages: WebPageOpener,
) : ViewModel() {
    // The keys of the threads swiped away from T3 Code's row, as saved.
    // `stateIn(Eagerly)`: read from the start, so the row has them at once.
    private val dismissed =
        dismissStore.dismissed.stateIn(viewModelScope, SharingStarted.Eagerly, emptySet())

    // The order the user put the shortcut grid in, as saved.
    private val shortcutOrder =
        orderStore.order.stateIn(viewModelScope, SharingStarted.Eagerly, emptyList())

    // What this phone keeps of how the screen looks, as one flow (`combine`
    // takes five at most): the threads swiped away and the grid's order.
    private data class OwnLook(
        val dismissed: Set<String>,
        val shortcutOrder: List<String>,
    )

    private val ownLook = combine(dismissed, shortcutOrder, ::OwnLook)

    // The switches that can warn and were on, by id, as last seen: the
    // background watch is asked for when that changes and isn't empty.
    private var warnersOn = emptySet<String>()

    // Each shortcut's warning as last shown, by id.
    private var warnings = emptyMap<String, String>()

    // A tap (Start or Stop) whose result isn't shown yet: the project's state
    // when tapped, and whether the PC app has answered (its push with the
    // new state can come before or after its answer).
    private data class PendingTap(
        val from: ProjectState?,
        val answered: Boolean = false,
    )

    // The projects tapped whose new state isn't shown yet, by id.
    private val pending = MutableStateFlow(emptyMap<String, PendingTap>())

    // Each project's state as last shown, by id.
    private var shown = emptyMap<String, ProjectState>()

    // The latest full state, shown greyed while the PC is out of reach.
    private var lastKnown: FullState? = null

    private val _message = MutableStateFlow<String?>(null)

    /** A message to show once (why a tap didn't work); null when there's none. */
    val message: StateFlow<String?> = _message.asStateFlow()

    // A tap on a shortcut whose result isn't shown yet: its state when
    // tapped, and whether the PC app has answered.
    private data class ShortcutTap(
        val from: ShortcutState?,
        val answered: Boolean = false,
    )

    // The shortcuts tapped whose new state isn't shown yet, by id.
    private val pendingShortcuts = MutableStateFlow(emptyMap<String, ShortcutTap>())

    // Each shortcut's state as last shown, by id.
    private var shownShortcuts = emptyMap<String, ShortcutState>()

    // The shortcuts' icons fetched (PNG bytes), by `<id>?<tag>`; and those
    // asked for, so each is fetched once.
    private val icons = MutableStateFlow(emptyMap<String, ByteArray>())
    private val iconsAsked = mutableSetOf<String>()

    // Whether the thread watch was on in the full state last shown; false
    // while the PC is out of reach, so the background watch is asked for
    // again once it's back.
    private var threadsOn = false

    private val _closing = MutableStateFlow<ShortcutTile?>(null)

    /** The app shortcut whose Close waits for the user to say yes; null when none does. */
    val closing: StateFlow<ShortcutTile?> = _closing.asStateFlow()

    private val _asking = MutableStateFlow<ShortcutTile?>(null)

    /** The action whose run waits for the user's answer (something's at work); null when none does. */
    val asking: StateFlow<ShortcutTile?> = _asking.asStateFlow()

    // `combine`: a new screen state whenever the PC link's state, the pending
    // taps or the icons change. `stateIn` turns that into a state that
    // starts as `Loading`, and reads the PC link (so keeps the connection
    // open) only while the screen collects it, plus 5 s so a rotation
    // doesn't reconnect.
    // `onEach` notes each new state from the PC link as it passes, first.
    val uiState: StateFlow<ProjectsUiState> =
        combine(pcLink.state.onEach(::noteShown), pending, pendingShortcuts, icons, ownLook, ::uiStateOf)
            .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), ProjectsUiState.Loading)

    /**
     * Puts the shortcut grid in the order [ids] gives (the tiles' ids, as
     * dragged), kept for next time. Ids saved before and not in it (a
     * shortcut the PC doesn't send just now) keep their place after.
     */
    fun moveShortcuts(ids: List<String>) {
        val order = ids + shortcutOrder.value.filterNot { it in ids }
        viewModelScope.launch { orderStore.save(order) }
    }

    /** Takes a thread off T3 Code's row (swiped away) until it does something new. */
    fun dismissThread(key: String) {
        viewModelScope.launch { dismissStore.dismiss(key) }
    }

    /**
     * Settles a thread in T3 Code (the long press's Settle): once T3 Code
     * has, it leaves T3 Code's row as a swipe takes it, and says so; or
     * says why not.
     */
    fun settleThread(thread: ThreadItem) {
        viewModelScope.launch {
            when (val answer = pcLink.settleThread(thread.threadId)) {
                is CommandAnswer.NotDone -> {
                    _message.value = answer.message
                }

                is CommandAnswer.Done -> {
                    dismissStore.dismiss(thread.key)
                    _message.value = SETTLED
                }
            }
        }
    }

    /**
     * Taps a shortcut: a switch turns to the other state (on, when it can't
     * be told), an app opens, or asks first to close ([closing]), an action
     * runs. Nothing while it's busy, or the PC is out of reach.
     */
    fun tapShortcut(shortcutId: String) {
        val tile = (uiState.value as? ProjectsUiState.Projects)?.shortcuts?.find { it.id == shortcutId }
        if (tile == null || !tile.canTap) return
        val doing =
            when (tile.kind) {
                ShortcutKind.Switch -> {
                    if (tile.state == ShortcutState.On) "off" else "on"
                }

                ShortcutKind.App -> {
                    if (tile.state == ShortcutState.On ||
                        tile.state == ShortcutState.Starting
                    ) {
                        null
                    } else {
                        "open"
                    }
                }

                ShortcutKind.Action -> {
                    "run"
                }

                ShortcutKind.Unknown -> {
                    return
                }
            }
        when {
            doing == null -> _closing.value = tile
            tile.askFirst != null -> _asking.value = tile
            else -> sendShortcut(shortcutId, doing)
        }
    }

    /** The user said yes to closing the app [closing] names (or no: [close] false). */
    fun confirmClose(close: Boolean) {
        val tile = _closing.value ?: return
        _closing.value = null
        if (close) sendShortcut(tile.id, "close")
    }

    /** The user's answer about the action [asking] names: now, when idle, or not at all. */
    fun answerAsk(answer: AskAnswer) {
        val tile = _asking.value ?: return
        _asking.value = null
        when (answer) {
            AskAnswer.Now -> sendShortcut(tile.id, "run")
            AskAnswer.WhenIdle -> sendShortcut(tile.id, "runWhenIdle")
            AskAnswer.Cancel -> Unit
        }
    }

    // Sends a tap on a shortcut, marking it pending until its result shows
    // (or the PC app says why not), as `send` does for projects.
    private fun sendShortcut(
        shortcutId: String,
        doing: String,
    ) {
        if (shortcutId in pendingShortcuts.value) return
        val from = shownShortcuts[shortcutId]
        pendingShortcuts.update { it + (shortcutId to ShortcutTap(from)) }
        viewModelScope.launch {
            when (val answer = pcLink.shortcut(shortcutId, doing)) {
                is CommandAnswer.NotDone -> {
                    pendingShortcuts.update { it - shortcutId }
                    _message.value = answer.message
                }

                is CommandAnswer.Done -> {
                    val after =
                        answer.state.shortcuts
                            .find { it.id == shortcutId }
                            ?.state
                    if (after == from || shownShortcuts[shortcutId] != from) {
                        pendingShortcuts.update { it - shortcutId }
                    } else {
                        pendingShortcuts.update { it + (shortcutId to ShortcutTap(from, answered = true)) }
                    }
                }
            }
        }
    }

    // Notes the shortcuts as shown: says what a tap came to once its
    // shortcut stops being busy, drops the marker of each answered tap whose
    // new state shows, and fetches each icon not fetched yet.
    private fun noteShortcuts(state: FullState) {
        val before = shownShortcuts
        shownShortcuts = state.shortcuts.associate { it.id to it.state }
        val warners =
            state.shortcuts
                .filter { it.canWarn && it.state == ShortcutState.On }
                .map { it.id }
                .toSet()
        if (warners != warnersOn && warners.isNotEmpty()) warningWatch.keepWatching(forThreads = false)
        warnersOn = warners
        // A warning that's new since the last state is said once, too.
        val warningsBefore = warnings
        warnings = state.shortcuts.mapNotNull { shortcut -> shortcut.warning?.let { shortcut.id to it } }.toMap()
        state.shortcuts
            .lastOrNull { it.warning != null && warningsBefore[it.id] != it.warning }
            ?.let { _message.value = "${it.name}: ${it.warning}" }
        state.shortcuts
            .lastOrNull { before[it.id] == ShortcutState.Busy && it.state != ShortcutState.Busy && it.outcome != null }
            ?.let { _message.value = it.outcome?.text }
        pendingShortcuts.update { taps ->
            taps.filter { (id, tap) -> !tap.answered || shownShortcuts[id] == tap.from }
        }
        for (shortcut in state.shortcuts) {
            val tag = shortcut.icon ?: continue
            val key = "${shortcut.id}?$tag"
            if (iconsAsked.add(key)) {
                viewModelScope.launch {
                    pcLink.shortcutIcon(shortcut.id, tag)?.let { png -> icons.update { it + (key to png) } }
                        // None to be had: asked again with the next state.
                        ?: iconsAsked.remove(key)
                }
            }
        }
    }

    /** Starts a project: the Start button. A second tap before the result shows does nothing. */
    fun start(projectId: String) = send(projectId) { pcLink.start(projectId) }

    /** Stops a project: the Stop button. A second tap before the result shows does nothing. */
    fun stop(projectId: String) = send(projectId) { pcLink.stop(projectId) }

    /** Opens a project's web page in a new browser tab: the Open button. Says so if there's no browser. */
    fun openWebPage(address: String) {
        if (!webPages.open(address)) {
            _message.value = NO_BROWSER
        }
    }

    // Sends a command for a project, marking it pending until its result
    // shows (or the PC app says why not). `command` is a function that sends
    // it (`suspend`: it may wait on the network).
    private fun send(
        projectId: String,
        command: suspend () -> CommandAnswer,
    ) {
        if (projectId in pending.value) return
        val from = shown[projectId]
        pending.update { it + (projectId to PendingTap(from)) }
        viewModelScope.launch {
            when (val answer = command()) {
                is CommandAnswer.NotDone -> {
                    pending.update { it - projectId }
                    _message.value = answer.message
                }

                is CommandAnswer.Done -> {
                    val after =
                        answer.state.projects
                            .find { it.id == projectId }
                            ?.state
                    // Shown already, or nothing to show: done. Otherwise the
                    // marker stays until the push shows the new state.
                    if (after == from || shown[projectId] != from) {
                        pending.update { it - projectId }
                    } else {
                        pending.update { it + (projectId to PendingTap(from, answered = true)) }
                    }
                }
            }
        }
    }

    // Notes the projects' states as shown, and drops the marker of each
    // answered tap whose new state now shows.
    private fun noteShown(link: PcLinkState) {
        // No PC set, or a fresh connection (perhaps to another PC): the list
        // known may not be this PC's.
        if (link is PcLinkState.NoPcAddress || link is PcLinkState.Connecting) lastKnown = null
        if (link !is PcLinkState.Connected) {
            threadsOn = false
            return
        }
        // The thread watch newly on (turned on in Settings, or the PC back
        // in reach with it on): the background watch is asked for, to tell
        // its news.
        val threads = link.state.threadWatch.on
        if (threads && !threadsOn) warningWatch.keepWatching(forThreads = true)
        threadsOn = threads
        forgetGoneThreads(link.state.threadWatch)
        lastKnown = link.state
        shown = link.state.projects.associate { it.id to it.state }
        pending.update { taps -> taps.filter { (id, tap) -> !tap.answered || shown[id] == tap.from } }
        noteShortcuts(link.state)
    }

    // Forgets the threads swiped away that the PC app no longer sends (one
    // that has moved on, or news too old to list), so the saved list stays
    // short. Only while the watch reads T3 Code: off, or with a problem,
    // the threads sent may not be all there are.
    private fun forgetGoneThreads(watch: ThreadWatch) {
        if (!watch.on || watch.problem != null) return
        val sent = watch.active.map { activeKey(it.threadId, it.what) } + watch.news.map { newsKey(it.id) }
        if (dismissed.value.any { it !in sent }) {
            viewModelScope.launch { dismissStore.keepOnly(sent.toSet()) }
        }
    }

    /** The screen has shown [message]. */
    fun messageShown() {
        _message.value = null
    }

    private fun uiStateOf(
        link: PcLinkState,
        pending: Map<String, PendingTap>,
        pendingShortcuts: Map<String, ShortcutTap>,
        icons: Map<String, ByteArray>,
        look: OwnLook,
    ): ProjectsUiState =
        when (link) {
            PcLinkState.NoPcAddress -> {
                ProjectsUiState.NeedsPcAddress
            }

            PcLinkState.Connecting -> {
                ProjectsUiState.Loading
            }

            is PcLinkState.Connected -> {
                ProjectsUiState.Projects(
                    rowsOf(link.state, pending, live = true),
                    shortcuts = tilesOf(link.state, pendingShortcuts, icons, look.shortcutOrder, live = true),
                    threads = threadsOf(link.state.threadWatch, look.dismissed),
                    hermitPurple = hermitPurpleOf(link.state, icons),
                    ai = link.state.resources?.let(::aiCardOf),
                )
            }

            is PcLinkState.Refused -> {
                ProjectsUiState.Refused(link.message)
            }

            is PcLinkState.VersionMismatch -> {
                ProjectsUiState.VersionMismatch(updatePhone = link.pcVersion > PROTOCOL_VERSION)
            }

            // The last list known, greyed, with since when; or, with none
            // yet, just why. (`?.let`: only when there is one.)
            is PcLinkState.Unreachable -> {
                lastKnown?.let {
                    ProjectsUiState.Projects(
                        rowsOf(it, pending, live = false),
                        offlineSince = link.since,
                        shortcuts = tilesOf(it, pendingShortcuts, icons, look.shortcutOrder, live = false),
                        threads = threadsOf(it.threadWatch, look.dismissed),
                    )
                } ?: ProjectsUiState.Unreachable(link.reason, link.since)
            }
        }

    // The list's rows, in order. While not [live] (the PC out of reach), no
    // button can be tapped.
    private fun rowsOf(
        state: FullState,
        pending: Map<String, PendingTap>,
        live: Boolean,
    ) = state.projects
        .sortedBy { it.order }
        .map {
            val isPending = it.id in pending
            val canTap = live && !isPending
            ProjectRow(
                id = it.id,
                name = it.name,
                state = it.state,
                failure = it.failure,
                canStart = canTap && it.state in STARTABLE,
                canStop = canTap && it.state == ProjectState.Running,
                pending = isPending,
                // Only while it's running and the PC is in reach: there's a
                // page to open. Only a web page's address, whatever the PC
                // app sends.
                webAddress =
                    it.webAddress?.takeIf { address ->
                        live && it.state == ProjectState.Running && isWebAddress(address)
                    },
            )
        }

    // What Hermit Purple's row says of the PC, while it's in reach (out of
    // reach, the row says only that).
    private fun hermitPurpleOf(
        state: FullState,
        icons: Map<String, ByteArray>,
    ): HermitPurpleCard {
        val video = state.nowPlaying?.let { VideoLine("${it.title} · ${it.app}", it.playing) }
        val voice =
            state.discord?.voice?.let {
                val where = if (it.server.isBlank()) it.channel else "${it.channel} (${it.server})"
                if (it.live) "Live in $where" else "In $where"
            }
        val second = listOfNotNull(LG_OFF.takeIf { state.lg == LgState.Off }, voice).joinToString(" · ")
        val discordMic =
            state.discord?.let {
                when {
                    it.deafened == true -> DiscordMic.Deafened
                    it.muted == true -> DiscordMic.Muted
                    it.muted == false -> DiscordMic.Live
                    else -> null
                }
            }
        // The Voice switch is the one on the Picture page.
        val virtualMic =
            state.shortcuts.firstOrNull { it.onPicturePage && it.kind == ShortcutKind.Switch }?.let { voice ->
                VirtualMic(
                    when {
                        voice.state != ShortcutState.On -> VirtualMicState.Off
                        voice.warning != null -> VirtualMicState.Disconnected
                        else -> VirtualMicState.On
                    },
                    voice.icon?.let { tag -> icons["${voice.id}?$tag"] },
                )
            }
        return HermitPurpleCard(video, second.ifEmpty { null }, discordMic, virtualMic)
    }

    // T3 Code's row at the top of the list: that the thread watch is off;
    // how the threads stand while it's on, or, while the PC app can't read
    // them, that it can't (Settings says why: the PC app's own words are
    // too long for here). Its dropdown lists the threads waiting on the
    // user, then those working, then the last few that finished or failed;
    // less those swiped away ([dismissed]), which don't make room for older
    // ones. (The counts still count them.)
    private fun threadsOf(
        watch: ThreadWatch,
        dismissed: Set<String>,
    ): ThreadsCard {
        if (!watch.on) return ThreadsCard(THREADS_OFF, ThreadsCardLook.Off)

        // Only a web page's address is ever opened, whatever the PC app sends.
        fun page(link: String?) = link?.takeIf { isWebAddress(it) }
        val active =
            watch.active.map {
                val kind = if (it.what == ActiveThreadKind.Waiting) ThreadItemKind.Waiting else ThreadItemKind.Working
                ThreadItem(it.threadId, it.title, it.project, kind, page(it.link), activeKey(it.threadId, it.what))
            }
        val listed = active.map { it.threadId }.toSet()
        val recent =
            watch.news
                .filter { it.threadId !in listed }
                .mapNotNull {
                    val kind =
                        when (it.what) {
                            ThreadNewsKind.Finished -> ThreadItemKind.Finished

                            ThreadNewsKind.Failed -> ThreadItemKind.Failed

                            // A waiting thread is listed above; one this
                            // version can't read isn't listed.
                            else -> return@mapNotNull null
                        }
                    ThreadItem(it.threadId, it.title, it.project, kind, page(it.link), newsKey(it.id))
                }.take(MOST_RECENT)
        val shown = (active + recent).filter { it.key !in dismissed }
        return if (watch.problem != null) {
            ThreadsCard(CANT_READ_THREADS, ThreadsCardLook.Problem, shown)
        } else {
            ThreadsCard(threadSummary(watch), ThreadsCardLook.On, shown)
        }
    }

    // What a thread swiped away is kept by: one working or waiting by its id
    // and which (so it comes back when it turns to the other, or stops); one
    // that has stopped by its news's id (so it comes back if it stops again).
    private fun activeKey(
        threadId: String,
        what: ActiveThreadKind,
    ) = "$threadId/${what.name.lowercase()}"

    private fun newsKey(newsId: String) = "news/$newsId"

    // The shortcut grid's tiles, in the PC app's order, less those the
    // Picture page shows (Voice). While not [live], none can be tapped.
    private fun tilesOf(
        state: FullState,
        pending: Map<String, ShortcutTap>,
        icons: Map<String, ByteArray>,
        order: List<String>,
        live: Boolean,
    ) = state.shortcuts.filterNot { it.onPicturePage }.inOrder(order) { it.id }.map {
        val isPending = it.id in pending
        ShortcutTile(
            id = it.id,
            name = it.name,
            kind = it.kind,
            // Busy from the tap, before the PC app says so.
            state = if (isPending) ShortcutState.Busy else it.state,
            canTap = live && !isPending && it.state != ShortcutState.Busy && it.kind != ShortcutKind.Unknown,
            icon = it.icon?.let { tag -> icons["${it.id}?$tag"] },
            failed = it.outcome?.ok == false,
            warning = it.warning,
            askFirst = it.askFirst,
        )
    }

    private companion object {
        // The states Start is offered in.
        val STARTABLE = setOf(ProjectState.Stopped, ProjectState.Failed)

        // Messages written here rather than in strings.xml, like the PC
        // app's messages this screen also shows, since a ViewModel has no
        // access to the app's resources.
        const val NO_BROWSER = "There's no web browser on this phone to open the page in."
        const val CANT_READ_THREADS = "Can't read T3 threads"
        const val THREADS_OFF = "Thread watch off · tap to turn it on"
        const val SETTLED = "Settled in T3 Code"
        const val LG_OFF = "LG off"

        // The most threads that finished or failed the T3 row lists.
        const val MOST_RECENT = 5
    }
}

/** One line of the list. */
data class ProjectRow(
    val id: String,
    val name: String,
    val state: ProjectState,
    /** Why its last start didn't work, when it's failed. */
    val failure: String? = null,
    /** Whether its Start button can be tapped. */
    val canStart: Boolean = false,
    /** Whether its Stop button can be tapped. */
    val canStop: Boolean = false,
    /** Tapped (Start or Stop), and its result not shown yet. */
    val pending: Boolean = false,
    /** The page its Open button opens; null when there's no button (no address, or not running). */
    val webAddress: String? = null,
)

/**
 * What Hermit Purple's row says of the PC: the [video] playing or last
 * played; a [note] (the LG when it's off, and Discord's voice channel); and
 * two icons: Discord's mic, and the virtual mic (Voice). Each is left out
 * when there's nothing to say.
 */
data class HermitPurpleCard(
    val video: VideoLine? = null,
    val note: String? = null,
    val discordMic: DiscordMic? = null,
    val virtualMic: VirtualMic? = null,
)

/** The video on Hermit Purple's row ("Show - 01.mkv · VLC"), and whether it's playing or paused. */
data class VideoLine(
    val text: String,
    val playing: Boolean,
)

/** Discord's mic on the PC: live, muted, or deafened (which mutes too). */
enum class DiscordMic { Live, Muted, Deafened }

/**
 * The virtual mic (the Voice switch: the phone's mic as the PC's, through
 * AudioRelay): on and connected, on but AudioRelay disconnected, or off;
 * with the switch's icon (AudioRelay's logo, a PNG) once fetched.
 */
data class VirtualMic(
    val state: VirtualMicState,
    val icon: ByteArray? = null,
) {
    // A ByteArray compares by identity, so the icon is compared by content.
    override fun equals(other: Any?) = other is VirtualMic && state == other.state && icon.contentEquals(other.icon)

    override fun hashCode() = state.hashCode()
}

enum class VirtualMicState { On, Disconnected, Off }

/** T3 Code's row at the top of the list: how its threads stand, and the threads it opens into. */
data class ThreadsCard(
    /** How the threads stand, in a few words ("2 working · 1 waiting on you"), or why that isn't known. */
    val summary: String,
    val look: ThreadsCardLook,
    /** Waiting on the user, then working, then the last few that finished or failed. */
    val threads: List<ThreadItem> = emptyList(),
)

/** What T3 Code's row says: how the threads stand, that the watch is off, or that they can't be read. */
enum class ThreadsCardLook { On, Off, Problem }

/** One thread in T3 Code's row's dropdown. */
data class ThreadItem(
    val threadId: String,
    val title: String,
    /** Its project's title in T3 Code; blank if T3 Code names none. */
    val project: String,
    val kind: ThreadItemKind,
    /** Its page, which opens it in T3 Code's app; null if it can't be opened. */
    val link: String?,
    /** What it's kept by once swiped away; it stays away until this changes. */
    val key: String = threadId,
)

enum class ThreadItemKind { Waiting, Working, Finished, Failed }

/** What the user answers when an action asks first: go ahead now, when what's at work is done, or not. */
enum class AskAnswer { Now, WhenIdle, Cancel }

/** One tile of the shortcut grid. */
data class ShortcutTile(
    val id: String,
    val name: String,
    val kind: ShortcutKind,
    /** Busy from the tap until the result shows. */
    val state: ShortcutState,
    /** Whether a tap does anything now. */
    val canTap: Boolean = false,
    /** Its icon, a PNG, once fetched; null until then, or if it has none. */
    val icon: ByteArray? = null,
    /** Whether its last tap didn't work (the message said why). */
    val failed: Boolean = false,
    /** What needs the user about it now (a switch that's on); null when nothing does. */
    val warning: String? = null,
    /** What a tap would cut short, asked about first; null when nothing would. */
    val askFirst: String? = null,
) {
    // A ByteArray compares by identity, not content, so Kotlin asks for
    // these to be written out; two tiles are the same if their icons are
    // the same bytes.
    override fun equals(other: Any?) =
        other is ShortcutTile &&
            id == other.id &&
            name == other.name &&
            kind == other.kind &&
            state == other.state &&
            canTap == other.canTap &&
            failed == other.failed &&
            warning == other.warning &&
            askFirst == other.askFirst &&
            icon.contentEquals(other.icon)

    override fun hashCode() = id.hashCode() * 31 + state.hashCode()
}

// What the projects screen can show. `sealed` means these are the only
// kinds, so a `when` over them must handle each (ProjectsScreen.kt does).
sealed interface ProjectsUiState {
    data object Loading : ProjectsUiState

    /** No PC address yet: the screen points to Settings. */
    data object NeedsPcAddress : ProjectsUiState

    data class Projects(
        val projects: List<ProjectRow>,
        /**
         * When the PC went out of reach (milliseconds since 1970), while it
         * is: the list is the last one known, shown greyed. Null while
         * connected.
         */
        val offlineSince: Long? = null,
        /** The shortcut grid, in the PC app's order. */
        val shortcuts: List<ShortcutTile> = emptyList(),
        /** T3 Code's row at the top of the list; null for none. */
        val threads: ThreadsCard? = null,
        /** What Hermit Purple's row says of the PC. */
        val hermitPurple: HermitPurpleCard = HermitPurpleCard(),
        /** The AI row: what the AI stack holds; null while not read. */
        val ai: AiCard? = null,
    ) : ProjectsUiState

    data class Refused(
        val message: String,
    ) : ProjectsUiState

    /** The two halves' versions are too different to talk; which one to update. */
    data class VersionMismatch(
        val updatePhone: Boolean,
    ) : ProjectsUiState

    /** Out of reach since [since] (milliseconds since 1970), with no list known yet. */
    data class Unreachable(
        val reason: String,
        val since: Long,
    ) : ProjectsUiState
}
