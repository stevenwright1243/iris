package io.github.stevenwright1243.iris.ui.picture

import io.github.stevenwright1243.iris.data.FullState
import io.github.stevenwright1243.iris.data.PcLink
import io.github.stevenwright1243.iris.data.PcLinkState
import io.github.stevenwright1243.iris.data.Shortcut
import io.github.stevenwright1243.iris.data.ShortcutKind
import io.github.stevenwright1243.iris.data.ShortcutState
import io.github.stevenwright1243.iris.ui.shortcuts.ShortcutTaps
import io.github.stevenwright1243.iris.ui.shortcuts.ShortcutTile
import io.github.stevenwright1243.iris.watch.WarningWatch
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.onEach
import kotlinx.coroutines.flow.stateIn

/** The Picture page's shortcut switch as the zoom pad shows it: lit while [on]; greyed unless [canTap]. */
data class PageSwitch(
    val id: String,
    val name: String,
    val on: Boolean,
    val canTap: Boolean,
)

/**
 * The shortcut switch the PC app puts on the Picture page (`onPicturePage`:
 * Voice), in the zoom pad under the LG's resolution button. [state] follows
 * the PC link while it's watched (none while the PC is out of reach); [tap]
 * turns it on or off, greyed from the tap until the change shows, and says
 * in [message] why not when the PC app refuses. Turning on a switch that can
 * warn asks for the background watch, as the shortcut grid does, since the
 * grid's screen isn't watching the PC while this page is open.
 */
class PageShortcut(
    private val pcLink: PcLink,
    private val warningWatch: WarningWatch,
    private val scope: CoroutineScope,
) {
    private val mutableMessage = MutableStateFlow<String?>(null)

    /** Why a tap didn't work, to show once; null when there's nothing to say. */
    val message: StateFlow<String?> = mutableMessage.asStateFlow()

    // What a tap does and which taps are pending are the shortcut grid's
    // (`ShortcutTaps`). `endsWhenBusyEnds` is this switch's one difference:
    // its tap is done as soon as the switch stops being busy, and only a
    // failed outcome is said.
    private val taps = ShortcutTaps(pcLink, scope, { mutableMessage.value = it }, endsWhenBusyEnds = true)

    // Whether it was on (and can warn) in the state last seen, so the
    // background watch is asked for once each time it comes on.
    private var warnerOn = false

    // `combine`: a new switch whenever the PC link's state or a tap changes.
    // `stateIn`: read the PC link only while the page watches, plus 5 s.
    val state: StateFlow<PageSwitch?> =
        combine(pcLink.state.onEach(::note), taps.pending) { link, pending ->
            // `?.let(::onPage)`: only when connected, and the state has one.
            val shortcut = (link as? PcLinkState.Connected)?.state?.let(::onPage) ?: return@combine null
            PageSwitch(
                id = shortcut.id,
                name = shortcut.name,
                on = shortcut.state == ShortcutState.On,
                canTap = shortcut.id !in pending && shortcut.state != ShortcutState.Busy,
            )
        }.stateIn(scope, SharingStarted.WhileSubscribed(5000), null)

    /** Turns it off when it's on, on when it's off or can't be told. */
    fun tap() {
        val now = state.value ?: return
        // A switch with no question to ask first: the pad has no place for one.
        taps.tap(ShortcutTile(now.id, now.name, ShortcutKind.Switch, stateOf(now), canTap = now.canTap))
    }

    // The switch's state as the tap sees it: on, or off (a state that can't
    // be told turns on, as off does).
    private fun stateOf(now: PageSwitch) = if (now.on) ShortcutState.On else ShortcutState.Off

    fun messageShown() {
        mutableMessage.value = null
    }

    // Each full state as it comes: asks for the background watch when the
    // switch comes on and can warn, and lets the taps end one whose change shows.
    private fun note(link: PcLinkState) {
        val state = (link as? PcLinkState.Connected)?.state ?: return
        val shortcut = onPage(state)
        val on = shortcut?.state == ShortcutState.On
        if (shortcut != null && shortcut.canWarn && on && !warnerOn) warningWatch.keepWatching(forThreads = false)
        warnerOn = shortcut != null && shortcut.canWarn && on
        taps.note(state)
    }

    // The first switch the PC app puts on the Picture page (there's room for one).
    private fun onPage(state: FullState): Shortcut? =
        state.shortcuts.firstOrNull {
            it.onPicturePage &&
                it.kind == ShortcutKind.Switch
        }
}
