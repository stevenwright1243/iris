package io.github.stevenwright1243.iris.ui.projects

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import io.github.stevenwright1243.iris.data.ARTEMIS_PACKAGE
import io.github.stevenwright1243.iris.data.ArtemisHandOff
import io.github.stevenwright1243.iris.data.ArtemisLauncher
import io.github.stevenwright1243.iris.data.CommandAnswer
import io.github.stevenwright1243.iris.data.FullState
import io.github.stevenwright1243.iris.data.PROTOCOL_VERSION
import io.github.stevenwright1243.iris.data.PcLink
import io.github.stevenwright1243.iris.data.PcLinkState
import io.github.stevenwright1243.iris.data.ProjectState
import io.github.stevenwright1243.iris.data.ShortcutKind
import io.github.stevenwright1243.iris.data.ShortcutState
import io.github.stevenwright1243.iris.data.ThreadWatch
import io.github.stevenwright1243.iris.data.WebPageOpener
import io.github.stevenwright1243.iris.data.isWebAddress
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
    private val artemis: ArtemisLauncher,
    // Before `webPages` so the tests' trailing `{ }` still means `webPages`.
    private val warningWatch: WarningWatch = WarningWatch {},
    private val webPages: WebPageOpener,
) : ViewModel() {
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

    // What Open Artemis needs, from the latest full state.
    private var handOff: ArtemisHandOff? = null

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

    // What the T3 threads switch was last turned to, until the PC app's new
    // state shows it; null when no tap is waiting.
    private val pendingThreads = MutableStateFlow<Boolean?>(null)

    // Whether the thread watch was on in the full state last shown; false
    // while the PC is out of reach, so the background watch is asked for
    // again once it's back.
    private var threadsOn = false

    private val _closing = MutableStateFlow<ShortcutTile?>(null)

    /** The app shortcut whose Close waits for the user to say yes; null when none does. */
    val closing: StateFlow<ShortcutTile?> = _closing.asStateFlow()

    // `combine`: a new screen state whenever the PC link's state, the pending
    // taps or the icons change. `stateIn` turns that into a state that
    // starts as `Loading`, and reads the PC link (so keeps the connection
    // open) only while the screen collects it, plus 5 s so a rotation
    // doesn't reconnect.
    // `onEach` notes each new state from the PC link as it passes, first.
    val uiState: StateFlow<ProjectsUiState> =
        combine(pcLink.state.onEach(::noteShown), pending, pendingShortcuts, icons, pendingThreads, ::uiStateOf)
            .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), ProjectsUiState.Loading)

    /**
     * Turns the PC app's thread watch on or off: the T3 threads switch. It
     * shows as asked at once; a second tap before the PC app's new state
     * shows does nothing.
     */
    fun setThreadWatch(on: Boolean) {
        if (pendingThreads.value != null) return
        pendingThreads.value = on
        viewModelScope.launch {
            when (val answer = pcLink.setThreadWatch(on)) {
                is CommandAnswer.NotDone -> {
                    pendingThreads.value = null
                    _message.value = answer.message
                }

                // Shown already: done. Otherwise the marker stays until
                // the PC app's push shows it (`noteShown`).
                is CommandAnswer.Done -> {
                    if (threadsOn == on) pendingThreads.value = null
                }
            }
        }
    }

    /** Says why the thread watch can't be turned on ([text]: Android refused notifications). */
    fun notificationsRefused(text: String) {
        _message.value = text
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
                ShortcutKind.Switch -> if (tile.state == ShortcutState.On) "off" else "on"
                ShortcutKind.App -> if (tile.state == ShortcutState.On) null else "open"
                ShortcutKind.Action -> "run"
                ShortcutKind.Unknown -> return
            }
        if (doing == null) {
            _closing.value = tile
        } else {
            sendShortcut(shortcutId, doing)
        }
    }

    /** The user said yes to closing the app [closing] names (or no: [close] false). */
    fun confirmClose(close: Boolean) {
        val tile = _closing.value ?: return
        _closing.value = null
        if (close) sendShortcut(tile.id, "close")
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

    /**
     * Opens Artemis straight into the PC's desktop: the Open Artemis button.
     * Says why not when the PC app couldn't read what it needs, or Artemis
     * isn't installed.
     */
    fun openArtemis() {
        val hostUuid = handOff?.hostUuid
        val desktopUuid = handOff?.desktopUuid
        if (hostUuid == null || desktopUuid == null) {
            // `?:` gives the right-hand side when the left is null.
            _message.value = handOff?.problem ?: NO_HAND_OFF
        } else if (!artemis.open(hostUuid, desktopUuid)) {
            _message.value = NO_ARTEMIS
        }
    }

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
            // A tap on the T3 threads switch can't be waited on any longer.
            threadsOn = false
            pendingThreads.value = null
            return
        }
        // The thread watch newly on (or the PC back in reach with it on):
        // the background watch is asked for, to tell its news.
        val threads = link.state.threadWatch.on
        if (threads && !threadsOn) warningWatch.keepWatching(forThreads = true)
        threadsOn = threads
        if (pendingThreads.value == threads) pendingThreads.value = null
        lastKnown = link.state
        shown = link.state.projects.associate { it.id to it.state }
        handOff = link.state.artemis
        pending.update { taps -> taps.filter { (id, tap) -> !tap.answered || shown[id] == tap.from } }
        noteShortcuts(link.state)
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
        pendingThreads: Boolean?,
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
                    shortcuts = tilesOf(link.state, pendingShortcuts, icons, live = true),
                    threads = threadsOf(link.state.threadWatch, pendingThreads, live = true),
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
                        shortcuts = tilesOf(it, pendingShortcuts, icons, live = false),
                        threads = threadsOf(it.threadWatch, pendingThreads, live = false),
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

    // The T3 threads row: on as the PC app says, or as just asked while a
    // tap waits ([asked]); how the threads stand only once the PC app says
    // it's on. While not [live], or while a tap waits, it can't be tapped.
    private fun threadsOf(
        watch: ThreadWatch,
        asked: Boolean?,
        live: Boolean,
    ) = ThreadsRow(
        // `?:` gives the right-hand side when no tap is waiting.
        on = asked ?: watch.on,
        summary = if (watch.on) threadSummary(watch) else null,
        problem = watch.problem,
        canTap = live && asked == null,
    )

    // The shortcut grid's tiles, in the PC app's order. While not [live],
    // none can be tapped.
    private fun tilesOf(
        state: FullState,
        pending: Map<String, ShortcutTap>,
        icons: Map<String, ByteArray>,
        live: Boolean,
    ) = state.shortcuts.map {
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
        )
    }

    private companion object {
        // The states Start is offered in.
        val STARTABLE = setOf(ProjectState.Stopped, ProjectState.Failed)

        // Open Artemis's messages. Written here rather than in strings.xml,
        // like the PC app's messages this screen also shows, since a
        // ViewModel has no access to the app's resources.
        const val NO_HAND_OFF =
            "The PC app didn't send what Open Artemis needs. It may be older than this phone app: update it."
        const val NO_ARTEMIS =
            "Artemis isn't installed on this phone ($ARTEMIS_PACKAGE). Install it to see the PC's screen."
        const val NO_BROWSER = "There's no web browser on this phone to open the page in."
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

/** The T3 threads row: the thread watch's switch, and how the threads stand. */
data class ThreadsRow(
    /** Whether the switch shows on. */
    val on: Boolean = false,
    /** How the threads stand, in a few words ("2 working"), while the watch is on; null while off. */
    val summary: String? = null,
    /** Why the PC app can't read T3 Code's threads, in its words; null when it can. */
    val problem: String? = null,
    /** Whether a tap does anything now. */
    val canTap: Boolean = false,
)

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
        /** The T3 threads row. */
        val threads: ThreadsRow = ThreadsRow(),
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
