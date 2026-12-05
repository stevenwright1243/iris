package io.github.stevenwright1243.iris.ui.picture

import io.github.stevenwright1243.iris.data.CommandAnswer
import io.github.stevenwright1243.iris.data.FullState
import io.github.stevenwright1243.iris.data.PcLink
import io.github.stevenwright1243.iris.data.PcLinkState
import io.github.stevenwright1243.iris.data.Shortcut
import io.github.stevenwright1243.iris.data.ShortcutKind
import io.github.stevenwright1243.iris.data.ShortcutState
import io.github.stevenwright1243.iris.data.shortcut
import io.github.stevenwright1243.iris.watch.WarningWatch
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.onEach
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch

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
    // Whether it was on when tapped, until the PC app's answer or the state
    // shows the change; null when no tap is waiting.
    private val tappedWhenOn = MutableStateFlow<Boolean?>(null)

    // Whether the waiting tap has seen the switch busy: once it stops being
    // busy, the tap is done, changed or not.
    private var sawBusy = false

    // Whether it was on (and can warn) in the state last seen, so the
    // background watch is asked for once each time it comes on.
    private var warnerOn = false

    private val mutableMessage = MutableStateFlow<String?>(null)

    /** Why a tap didn't work, to show once; null when there's nothing to say. */
    val message: StateFlow<String?> = mutableMessage.asStateFlow()

    // `combine`: a new switch whenever the PC link's state or a tap changes.
    // `stateIn`: read the PC link only while the page watches, plus 5 s.
    val state: StateFlow<PageSwitch?> =
        combine(pcLink.state.onEach(::note), tappedWhenOn) { link, tapped ->
            val shortcut = (link as? PcLinkState.Connected)?.state?.let(::onPage) ?: return@combine null
            val on = shortcut.state == ShortcutState.On
            PageSwitch(
                id = shortcut.id,
                name = shortcut.name,
                on = on,
                canTap = tapped == null && shortcut.state != ShortcutState.Busy,
            )
        }.stateIn(scope, SharingStarted.WhileSubscribed(5000), null)

    /** Turns it off when it's on, on when it's off or can't be told. */
    fun tap() {
        val now = state.value ?: return
        if (!now.canTap) return
        tappedWhenOn.value = now.on
        sawBusy = false
        scope.launch {
            when (val answer = pcLink.shortcut(now.id, if (now.on) "off" else "on")) {
                is CommandAnswer.NotDone -> {
                    tappedWhenOn.value = null
                    mutableMessage.value = answer.message
                }

                // The answer shows it busy (then the full states say when
                // it's done), or as it is: then there was nothing to do.
                is CommandAnswer.Done -> {
                    settle(answer.state, answered = true)
                }
            }
        }
    }

    fun messageShown() {
        mutableMessage.value = null
    }

    // Each full state as it comes: asks for the background watch when the
    // switch comes on and can warn, and ends a tap whose change shows.
    private fun note(link: PcLinkState) {
        val state = (link as? PcLinkState.Connected)?.state ?: return
        val shortcut = onPage(state)
        val on = shortcut?.state == ShortcutState.On
        if (shortcut != null && shortcut.canWarn && on && !warnerOn) warningWatch.keepWatching(forThreads = false)
        warnerOn = shortcut != null && shortcut.canWarn && on
        settle(state)
    }

    // Ends the waiting tap once [state] shows it done: no longer busy, and
    // changed, or busy since the tap (it ran; why not, if it failed, is
    // its outcome), or the PC app's [answered] with it not busy.
    private fun settle(
        state: FullState,
        answered: Boolean = false,
    ) {
        val tapped = tappedWhenOn.value ?: return
        val shortcut = onPage(state) ?: return
        if (shortcut.state == ShortcutState.Busy) {
            sawBusy = true
            return
        }
        if (sawBusy || answered || (shortcut.state == ShortcutState.On) != tapped) {
            tappedWhenOn.value = null
            if (sawBusy && shortcut.outcome?.ok == false) mutableMessage.value = shortcut.outcome.text
        }
    }

    // The first switch the PC app puts on the Picture page (there's room for one).
    private fun onPage(state: FullState): Shortcut? =
        state.shortcuts.firstOrNull {
            it.onPicturePage &&
                it.kind == ShortcutKind.Switch
        }
}
