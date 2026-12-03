package io.github.stevenwright1243.iris.watch

import io.github.stevenwright1243.iris.data.Shortcut
import io.github.stevenwright1243.iris.data.ShortcutKind
import io.github.stevenwright1243.iris.data.ShortcutState
import org.junit.Assert.assertEquals
import org.junit.Test

class WarningAlertsTest {
    private fun voice(
        state: ShortcutState = ShortcutState.On,
        warning: String? = null,
    ) = Shortcut("voice", "Voice", ShortcutKind.Switch, state, canWarn = true, warning = warning)

    private val dropped = voice(warning = "AudioRelay is disconnected.")

    @Test
    fun `tells once a warning has held long enough, and only once`() {
        val alerts = WarningAlerts(holdMs = 15_000)
        assertEquals(AlertChanges(watching = true), alerts.update(listOf(dropped), now = 0))
        assertEquals(AlertChanges(watching = true), alerts.update(listOf(dropped), now = 14_999))
        assertEquals(
            AlertChanges(alert = listOf(dropped), watching = true),
            alerts.update(listOf(dropped), now = 15_000),
        )
        assertEquals(AlertChanges(watching = true), alerts.update(listOf(dropped), now = 60_000))
    }

    @Test
    fun `says nothing about a warning that goes away in time`() {
        val alerts = WarningAlerts(holdMs = 15_000)
        alerts.update(listOf(dropped), now = 0)
        assertEquals(AlertChanges(watching = true), alerts.update(listOf(voice()), now = 8_000))
        // Back again: it must hold for the whole time again.
        alerts.update(listOf(dropped), now = 10_000)
        assertEquals(AlertChanges(watching = true), alerts.update(listOf(dropped), now = 20_000))
        assertEquals(
            AlertChanges(alert = listOf(dropped), watching = true),
            alerts.update(listOf(dropped), now = 25_000),
        )
    }

    @Test
    fun `takes back what it said once the warning goes, or the switch is turned off`() {
        val alerts = WarningAlerts(holdMs = 0)
        alerts.update(listOf(dropped), now = 0)
        assertEquals(AlertChanges(takeBack = listOf("voice"), watching = true), alerts.update(listOf(voice()), now = 1))
        alerts.update(listOf(dropped), now = 2)
        assertEquals(
            AlertChanges(takeBack = listOf("voice"), watching = false),
            alerts.update(listOf(voice(ShortcutState.Off)), now = 3),
        )
    }

    @Test
    fun `watches only switches that can warn, while they're on`() {
        val alerts = WarningAlerts(holdMs = 0)
        val autopilot = Shortcut("autopilot", "Autopilot", ShortcutKind.Switch, ShortcutState.On, warning = "Ignored")
        assertEquals(
            AlertChanges(watching = false),
            alerts.update(listOf(autopilot, voice(ShortcutState.Busy)), now = 0),
        )
    }
}
