package io.github.stevenwright1243.iris.watch

import io.github.stevenwright1243.iris.data.Shortcut
import io.github.stevenwright1243.iris.data.ShortcutState

// Decides, from the shortcuts the PC app sends, when to tell the user that
// one needs them: a switch that's on and warning (Voice, with the phone's
// AudioRelay disconnected a while). Kept apart from Android so it can be
// tested on a made-up clock; the background watch (WarningWatchService.kt)
// posts and takes back the notifications it says.

/**
 * How long a warning must hold, as the phone sees it, before the user is
 * told: one already up when the phone comes back in reach (AudioRelay
 * reconnects by itself about 8 s after the signal does) is taken back
 * before then.
 */
const val WARNING_HOLD_MS = 15_000L

/** What to do after a look at the shortcuts. */
data class AlertChanges(
    /** Tell the user about these (each once, until its warning goes away). */
    val alert: List<Shortcut> = emptyList(),
    /** Take back what was said about these, by id: their warning has gone. */
    val takeBack: List<String> = emptyList(),
    /** Whether any switch that can warn is on: false means nothing to watch. */
    val watching: Boolean = false,
)

class WarningAlerts(
    private val holdMs: Long = WARNING_HOLD_MS,
) {
    // When each warning was first seen, by shortcut id.
    private val firstSeen = mutableMapOf<String, Long>()

    // The shortcuts the user has been told about, by id.
    private val told = mutableSetOf<String>()

    /** Looks at the shortcuts as they are at [now] (milliseconds). */
    fun update(
        shortcuts: List<Shortcut>,
        now: Long,
    ): AlertChanges {
        val watched = shortcuts.filter { it.canWarn && it.state == ShortcutState.On }
        val warning = watched.filter { it.warning != null }
        val warningIds = warning.map { it.id }.toSet()
        // Warnings gone (or their switch off): forget them, and take back
        // what was said.
        firstSeen.keys.retainAll(warningIds)
        val takeBack = told.filter { it !in warningIds }
        told.removeAll(takeBack.toSet())
        // `getOrPut`: the time it was first seen, noting now if it's new.
        val alert =
            warning.filter {
                val since = firstSeen.getOrPut(it.id) { now }
                now - since >= holdMs && told.add(it.id)
            }
        return AlertChanges(alert, takeBack, watching = watched.isNotEmpty())
    }
}
