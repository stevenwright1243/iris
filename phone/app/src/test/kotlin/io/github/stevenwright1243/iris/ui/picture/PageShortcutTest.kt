package io.github.stevenwright1243.iris.ui.picture

import io.github.stevenwright1243.iris.data.CommandAnswer
import io.github.stevenwright1243.iris.data.ContractExamples
import io.github.stevenwright1243.iris.data.FullState
import io.github.stevenwright1243.iris.data.PcLinkState
import io.github.stevenwright1243.iris.data.ShortcutOutcome
import io.github.stevenwright1243.iris.data.ShortcutState
import io.github.stevenwright1243.iris.ui.projects.FakePcLink
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.launch
import kotlinx.coroutines.plus
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

@OptIn(ExperimentalCoroutinesApi::class)
class PageShortcutTest {
    private val link = FakePcLink()
    private var watchAsked = 0

    // The warning example: Voice (on the Picture page, on, can warn) and
    // Quiet (in the grid).
    private val example = ContractExamples.message("full-state-warning.json") as FullState

    // The example with Voice in [state] (and its [outcome]).
    private fun voice(
        state: ShortcutState,
        outcome: ShortcutOutcome? = null,
    ) = example.copy(
        shortcuts = example.shortcuts.map { if (it.id == "voice") it.copy(state = state, outcome = outcome) else it },
    )

    // A page shortcut watched, as the page watches it.
    private fun TestScope.watched(): PageShortcut {
        val dispatcher = UnconfinedTestDispatcher(testScheduler)
        val shortcut = PageShortcut(link, { watchAsked++ }, backgroundScope + dispatcher)
        backgroundScope.launch(dispatcher) { shortcut.state.collect {} }
        return shortcut
    }

    @Test
    fun `shows the switch the PC app puts on the Picture page, and none while out of reach`() =
        runTest {
            val shortcut = watched()
            assertNull(shortcut.state.value)
            link.state.value = PcLinkState.Connected(example)
            assertEquals(PageSwitch("voice", "Voice", on = true, canTap = true), shortcut.state.value)
            link.state.value = PcLinkState.Connecting
            assertNull(shortcut.state.value)
            // A full state with no shortcut for the page: none.
            link.state.value = PcLinkState.Connected(example.copy(shortcuts = example.shortcuts.drop(1)))
            assertNull(shortcut.state.value)
        }

    @Test
    fun `turns it off when on, greyed until the change shows`() =
        runTest {
            val shortcut = watched()
            link.state.value = PcLinkState.Connected(example)
            shortcut.tap()
            assertEquals(listOf("voice off"), link.tapped)
            assertEquals(false, shortcut.state.value?.canTap)
            link.answer(CommandAnswer.Done(voice(ShortcutState.Busy)))
            link.state.value = PcLinkState.Connected(voice(ShortcutState.Busy))
            assertEquals(false, shortcut.state.value?.canTap)
            link.state.value = PcLinkState.Connected(voice(ShortcutState.Off))
            assertEquals(PageSwitch("voice", "Voice", on = false, canTap = true), shortcut.state.value)
            // Off: the next tap turns it on.
            shortcut.tap()
            assertEquals(listOf("voice off", "voice on"), link.tapped)
        }

    @Test
    fun `says why when the PC app refuses, and can be tapped again`() =
        runTest {
            val shortcut = watched()
            link.state.value = PcLinkState.Connected(example)
            shortcut.tap()
            link.answer(CommandAnswer.NotDone("No such shortcut"))
            assertEquals("No such shortcut", shortcut.message.value)
            assertEquals(true, shortcut.state.value?.canTap)
            shortcut.messageShown()
            assertNull(shortcut.message.value)
        }

    @Test
    fun `ends the tap when it was busy and came back unchanged, saying why`() =
        runTest {
            val shortcut = watched()
            link.state.value = PcLinkState.Connected(voice(ShortcutState.Off))
            shortcut.tap()
            link.answer(CommandAnswer.Done(voice(ShortcutState.Busy)))
            link.state.value =
                PcLinkState.Connected(voice(ShortcutState.Off, ShortcutOutcome(false, "voice.ps1 failed")))
            assertEquals(true, shortcut.state.value?.canTap)
            assertEquals("voice.ps1 failed", shortcut.message.value)
        }

    @Test
    fun `asks for the background watch each time it comes on`() =
        runTest {
            watched()
            link.state.value = PcLinkState.Connected(voice(ShortcutState.Off))
            assertEquals(0, watchAsked)
            link.state.value = PcLinkState.Connected(example)
            assertEquals(1, watchAsked)
            // Still on: not asked again.
            link.state.value = PcLinkState.Connected(voice(ShortcutState.On))
            assertEquals(1, watchAsked)
            link.state.value = PcLinkState.Connected(voice(ShortcutState.Off))
            link.state.value = PcLinkState.Connected(example)
            assertEquals(2, watchAsked)
        }
}
