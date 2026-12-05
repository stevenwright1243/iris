package io.github.stevenwright1243.iris.ui.shortcuts

import io.github.stevenwright1243.iris.data.CommandAnswer
import io.github.stevenwright1243.iris.data.FullState
import io.github.stevenwright1243.iris.data.PcLink
import io.github.stevenwright1243.iris.data.ShortcutKind
import io.github.stevenwright1243.iris.data.ShortcutState
import io.github.stevenwright1243.iris.data.shortcut
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

/**
 * A tap on a shortcut whose result isn't shown yet: its state when tapped,
 * and whether the PC app has answered (its push with the new state can come
 * before or after its answer). [sawBusy] only matters with
 * [ShortcutTaps]' `endsWhenBusyEnds`.
 */
data class ShortcutTap(
    val from: ShortcutState?,
    val answered: Boolean = false,
    val sawBusy: Boolean = false,
)

/**
 * Everything about tapping a shortcut, for the shortcut grid and the zoom
 * pad's Voice switch alike: what a tap does (a switch goes to the other
 * state; an app opens, or asks first to close it; an action runs, or asks
 * first), the taps whose result isn't shown yet, the two questions
 * ([closing], [asking]), and what a tap came to.
 *
 * Not a ViewModel: its owner (a ViewModel or `PageShortcut`) gives it the
 * PC link, a [scope] to send in, and [say], which shows the user a message
 * (a lambda: a piece of code passed in like a value). The owner also hands
 * it each full state as it comes, through [note].
 *
 * [endsWhenBusyEnds] is the one way the zoom pad's Voice switch differs from
 * the grid. The grid keeps a tap pending until the changed state shows, and
 * says any outcome once a shortcut stops being busy. With it on, a tap that
 * saw its shortcut busy (in the PC app's answer, or in a pushed state) is
 * done as soon as it isn't busy, changed or not, and only a failed outcome
 * is said; the pad's old tests rely on both, since there the answer shows it
 * busy and the next push shows it unchanged.
 */
class ShortcutTaps(
    private val pcLink: PcLink,
    private val scope: CoroutineScope,
    private val say: (String) -> Unit,
    private val endsWhenBusyEnds: Boolean = false,
) {
    private val taps = MutableStateFlow(emptyMap<String, ShortcutTap>())

    /** The shortcuts tapped whose new state isn't shown yet, by id (callers ask `id in pending`). */
    val pending: StateFlow<Map<String, ShortcutTap>> = taps.asStateFlow()

    // Each shortcut's state as last shown, by id.
    private var shown = emptyMap<String, ShortcutState>()

    private val mutableClosing = MutableStateFlow<ShortcutTile?>(null)

    /** The app shortcut whose Close waits for the user to say yes; null when none does. */
    val closing: StateFlow<ShortcutTile?> = mutableClosing.asStateFlow()

    private val mutableAsking = MutableStateFlow<ShortcutTile?>(null)

    /** The action whose run waits for the user's answer (something's at work); null when none does. */
    val asking: StateFlow<ShortcutTile?> = mutableAsking.asStateFlow()

    /**
     * Taps a shortcut: a switch turns to the other state (on, when it can't
     * be told), an app opens, or asks first to close ([closing]), an action
     * runs, or asks first when it has something it would cut short
     * ([asking]). Nothing while it can't be tapped (busy, or the PC is out
     * of reach), or when its kind isn't one this version knows.
     */
    fun tap(tile: ShortcutTile) {
        if (!tile.canTap) return
        val doing =
            when (tile.kind) {
                ShortcutKind.Switch -> {
                    if (tile.state == ShortcutState.On) "off" else "on"
                }

                ShortcutKind.App -> {
                    // On or still starting: a tap would close it, so asks first.
                    if (tile.state == ShortcutState.On || tile.state == ShortcutState.Starting) null else "open"
                }

                ShortcutKind.Action -> {
                    "run"
                }

                ShortcutKind.Unknown -> {
                    return
                }
            }
        when {
            doing == null -> mutableClosing.value = tile
            tile.askFirst != null -> mutableAsking.value = tile
            else -> send(tile.id, doing)
        }
    }

    /** The user said yes to closing the app [closing] names (or no: [close] false). */
    fun confirmClose(close: Boolean) {
        val tile = mutableClosing.value ?: return
        mutableClosing.value = null
        if (close) send(tile.id, "close")
    }

    /** The user's answer about the action [asking] names: now, when idle, or not at all. */
    fun answerAsk(answer: AskAnswer) {
        val tile = mutableAsking.value ?: return
        mutableAsking.value = null
        when (answer) {
            AskAnswer.Now -> send(tile.id, "run")
            AskAnswer.WhenIdle -> send(tile.id, "runWhenIdle")
            AskAnswer.Cancel -> Unit
        }
    }

    // Sends a tap, marking it pending until its result shows (or the PC app
    // says why not).
    private fun send(
        shortcutId: String,
        doing: String,
    ) {
        if (shortcutId in taps.value) return
        val from = shown[shortcutId]
        taps.update { it + (shortcutId to ShortcutTap(from)) }
        scope.launch {
            when (val answer = pcLink.shortcut(shortcutId, doing)) {
                is CommandAnswer.NotDone -> {
                    taps.update { it - shortcutId }
                    say(answer.message)
                }

                is CommandAnswer.Done -> {
                    val after =
                        answer.state.shortcuts
                            .find { it.id == shortcutId }
                            ?.state
                    taps.update { current ->
                        // `?: return@update current`: the tap is gone already
                        // (it ended on a pushed state); nothing to mark.
                        val tap = current[shortcutId] ?: return@update current
                        if (after == from || shown[shortcutId] != from) {
                            // Shown already, or nothing to show: done.
                            current - shortcutId
                        } else {
                            val busy = endsWhenBusyEnds && after == ShortcutState.Busy
                            current + (shortcutId to tap.copy(answered = true, sawBusy = tap.sawBusy || busy))
                        }
                    }
                }
            }
        }
    }

    /**
     * Notes each full state as it comes: remembers each shortcut's state as
     * shown, says what a tap came to once its shortcut stops being busy, and
     * drops the taps whose result now shows.
     */
    fun note(state: FullState) {
        val before = shown
        shown = state.shortcuts.associate { it.id to it.state }
        val waiting = taps.value
        state.shortcuts
            .lastOrNull {
                val wasBusy =
                    if (endsWhenBusyEnds) waiting[it.id]?.sawBusy == true else before[it.id] == ShortcutState.Busy
                wasBusy && it.state != ShortcutState.Busy && it.outcome != null &&
                    (!endsWhenBusyEnds || it.outcome.ok == false)
            }?.outcome
            ?.text
            ?.let(say)
        taps.update { current ->
            current
                .filter { (id, tap) ->
                    val now = shown[id]
                    val busyEnded = endsWhenBusyEnds && tap.sawBusy && now != ShortcutState.Busy
                    !busyEnded && (!tap.answered || now == tap.from)
                }.mapValues { (id, tap) ->
                    if (endsWhenBusyEnds && shown[id] == ShortcutState.Busy) tap.copy(sawBusy = true) else tap
                }
        }
    }
}
