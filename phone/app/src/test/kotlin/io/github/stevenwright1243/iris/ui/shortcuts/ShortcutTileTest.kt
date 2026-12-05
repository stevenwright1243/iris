package io.github.stevenwright1243.iris.ui.shortcuts

import io.github.stevenwright1243.iris.R
import io.github.stevenwright1243.iris.data.ShortcutKind
import io.github.stevenwright1243.iris.data.ShortcutState
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

// What a shortcut's tile shows: its word under the name, its badge in the
// corner, whether it is lit, and whether it spins. The expected values below
// are written out by hand from what the grid drew before this logic moved
// out of the composables (read from `stateWord`, `Badge` and
// `ShortcutTileView`), so a change in what a tile says fails here. They are
// never worked out by the code under test.
class ShortcutTileTest {
    // The five states, in the order every row below lists them.
    private val states =
        listOf(
            ShortcutState.On,
            ShortcutState.Off,
            ShortcutState.Busy,
            ShortcutState.Starting,
            ShortcutState.Unknown,
        )

    private fun tile(
        kind: ShortcutKind,
        state: ShortcutState,
        failed: Boolean = false,
        warning: String? = null,
    ) = ShortcutTile("id", "Name", kind, state, failed = failed, warning = warning)

    // Each kind's expected words, one per state in [states] order.
    // Nothing wrong: a switch says on or off, an app running or closed, an
    // action "Tap to run"; a state that can't be told says so for any kind,
    // and busy and starting come first.
    private val plainWords =
        mapOf(
            ShortcutKind.Switch to
                listOf(
                    R.string.shortcut_on,
                    R.string.shortcut_off,
                    R.string.shortcut_busy,
                    R.string.shortcut_starting,
                    R.string.shortcut_unknown,
                ),
            ShortcutKind.App to
                listOf(
                    R.string.shortcut_running,
                    R.string.shortcut_closed,
                    R.string.shortcut_busy,
                    R.string.shortcut_starting,
                    R.string.shortcut_unknown,
                ),
            ShortcutKind.Action to
                listOf(
                    R.string.shortcut_ready,
                    R.string.shortcut_ready,
                    R.string.shortcut_busy,
                    R.string.shortcut_starting,
                    R.string.shortcut_unknown,
                ),
            ShortcutKind.Unknown to
                listOf(
                    R.string.shortcut_on,
                    R.string.shortcut_off,
                    R.string.shortcut_busy,
                    R.string.shortcut_starting,
                    R.string.shortcut_unknown,
                ),
        )

    // After a tap that didn't work: only an action says so in its word (it
    // has no state to say); the others keep saying their state, and the
    // badge says the rest. An action's "didn't work" comes before "can't
    // tell", but after busy and starting.
    private val failedWords =
        plainWords +
            mapOf(
                ShortcutKind.Action to
                    listOf(
                        R.string.shortcut_didnt_work,
                        R.string.shortcut_didnt_work,
                        R.string.shortcut_busy,
                        R.string.shortcut_starting,
                        R.string.shortcut_didnt_work,
                    ),
            )

    // With a warning, any kind says "Needs you", except while busy or starting.
    private val warningWords =
        ShortcutKind.entries.associateWith {
            listOf(
                R.string.shortcut_needs_you,
                R.string.shortcut_needs_you,
                R.string.shortcut_busy,
                R.string.shortcut_starting,
                R.string.shortcut_needs_you,
            )
        }

    // The badges, the same for every kind, one per state in [states] order:
    // a check while on, a question mark when it can't be told, none while off,
    // busy or starting.
    private val plainBadges =
        listOf(TileBadge.On, null, null, null, TileBadge.CantTell)

    // Failed or warning: an exclamation mark, except while busy or starting.
    private val alarmBadges =
        listOf(TileBadge.NeedsAttention, TileBadge.NeedsAttention, null, null, TileBadge.NeedsAttention)

    @Test
    fun `says each kind's word for each state when nothing is wrong`() {
        for ((kind, words) in plainWords) {
            states.forEachIndexed { i, state ->
                assertEquals("$kind $state", words[i], tile(kind, state).word)
            }
        }
    }

    @Test
    fun `says an action didn't work after a failed tap, and the other kinds still say their state`() {
        for ((kind, words) in failedWords) {
            states.forEachIndexed { i, state ->
                assertEquals("$kind $state failed", words[i], tile(kind, state, failed = true).word)
            }
        }
    }

    @Test
    fun `says Needs you for a warning, whatever the kind, unless busy or starting`() {
        for ((kind, words) in warningWords) {
            states.forEachIndexed { i, state ->
                assertEquals("$kind $state warning", words[i], tile(kind, state, warning = "AudioRelay").word)
            }
        }
    }

    @Test
    fun `puts a warning before a failed tap in the word`() {
        val both = tile(ShortcutKind.Action, ShortcutState.Off, failed = true, warning = "Look")
        assertEquals(R.string.shortcut_needs_you, both.word)
        assertEquals(TileBadge.NeedsAttention, both.badge)
    }

    @Test
    fun `badges on for a check, can't tell for a question mark, and none otherwise`() {
        for (kind in ShortcutKind.entries) {
            states.forEachIndexed { i, state ->
                assertEquals("$kind $state", plainBadges[i], tile(kind, state).badge)
            }
        }
    }

    @Test
    fun `badges a failed tap or a warning as needing attention, unless busy or starting`() {
        for (kind in ShortcutKind.entries) {
            states.forEachIndexed { i, state ->
                assertEquals("$kind $state failed", alarmBadges[i], tile(kind, state, failed = true).badge)
                assertEquals("$kind $state warning", alarmBadges[i], tile(kind, state, warning = "x").badge)
            }
        }
    }

    @Test
    fun `is lit only while on, and spins only while busy or starting`() {
        assertEquals(
            listOf(true, false, false, false, false),
            states.map { tile(ShortcutKind.Switch, it).lit },
        )
        assertEquals(
            listOf(false, false, true, true, false),
            states.map { tile(ShortcutKind.Switch, it).spinning },
        )
    }

    @Test
    fun `writes the word in the warning colour for a warning or a failed action only`() {
        assertTrue(tile(ShortcutKind.Switch, ShortcutState.On, warning = "x").wordIsAlarm)
        assertTrue(tile(ShortcutKind.Action, ShortcutState.Off, failed = true).wordIsAlarm)
        assertFalse(tile(ShortcutKind.App, ShortcutState.Off, failed = true).wordIsAlarm)
        assertFalse(tile(ShortcutKind.Switch, ShortcutState.On).wordIsAlarm)
    }
}
