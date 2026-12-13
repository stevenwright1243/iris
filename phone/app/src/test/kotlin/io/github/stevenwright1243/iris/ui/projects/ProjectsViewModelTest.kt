package io.github.stevenwright1243.iris.ui.projects

import io.github.stevenwright1243.iris.data.ActiveThread
import io.github.stevenwright1243.iris.data.ActiveThreadKind
import io.github.stevenwright1243.iris.data.CloseAppCommand
import io.github.stevenwright1243.iris.data.CommandAnswer
import io.github.stevenwright1243.iris.data.ContractExamples
import io.github.stevenwright1243.iris.data.DiscordInfo
import io.github.stevenwright1243.iris.data.FakePcLink
import io.github.stevenwright1243.iris.data.FullState
import io.github.stevenwright1243.iris.data.LgState
import io.github.stevenwright1243.iris.data.ListingAnswer
import io.github.stevenwright1243.iris.data.MemoryShortcutOrderStore
import io.github.stevenwright1243.iris.data.MemoryThreadDismissStore
import io.github.stevenwright1243.iris.data.NowPlaying
import io.github.stevenwright1243.iris.data.OneTabCommand
import io.github.stevenwright1243.iris.data.PROTOCOL_VERSION
import io.github.stevenwright1243.iris.data.PcCommand
import io.github.stevenwright1243.iris.data.PcError
import io.github.stevenwright1243.iris.data.PcLink
import io.github.stevenwright1243.iris.data.PcLinkState
import io.github.stevenwright1243.iris.data.ProjectState
import io.github.stevenwright1243.iris.data.ScanAnswer
import io.github.stevenwright1243.iris.data.Shortcut
import io.github.stevenwright1243.iris.data.ShortcutKind
import io.github.stevenwright1243.iris.data.ShortcutOutcome
import io.github.stevenwright1243.iris.data.ShortcutState
import io.github.stevenwright1243.iris.data.ThreadNews
import io.github.stevenwright1243.iris.data.ThreadNewsKind
import io.github.stevenwright1243.iris.ui.shortcuts.AskAnswer
import io.github.stevenwright1243.iris.ui.shortcuts.ShortcutTile
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Before
import org.junit.Test
import java.time.Instant

// Seam 3: the projects screen's state holder, driven by a fake PC link that
// plays back the contract's examples. `viewModelScope` runs on Android's
// main thread, which a plain JVM test doesn't have, so each test swaps in a
// test dispatcher for it.
@OptIn(ExperimentalCoroutinesApi::class)
class ProjectsViewModelTest {
    private val link = FakePcLink()

    @Before
    fun useTestMainDispatcher() = Dispatchers.setMain(UnconfinedTestDispatcher())

    @After
    fun restoreMainDispatcher() = Dispatchers.resetMain()

    // A view model whose state is being watched, as the screen watches it
    // (it reads the PC link only while something does).
    // The web pages asked to open, in order.
    private val opened = mutableListOf<String>()

    // Whether a browser answers, for the Open button's tests.
    private var hasBrowser = true

    private fun TestScope.watchedViewModel(): ProjectsViewModel {
        val viewModel =
            ProjectsViewModel(link) { address ->
                opened += address
                hasBrowser
            }
        backgroundScope.launch(UnconfinedTestDispatcher(testScheduler)) { viewModel.uiState.collect {} }
        return viewModel
    }

    @Test
    fun `is loading while the PC link connects`() =
        runTest {
            val viewModel = watchedViewModel()
            assertEquals(ProjectsUiState.Loading, viewModel.uiState.value)
        }

    @Test
    fun `lists the projects by name, in order`() =
        runTest {
            val viewModel = watchedViewModel()
            val state = ContractExamples.message("full-state.json") as FullState
            // Sent out of order: the list follows `order`, not the message.
            link.state.value = PcLinkState.Connected(state.copy(projects = state.projects.reversed()))
            assertEquals(
                listOf("mobile novels", "Hermit Purple"),
                (viewModel.uiState.value as ProjectsUiState.Projects).projects.map { it.name },
            )
        }

    @Test
    fun `puts a guest page on a row of its own, out of the list, with its page while running`() =
        runTest {
            val viewModel = watchedViewModel()
            val state = ContractExamples.message("full-state-guest-page.json") as FullState
            link.state.value = PcLinkState.Connected(state)
            val shown = viewModel.uiState.value as ProjectsUiState.Projects
            assertEquals(listOf("Hermit Purple"), shown.projects.map { it.name })
            assertEquals(listOf("mobile novels"), shown.guests.map { it.name })
            assertEquals("http://hyte:4880/", shown.guests.single().webAddress)
            assertEquals(true, shown.guests.single().canStop)
            // Out of reach: still its own row, with nothing to tap or open.
            link.state.value = PcLinkState.Unreachable("timed out", 0L)
            val offline = viewModel.uiState.value as ProjectsUiState.Projects
            assertEquals(listOf("mobile novels"), offline.guests.map { it.name })
            assertEquals(null, offline.guests.single().webAddress)
            assertEquals(false, offline.guests.single().canStop)
        }

    @Test
    fun `follows each new full state`() =
        runTest {
            val viewModel = watchedViewModel()
            val state = ContractExamples.message("full-state.json") as FullState
            link.state.value = PcLinkState.Connected(state)
            link.state.value = PcLinkState.Connected(state.copy(projects = state.projects.drop(1)))
            assertEquals(
                listOf("Hermit Purple"),
                (viewModel.uiState.value as ProjectsUiState.Projects).projects.map { it.name },
            )
        }

    @Test
    fun `shows whether each project is running, and follows it when it changes`() =
        runTest {
            val viewModel = watchedViewModel()
            val state = ContractExamples.message("full-state.json") as FullState

            fun shown() =
                (viewModel.uiState.value as ProjectsUiState.Projects).projects.associate { it.name to it.state }

            link.state.value = PcLinkState.Connected(state)
            assertEquals(
                mapOf("mobile novels" to ProjectState.Running, "Hermit Purple" to ProjectState.Stopped),
                shown(),
            )
            // Hermit Purple started on the PC, mobile novels closed there.
            link.state.value =
                PcLinkState.Connected(
                    state.copy(
                        projects =
                            state.projects.map {
                                it.copy(
                                    state =
                                        if (it.state == ProjectState.Running) {
                                            ProjectState.Stopped
                                        } else {
                                            ProjectState.Running
                                        },
                                )
                            },
                    ),
                )
            assertEquals(
                mapOf("mobile novels" to ProjectState.Stopped, "Hermit Purple" to ProjectState.Running),
                shown(),
            )
        }

    @Test
    fun `offers Open only for a running project with a web address, while the PC is in reach`() =
        runTest {
            val viewModel = watchedViewModel()
            val state = ContractExamples.message("full-state.json") as FullState

            fun addresses() =
                (viewModel.uiState.value as ProjectsUiState.Projects).projects.associate { it.name to it.webAddress }

            // mobile novels runs and has one; Hermit Purple has none.
            link.state.value = PcLinkState.Connected(state)
            assertEquals(mapOf("mobile novels" to "http://100.112.64.125:5173/", "Hermit Purple" to null), addresses())

            // Stopped: nothing to open.
            link.state.value =
                PcLinkState.Connected(
                    state.copy(projects = state.projects.map { it.copy(state = ProjectState.Stopped) }),
                )
            assertEquals(null, addresses()["mobile novels"])

            // Running again, but the PC out of reach.
            link.state.value = PcLinkState.Connected(state)
            link.state.value = PcLinkState.Unreachable("timeout", SINCE)
            assertEquals(null, addresses()["mobile novels"])
        }

    @Test
    fun `offers no Open for an address that isn't a web page's`() =
        runTest {
            val viewModel = watchedViewModel()
            val state = ContractExamples.message("full-state.json") as FullState
            link.state.value =
                PcLinkState.Connected(
                    state.copy(projects = state.projects.map { it.copy(webAddress = "intent://x#Intent;end") }),
                )
            assertEquals(
                listOf(null, null),
                (viewModel.uiState.value as ProjectsUiState.Projects).projects.map { it.webAddress },
            )
        }

    @Test
    fun `opens the page in the browser, or says there's no browser`() =
        runTest {
            val viewModel = watchedViewModel()
            viewModel.openWebPage("http://100.112.64.125:8000/")
            assertEquals(listOf("http://100.112.64.125:8000/"), opened)
            assertEquals(null, viewModel.message.value)

            hasBrowser = false
            viewModel.openWebPage("http://100.112.64.125:8000/")
            assertEquals("There's no web browser on this phone to open the page in.", viewModel.message.value)
        }

    @Test
    fun `asks for the PC's address when none is set`() =
        runTest {
            val viewModel = watchedViewModel()
            link.state.value = PcLinkState.NoPcAddress
            assertEquals(ProjectsUiState.NeedsPcAddress, viewModel.uiState.value)
        }

    @Test
    fun `says so, in the PC app's words, when the PC app refuses this phone`() =
        runTest {
            val viewModel = watchedViewModel()
            val refused = ContractExamples.message("refused.json") as PcError
            link.state.value = PcLinkState.Refused(refused.message)
            assertEquals(ProjectsUiState.Refused(refused.message), viewModel.uiState.value)
        }

    @Test
    fun `says why and since when, when the PC can't be reached and no list is known yet`() =
        runTest {
            val viewModel = watchedViewModel()
            link.state.value = PcLinkState.Unreachable("timeout", SINCE)
            assertEquals(ProjectsUiState.Unreachable("timeout", SINCE), viewModel.uiState.value)
        }

    @Test
    fun `keeps the last list, with nothing to tap, while the PC is out of reach, then shows the fresh one`() =
        runTest {
            val viewModel = watchedViewModel()
            link.state.value = PcLinkState.Connected(everyState)
            link.state.value = PcLinkState.Unreachable("timeout", SINCE)
            val offline = viewModel.uiState.value as ProjectsUiState.Projects
            assertEquals(SINCE, offline.offlineSince)
            assertEquals(everyState.projects.map { it.name }.toSet(), offline.projects.map { it.name }.toSet())
            assertEquals(false, offline.projects.any { it.canStart || it.canStop })
            // Back, with Hermit Purple started on the PC meanwhile.
            link.state.value = PcLinkState.Connected(hermitIn(ProjectState.Running))
            val back = viewModel.uiState.value as ProjectsUiState.Projects
            assertEquals(null, back.offlineSince)
            assertEquals(ProjectState.Running, viewModel.rows().getValue("Hermit Purple").state)
            assertEquals(true, viewModel.rows().getValue("Hermit Purple").canStop)
        }

    @Test
    fun `says which half to update when the versions don't match`() =
        runTest {
            val viewModel = watchedViewModel()
            link.state.value = PcLinkState.VersionMismatch(PROTOCOL_VERSION + 1)
            assertEquals(ProjectsUiState.VersionMismatch(updatePhone = true), viewModel.uiState.value)
            link.state.value = PcLinkState.VersionMismatch(PROTOCOL_VERSION - 1)
            assertEquals(ProjectsUiState.VersionMismatch(updatePhone = false), viewModel.uiState.value)
        }

    @Test
    fun `forgets the last list when the PC's address is cleared`() =
        runTest {
            val viewModel = watchedViewModel()
            link.state.value = PcLinkState.Connected(everyState)
            link.state.value = PcLinkState.NoPcAddress
            link.state.value = PcLinkState.Unreachable("timeout", SINCE)
            assertEquals(ProjectsUiState.Unreachable("timeout", SINCE), viewModel.uiState.value)
        }

    // The rows shown now, by project name.
    private fun ProjectsViewModel.rows() = (uiState.value as ProjectsUiState.Projects).projects.associateBy { it.name }

    private val everyState = ContractExamples.message("full-state-every-state.json") as FullState

    @Test
    fun `offers Start only for a stopped or failed project`() =
        runTest {
            val viewModel = watchedViewModel()
            link.state.value = PcLinkState.Connected(everyState)
            assertEquals(
                mapOf(
                    "mobile novels" to false,
                    "Hermit Purple" to true,
                    "serplora" to false,
                    "basalt" to true,
                    "vid-edit" to false,
                ),
                viewModel.rows().mapValues { it.value.canStart },
            )
        }

    @Test
    fun `offers Stop only for a running project`() =
        runTest {
            val viewModel = watchedViewModel()
            link.state.value = PcLinkState.Connected(everyState)
            assertEquals(
                mapOf(
                    "mobile novels" to true,
                    "Hermit Purple" to false,
                    "serplora" to false,
                    "basalt" to false,
                    "vid-edit" to false,
                ),
                viewModel.rows().mapValues { it.value.canStop },
            )
        }

    @Test
    fun `marks a project pending from Stop until it shows stopping`() =
        runTest {
            val viewModel = watchedViewModel()
            link.state.value = PcLinkState.Connected(everyState)
            viewModel.stop("p-mobile-novels")
            assertEquals(listOf("p-mobile-novels"), link.stopped)
            val tapped = viewModel.rows().getValue("mobile novels")
            assertEquals(true to false, tapped.pending to tapped.canStop)
            val stopping =
                everyState.copy(
                    projects =
                        everyState.projects.map {
                            if (it.id == "p-mobile-novels") it.copy(state = ProjectState.Stopping) else it
                        },
                )
            link.answer(CommandAnswer.Done(stopping))
            // Answered, but the list still says running: the marker stays.
            assertEquals(true, viewModel.rows().getValue("mobile novels").pending)
            link.state.value = PcLinkState.Connected(stopping)
            val shown = viewModel.rows().getValue("mobile novels")
            assertEquals(Triple(ProjectState.Stopping, false, false), Triple(shown.state, shown.pending, shown.canStop))
        }

    @Test
    fun `says why when the PC app won't stop it`() =
        runTest {
            val viewModel = watchedViewModel()
            link.state.value = PcLinkState.Connected(everyState)
            viewModel.stop("p-mobile-novels")
            val error = ContractExamples.message("not-running.json") as PcError
            link.answer(CommandAnswer.NotDone(error.message))
            assertEquals(error.message, viewModel.message.value)
            assertEquals(true, viewModel.rows().getValue("mobile novels").canStop)
        }

    @Test
    fun `shows why a project failed to start, in the PC app's words`() =
        runTest {
            val viewModel = watchedViewModel()
            link.state.value = PcLinkState.Connected(everyState)
            assertEquals(everyState.projects[3].failure, viewModel.rows().getValue("basalt").failure)
            assertEquals(null, viewModel.rows().getValue("Hermit Purple").failure)
        }

    @Test
    fun `marks a project pending from the tap until the PC app answers`() =
        runTest {
            val viewModel = watchedViewModel()
            link.state.value = PcLinkState.Connected(everyState)
            viewModel.start("p-hermit-purple")
            assertEquals(listOf("p-hermit-purple"), link.started)
            val tapped = viewModel.rows().getValue("Hermit Purple")
            assertEquals(true to false, tapped.pending to tapped.canStart)
            // A second tap meanwhile asks nothing more.
            viewModel.start("p-hermit-purple")
            assertEquals(1, link.started.size)

            // The PC app's push, then its answer: starting.
            val starting =
                everyState.copy(
                    projects =
                        everyState.projects.map {
                            if (it.id == "p-hermit-purple") it.copy(state = ProjectState.Starting) else it
                        },
                )
            link.state.value = PcLinkState.Connected(starting)
            link.answer(CommandAnswer.Done(starting))
            val answered = viewModel.rows().getValue("Hermit Purple")
            assertEquals(
                Triple(ProjectState.Starting, false, false),
                Triple(answered.state, answered.pending, answered.canStart),
            )
            assertEquals(null, viewModel.message.value)
        }

    // The every-state example with Hermit Purple in `state`.
    private fun hermitIn(state: ProjectState) =
        everyState.copy(
            projects =
                everyState.projects.map {
                    if (it.id ==
                        "p-hermit-purple"
                    ) {
                        it.copy(state = state)
                    } else {
                        it
                    }
                },
        )

    @Test
    fun `keeps the marker until the state shows the change, if the answer comes first`() =
        runTest {
            val viewModel = watchedViewModel()
            link.state.value = PcLinkState.Connected(everyState)
            viewModel.start("p-hermit-purple")
            // The answer overtakes the PC app's push: the list still says stopped.
            link.answer(CommandAnswer.Done(hermitIn(ProjectState.Starting)))
            val waiting = viewModel.rows().getValue("Hermit Purple")
            assertEquals(true to false, waiting.pending to waiting.canStart)
            link.state.value = PcLinkState.Connected(hermitIn(ProjectState.Starting))
            assertEquals(false, viewModel.rows().getValue("Hermit Purple").pending)
        }

    @Test
    fun `drops the marker when the answer shows nothing changed`() =
        runTest {
            val viewModel = watchedViewModel()
            link.state.value = PcLinkState.Connected(everyState)
            viewModel.start("p-hermit-purple")
            link.answer(CommandAnswer.Done(everyState))
            assertEquals(true, viewModel.rows().getValue("Hermit Purple").canStart)
        }

    @Test
    fun `says why when the PC app won't start it, and offers Start again`() =
        runTest {
            val viewModel = watchedViewModel()
            link.state.value = PcLinkState.Connected(everyState)
            viewModel.start("p-hermit-purple")
            val error = ContractExamples.message("already-running.json") as PcError
            link.answer(CommandAnswer.NotDone(error.message))
            assertEquals(error.message, viewModel.message.value)
            assertEquals(true, viewModel.rows().getValue("Hermit Purple").canStart)
            // Once shown, the message is gone.
            viewModel.messageShown()
            assertEquals(null, viewModel.message.value)
        }
}

// Seam 3, the shortcut grid: what each tap asks of the PC app, the busy
// marker, Close's question, what a tap came to, and the icons.
@OptIn(ExperimentalCoroutinesApi::class)
class ShortcutGridViewModelTest {
    private val link = FakePcLink()

    @Before
    fun useTestMainDispatcher() = Dispatchers.setMain(UnconfinedTestDispatcher())

    @After
    fun restoreMainDispatcher() = Dispatchers.resetMain()

    private fun TestScope.watchedViewModel(): ProjectsViewModel {
        val viewModel = ProjectsViewModel(link) { true }
        backgroundScope.launch(UnconfinedTestDispatcher(testScheduler)) { viewModel.uiState.collect {} }
        return viewModel
    }

    private fun ProjectsViewModel.tiles() =
        (uiState.value as ProjectsUiState.Projects).shortcuts.associateBy { it.name }

    // The full-state example: Autopilot (a switch, on), Basalt (an app,
    // closed), Dump VRAM (an action).
    private val example = ContractExamples.message("full-state.json") as FullState

    // The example with one shortcut changed by `change`.
    private fun withShortcut(
        id: String,
        change: (Shortcut) -> Shortcut,
    ) = example.copy(shortcuts = example.shortcuts.map { if (it.id == id) change(it) else it })

    @Test
    fun `shows the shortcuts in the PC app's order, with what each can do`() =
        runTest {
            val viewModel = watchedViewModel()
            link.state.value = PcLinkState.Connected(example)
            assertEquals(
                listOf(
                    ShortcutTile("autopilot", "Autopilot", ShortcutKind.Switch, ShortcutState.On, canTap = true),
                    ShortcutTile("basalt", "Basalt", ShortcutKind.App, ShortcutState.Off, canTap = true),
                    ShortcutTile("vram", "Dump VRAM", ShortcutKind.Action, ShortcutState.Off, canTap = true),
                ),
                (viewModel.uiState.value as ProjectsUiState.Projects).shortcuts,
            )
        }

    @Test
    fun `keeps the order the tiles are moved into, with shortcuts new since after them`() =
        runTest {
            val store = MemoryShortcutOrderStore()
            val viewModel = ProjectsViewModel(link, orderStore = store) { true }
            backgroundScope.launch(UnconfinedTestDispatcher(testScheduler)) { viewModel.uiState.collect {} }
            link.state.value = PcLinkState.Connected(example)

            fun order() = (viewModel.uiState.value as ProjectsUiState.Projects).shortcuts.map { it.id }
            viewModel.moveShortcuts(listOf("vram", "autopilot", "basalt"))
            assertEquals(listOf("vram", "autopilot", "basalt"), order())
            // One added on the PC goes last; one gone keeps its saved place
            // for when it's back.
            val added = example.shortcuts[0].copy(id = "lg", name = "LG monitor")
            link.state.value =
                PcLinkState.Connected(example.copy(shortcuts = listOf(added) + example.shortcuts.drop(1)))
            assertEquals(listOf("vram", "basalt", "lg"), order())
            viewModel.moveShortcuts(listOf("lg", "vram", "basalt"))
            assertEquals(listOf("lg", "vram", "basalt", "autopilot"), store.order.first())
        }

    @Test
    fun `asks for the background watch when a switch that can warn comes on, and shows its warning`() =
        runTest {
            var asked = 0
            val viewModel = ProjectsViewModel(link, { asked++ }) { true }
            backgroundScope.launch(UnconfinedTestDispatcher(testScheduler)) { viewModel.uiState.collect {} }
            link.state.value = PcLinkState.Connected(example)
            assertEquals(0, asked)
            // Voice on and warning; Quiet can warn, but is off. (Here Voice
            // is in the grid, not on the Picture page, so its tile shows.)
            val warning =
                (ContractExamples.message("full-state-warning.json") as FullState).let { state ->
                    state.copy(shortcuts = state.shortcuts.map { it.copy(onPicturePage = false) })
                }
            link.state.value = PcLinkState.Connected(warning)
            assertEquals(1, asked)
            assertEquals(warning.shortcuts[0].warning, viewModel.tiles()["Voice"]?.warning)
            assertEquals("Voice: ${warning.shortcuts[0].warning}", viewModel.message.value)
            // The same switches still on: not asked again.
            link.state.value =
                PcLinkState.Connected(warning.copy(shortcuts = warning.shortcuts.map { it.copy(warning = null) }))
            assertEquals(1, asked)
            // Off, then on again: asked again.
            val off = warning.copy(shortcuts = warning.shortcuts.map { it.copy(state = ShortcutState.Off) })
            link.state.value = PcLinkState.Connected(off)
            link.state.value = PcLinkState.Connected(warning)
            assertEquals(2, asked)
        }

    @Test
    fun `leaves a shortcut for the Picture page out of the grid, but still says its warning`() =
        runTest {
            val viewModel = watchedViewModel()
            // Voice is on the Picture page; Quiet isn't.
            val warning = ContractExamples.message("full-state-warning.json") as FullState
            link.state.value = PcLinkState.Connected(warning)
            assertEquals(listOf("Quiet"), viewModel.tiles().keys.toList())
            assertEquals("Voice: ${warning.shortcuts[0].warning}", viewModel.message.value)
        }

    @Test
    fun `turns a switch off when it's on, on when it's off or can't be told`() =
        runTest {
            val viewModel = watchedViewModel()
            link.state.value = PcLinkState.Connected(example)
            viewModel.tapShortcut("autopilot")
            link.answer(CommandAnswer.Done(example))
            link.state.value =
                PcLinkState.Connected(withShortcut("autopilot") { it.copy(state = ShortcutState.Unknown) })
            viewModel.tapShortcut("autopilot")
            assertEquals(listOf("autopilot off", "autopilot on"), link.tapped)
        }

    @Test
    fun `opens an app at once, but asks before closing it`() =
        runTest {
            val viewModel = watchedViewModel()
            link.state.value = PcLinkState.Connected(example)
            viewModel.tapShortcut("basalt")
            link.answer(CommandAnswer.Done(example))
            val running = withShortcut("basalt") { it.copy(state = ShortcutState.On) }
            link.state.value = PcLinkState.Connected(running)
            viewModel.tapShortcut("basalt")
            assertEquals("Basalt", viewModel.closing.value?.name)
            assertEquals(listOf("basalt open"), link.tapped)
            // No: nothing more is asked. Yes: it closes.
            viewModel.confirmClose(false)
            assertEquals(null, viewModel.closing.value)
            viewModel.tapShortcut("basalt")
            viewModel.confirmClose(true)
            assertEquals(listOf("basalt open", "basalt close"), link.tapped)
        }

    @Test
    fun `says what the AI holds, warning when two engines share the GPU`() =
        runTest {
            val viewModel = watchedViewModel()
            val state = ContractExamples.message("full-state-resources.json") as FullState
            link.state.value = PcLinkState.Connected(state)
            val card = (viewModel.uiState.value as ProjectsUiState.Projects).ai!!
            assertEquals("GPU 28/32 GB · RAM 80/94 GB · CPU 35%", card.use)
            assertEquals("Basalt and ComfyUI both hold the GPU", card.warning)
            assertEquals(
                listOf(
                    AppLine("c:\\iris-test\\llama-cpu\\llama-server.exe", "llama.cpp CPU · 48.8 GB RAM", false),
                    AppLine("c:\\iris-test\\comfyui\\python.exe", "ComfyUI · 3.9 GB RAM", false),
                    AppLine("c:\\iris-test\\basalt\\basalt.exe", "Basalt · 2.0 GB RAM", false),
                    AppLine(
                        "c:\\program files\\google\\chrome\\application\\chrome.exe",
                        "chrome · 1.5 GB RAM",
                        false,
                        oneTab = true,
                    ),
                ),
                card.apps,
            )
            assertEquals(
                listOf(
                    "Basalt · on the GPU: qwen38-27b · 2.0 GB RAM",
                    "llama.cpp CPU · on the CPU: answering · 49.3 GB RAM",
                    "ComfyUI · on the GPU: rendering, models, 17.2 GB · 3.9 GB RAM",
                ),
                card.engines,
            )
            // Only Basalt's model: no warning, and a summary instead.
            val quiet =
                state.copy(resources = state.resources!!.copy(engines = state.resources!!.engines.take(1)))
            link.state.value = PcLinkState.Connected(quiet)
            val calm = (viewModel.uiState.value as ProjectsUiState.Projects).ai!!
            assertEquals(null, calm.warning)
            assertEquals("Basalt holds qwen38-27b", calm.summary)
            // Nothing running.
            link.state.value =
                PcLinkState.Connected(state.copy(resources = state.resources!!.copy(engines = emptyList())))
            assertEquals("No AI engine running", (viewModel.uiState.value as ProjectsUiState.Projects).ai!!.summary)
        }

    @Test
    fun `sends Chrome's tabs to OneTab, and says why not when the PC can't`() =
        runTest {
            val viewModel = watchedViewModel()
            link.state.value = PcLinkState.Connected(ContractExamples.message("full-state-resources.json") as FullState)
            viewModel.oneTab()
            assertEquals(listOf<PcCommand>(OneTabCommand), link.sent)
            link.answer(CommandAnswer.NotDone("Chrome has no window open."))
            assertEquals("Chrome has no window open.", viewModel.message.value)
        }

    @Test
    fun `closes a heavy app normally, then by force, and forgets the press once it's gone`() =
        runTest {
            val viewModel = watchedViewModel()
            val state = ContractExamples.message("full-state-resources.json") as FullState
            val comfy = "c:\\iris-test\\comfyui\\python.exe"
            link.state.value = PcLinkState.Connected(state)

            fun comfyLine() = (viewModel.uiState.value as ProjectsUiState.Projects).ai!!.apps.single { it.id == comfy }

            assertEquals(false, comfyLine().pressed)
            // First press: a normal close, and the button's words change at once.
            viewModel.closeApp(comfy)
            assertEquals(listOf<PcCommand>(CloseAppCommand(comfy, force = false)), link.sent)
            assertEquals(true, comfyLine().pressed)
            // The PC app says why not; the app still counts as pressed.
            link.answer(CommandAnswer.NotDone("ComfyUI has no window to ask to close. Press Force close to end it."))
            assertEquals("ComfyUI has no window to ask to close. Press Force close to end it.", viewModel.message.value)
            assertEquals(true, comfyLine().pressed)
            // Pressed again: by force.
            viewModel.closeApp(comfy)
            assertEquals(CloseAppCommand(comfy, force = true), link.sent.last())
            link.answer(CommandAnswer.Done(state))
            // A state without the app: forgotten as pressed.
            val without = state.resources!!.apps.filterNot { it.id == comfy }
            link.state.value = PcLinkState.Connected(state.copy(resources = state.resources!!.copy(apps = without)))
            // Listed again: the first press is a normal close again.
            link.state.value = PcLinkState.Connected(state)
            assertEquals(false, comfyLine().pressed)
            viewModel.closeApp(comfy)
            assertEquals(CloseAppCommand(comfy, force = false), link.sent.last())
        }

    @Test
    fun `asks before closing an engine still starting, as one running`() =
        runTest {
            val viewModel = watchedViewModel()
            link.state.value = PcLinkState.Connected(ContractExamples.message("full-state-starting.json") as FullState)
            val tile = viewModel.tiles().getValue("llama.cpp CPU")
            assertEquals(ShortcutState.Starting to true, tile.state to tile.canTap)
            viewModel.tapShortcut("llama-cpu")
            assertEquals("llama.cpp CPU", viewModel.closing.value?.name)
        }

    @Test
    fun `asks first when something is at work, then stops now or when idle`() =
        runTest {
            val viewModel = watchedViewModel()
            val asking = ContractExamples.message("full-state-ask-first.json") as FullState
            link.state.value = PcLinkState.Connected(asking)
            viewModel.tapShortcut("stop-ai")
            assertEquals("llama.cpp CPU is answering and ComfyUI is rendering.", viewModel.asking.value?.askFirst)
            assertEquals(emptyList<String>(), link.tapped)
            // Cancel: nothing; Gracefully: when idle; Stop now: at once.
            viewModel.answerAsk(AskAnswer.Cancel)
            assertEquals(null, viewModel.asking.value)
            viewModel.tapShortcut("stop-ai")
            viewModel.answerAsk(AskAnswer.WhenIdle)
            link.answer(CommandAnswer.Done(asking))
            viewModel.tapShortcut("stop-ai")
            viewModel.answerAsk(AskAnswer.Now)
            assertEquals(listOf("stop-ai runWhenIdle", "stop-ai run"), link.tapped)
        }

    @Test
    fun `marks a shortcut busy from the tap, with nothing more to tap until it's done`() =
        runTest {
            val viewModel = watchedViewModel()
            link.state.value = PcLinkState.Connected(example)
            viewModel.tapShortcut("vram")
            val tapped = viewModel.tiles().getValue("Dump VRAM")
            assertEquals(ShortcutState.Busy to false, tapped.state to tapped.canTap)
            viewModel.tapShortcut("vram")
            assertEquals(listOf("vram run"), link.tapped)
            // The PC app's push, then its answer: busy, as the PC app says.
            val busy = withShortcut("vram") { it.copy(state = ShortcutState.Busy) }
            link.state.value = PcLinkState.Connected(busy)
            link.answer(CommandAnswer.Done(busy))
            assertEquals(false, viewModel.tiles().getValue("Dump VRAM").canTap)
            // Done: it can be tapped again.
            link.state.value = PcLinkState.Connected(example)
            assertEquals(true, viewModel.tiles().getValue("Dump VRAM").canTap)
        }

    @Test
    fun `says what a tap came to once the shortcut stops being busy`() =
        runTest {
            val viewModel = watchedViewModel()
            link.state.value = PcLinkState.Connected(withShortcut("vram") { it.copy(state = ShortcutState.Busy) })
            val done = ShortcutOutcome(true, "Freed 18.4 GB of VRAM.")
            link.state.value = PcLinkState.Connected(withShortcut("vram") { it.copy(outcome = done) })
            assertEquals("Freed 18.4 GB of VRAM.", viewModel.message.value)
            viewModel.messageShown()
            // The same outcome in the next full state isn't said again.
            link.state.value = PcLinkState.Connected(withShortcut("vram") { it.copy(outcome = done, name = "VRAM") })
            assertEquals(null, viewModel.message.value)
        }

    @Test
    fun `marks a shortcut whose last tap didn't work`() =
        runTest {
            val viewModel = watchedViewModel()
            val failed = ShortcutOutcome(false, "Basalt couldn't be opened.")
            link.state.value = PcLinkState.Connected(withShortcut("basalt") { it.copy(outcome = failed) })
            assertEquals(true, viewModel.tiles().getValue("Basalt").failed)
        }

    @Test
    fun `says why when the PC app won't do it, and offers the tap again`() =
        runTest {
            val viewModel = watchedViewModel()
            link.state.value = PcLinkState.Connected(example)
            viewModel.tapShortcut("vram")
            val error = ContractExamples.message("shortcut-busy.json") as PcError
            link.answer(CommandAnswer.NotDone(error.message))
            assertEquals(error.message, viewModel.message.value)
            assertEquals(true, viewModel.tiles().getValue("Dump VRAM").canTap)
        }

    @Test
    fun `keeps the shortcuts, with nothing to tap, while the PC is out of reach`() =
        runTest {
            val viewModel = watchedViewModel()
            link.state.value = PcLinkState.Connected(example)
            link.state.value = PcLinkState.Unreachable("no route to host", SINCE)
            assertEquals(listOf(false, false, false), viewModel.tiles().values.map { it.canTap })
            viewModel.tapShortcut("vram")
            assertEquals(emptyList<String>(), link.tapped)
        }

    @Test
    fun `fetches each icon once, and again when its tag changes`() =
        runTest {
            val viewModel = watchedViewModel()
            link.state.value = PcLinkState.Connected(withShortcut("basalt") { it.copy(icon = "aaa") })
            link.state.value = PcLinkState.Connected(withShortcut("basalt") { it.copy(icon = "aaa", name = "B") })
            assertEquals(
                "basalt?aaa",
                viewModel
                    .tiles()
                    .getValue("B")
                    .icon
                    ?.decodeToString(),
            )
            link.state.value = PcLinkState.Connected(withShortcut("basalt") { it.copy(icon = "bbb") })
            assertEquals(
                "basalt?bbb",
                viewModel
                    .tiles()
                    .getValue("Basalt")
                    .icon
                    ?.decodeToString(),
            )
            assertEquals(listOf("basalt?aaa", "basalt?bbb"), link.iconsAsked)
        }
}

// The same state holder's row for T3 Code's threads, at the top of the list
// (the thread watch's switch is in Settings).
@OptIn(ExperimentalCoroutinesApi::class)
class ThreadsCardViewModelTest {
    private val link = FakePcLink()

    @Before
    fun useTestMainDispatcher() = Dispatchers.setMain(UnconfinedTestDispatcher())

    @After
    fun restoreMainDispatcher() = Dispatchers.resetMain()

    // Each time the background watch was asked for, and whether for threads.
    private val asked = mutableListOf<Boolean>()

    // The threads swiped away, kept as the phone would keep them.
    private val dismissStore = MemoryThreadDismissStore()

    private fun TestScope.watchedViewModel(): ProjectsViewModel {
        val viewModel = ProjectsViewModel(link, { forThreads -> asked += forThreads }, dismissStore) { true }
        backgroundScope.launch(UnconfinedTestDispatcher(testScheduler)) { viewModel.uiState.collect {} }
        return viewModel
    }

    private fun ProjectsViewModel.threads() = (uiState.value as ProjectsUiState.Projects).threads

    // The thread watch off, and on with two threads working and one waiting.
    private val off = ContractExamples.message("full-state.json") as FullState
    private val on = ContractExamples.message("full-state-threads.json") as FullState

    // T3 Code's row for the example's threads: the one waiting, the two
    // working, then the three that stopped last (the one waiting is news
    // too, but listed once), each opening its page if it has one.
    private val onCard =
        ThreadsCard(
            "2 working · 1 waiting on you",
            ThreadsCardLook.On,
            listOf(
                ThreadItem(
                    "t-port",
                    "Hermit Purple page port",
                    "Iris",
                    ThreadItemKind.Waiting,
                    "https://app.t3.codes/threads/env-1/t-port",
                    "t-port/waiting",
                ),
                ThreadItem(
                    "t-a",
                    "Install the Basalt model",
                    "basalt test",
                    ThreadItemKind.Working,
                    "https://app.t3.codes/threads/env-1/t-a",
                    "t-a/working",
                ),
                ThreadItem(
                    "t-b",
                    "T3 row on the home screen",
                    "Iris",
                    ThreadItemKind.Working,
                    "https://app.t3.codes/threads/env-1/t-b",
                    "t-b/working",
                ),
                ThreadItem(
                    "t-lag",
                    "Fix laggy back navigation",
                    "Iris",
                    ThreadItemKind.Finished,
                    "https://app.t3.codes/threads/env-1/t-lag",
                    "news/t-lag|finished:run-8",
                    Instant.parse("2026-12-03T10:56:51.646Z").toEpochMilli(),
                ),
                ThreadItem(
                    "t-notepad",
                    "Type Hello in Notepad",
                    "",
                    ThreadItemKind.Failed,
                    null,
                    "news/t-notepad|failed:run-9",
                    Instant.parse("2026-12-03T10:41:28.432Z").toEpochMilli(),
                ),
                ThreadItem(
                    "t-old",
                    "Tidy the settings page",
                    "Iris",
                    ThreadItemKind.Finished,
                    "https://app.t3.codes/threads/env-1/t-old",
                    "news/t-old|finished:run-1",
                    Instant.parse("2026-11-30T09:00:00.000Z").toEpochMilli(),
                ),
            ),
        )

    @Test
    fun `says the watch is off while it is, and how the threads stand, with them, while it's on`() =
        runTest {
            val viewModel = watchedViewModel()
            link.state.value = PcLinkState.Connected(off)
            assertEquals(ThreadsCard("Thread watch off · tap to turn it on", ThreadsCardLook.Off), viewModel.threads())
            link.state.value = PcLinkState.Connected(on)
            assertEquals(onCard, viewModel.threads())
        }

    @Test
    fun `lists only the last five that finished or failed, and opens only web pages`() =
        runTest {
            val viewModel = watchedViewModel()
            val finished =
                (1..7).map {
                    ThreadNews("n$it", "f$it", "Finished $it", what = ThreadNewsKind.Finished, link = "https://x/$it")
                }
            val watch =
                on.threadWatch.copy(
                    active =
                        listOf(
                            ActiveThread("w", "Working", what = ActiveThreadKind.Working, link = "file:///c:/x"),
                        ),
                    recent = finished,
                )
            link.state.value = PcLinkState.Connected(on.copy(threadWatch = watch))
            val threads = viewModel.threads()!!.threads
            assertEquals(listOf("w", "f1", "f2", "f3", "f4", "f5"), threads.map { it.threadId })
            assertEquals(null, threads.first().link)
        }

    @Test
    fun `lists the news as those that stopped, from an older PC app`() =
        runTest {
            val viewModel = watchedViewModel()
            link.state.value = PcLinkState.Connected(on.copy(threadWatch = on.threadWatch.copy(recent = null)))
            assertEquals(
                listOf("t-port", "t-a", "t-b", "t-lag", "t-notepad"),
                viewModel.threads()!!.threads.map { it.threadId },
            )
        }

    @Test
    fun `leaves out a thread swiped away, an older one taking its place, and keeps the counts`() =
        runTest {
            val viewModel = watchedViewModel()
            val finished =
                (1..7).map { ThreadNews("n$it", "f$it", "Finished $it", what = ThreadNewsKind.Finished) }
            link.state.value =
                PcLinkState.Connected(
                    on.copy(threadWatch = on.threadWatch.copy(active = emptyList(), recent = finished)),
                )
            viewModel.dismissThread("news/n2")
            val card = viewModel.threads()!!
            assertEquals(listOf("f1", "f3", "f4", "f5", "f6"), card.threads.map { it.threadId })
            assertEquals("2 working · 1 waiting on you", card.summary)
            // Still sent, so still kept as swiped away.
            assertEquals(setOf("news/n2"), dismissStore.dismissed.first())
        }

    @Test
    fun `says how long ago a thread stopped, in a few letters`() {
        val now = Instant.parse("2026-12-12T22:00:00Z").toEpochMilli()
        val second = 1000L
        assertEquals("<1m ago", agoText(now - 59 * second, now))
        assertEquals("<1m ago", agoText(now + 20 * second, now))
        assertEquals("5m ago", agoText(now - (5 * 60 + 30) * second, now))
        assertEquals("59m ago", agoText(now - 59 * 60 * second, now))
        assertEquals("3h ago", agoText(now - (3 * 3600 + 1800) * second, now))
        assertEquals("2d ago", agoText(now - (2 * 86_400 + 3600) * second, now))
    }

    @Test
    fun `reads the PC app's times, with or without thousandths, and nothing else`() {
        assertEquals(Instant.parse("2026-12-03T10:56:51.646Z").toEpochMilli(), millisOf("2026-12-03T10:56:51.646Z"))
        assertEquals(Instant.parse("2026-12-03T10:56:51Z").toEpochMilli(), millisOf("2026-12-03T10:56:51Z"))
        assertEquals(null, millisOf(""))
        assertEquals(null, millisOf("yesterday"))
    }

    @Test
    fun `brings a thread back once it does something new, and forgets it then`() =
        runTest {
            val viewModel = watchedViewModel()
            link.state.value = PcLinkState.Connected(on)
            viewModel.dismissThread("t-a/working")
            assertEquals(false, viewModel.threads()!!.threads.any { it.threadId == "t-a" })
            // Now waiting on the user: back, and its old key forgotten.
            val waiting =
                on.threadWatch.active.map {
                    if (it.threadId ==
                        "t-a"
                    ) {
                        it.copy(what = ActiveThreadKind.Waiting)
                    } else {
                        it
                    }
                }
            link.state.value = PcLinkState.Connected(on.copy(threadWatch = on.threadWatch.copy(active = waiting)))
            assertEquals(
                ThreadItemKind.Waiting,
                viewModel
                    .threads()!!
                    .threads
                    .find { it.threadId == "t-a" }
                    ?.kind,
            )
            assertEquals(emptySet<String>(), dismissStore.dismissed.first())
        }

    @Test
    fun `settles a thread in T3 Code, then takes it off the row and says so`() =
        runTest {
            val viewModel = watchedViewModel()
            link.state.value = PcLinkState.Connected(on)
            val lag = viewModel.threads()!!.threads.first { it.threadId == "t-lag" }
            viewModel.settleThread(lag)
            assertEquals(listOf("t-lag"), link.settled)
            link.answer(CommandAnswer.Done(on))
            assertEquals(false, viewModel.threads()!!.threads.any { it.threadId == "t-lag" })
            assertEquals("Settled in T3 Code", viewModel.message.value)
        }

    @Test
    fun `says why T3 Code wouldn't settle a thread, and keeps it listed`() =
        runTest {
            val viewModel = watchedViewModel()
            link.state.value = PcLinkState.Connected(on)
            val refused = ContractExamples.message("settle-failed.json") as PcError
            viewModel.settleThread(viewModel.threads()!!.threads.first { it.threadId == "t-lag" })
            link.answer(CommandAnswer.NotDone(refused.message))
            assertEquals(true, viewModel.threads()!!.threads.any { it.threadId == "t-lag" })
            assertEquals(refused.message, viewModel.message.value)
        }

    @Test
    fun `keeps what was swiped away while the threads can't be read`() =
        runTest {
            val viewModel = watchedViewModel()
            link.state.value = PcLinkState.Connected(on)
            viewModel.dismissThread("t-a/working")
            link.state.value =
                PcLinkState.Connected(ContractExamples.message("full-state-threads-problem.json") as FullState)
            assertEquals(setOf("t-a/working"), dismissStore.dismissed.first())
        }

    @Test
    fun `says so, in short, when the PC app can't read T3 Code's threads`() =
        runTest {
            val viewModel = watchedViewModel()
            link.state.value =
                PcLinkState.Connected(ContractExamples.message("full-state-threads-problem.json") as FullState)
            assertEquals(ThreadsCard("Can't read T3 threads", ThreadsCardLook.Problem), viewModel.threads())
        }

    @Test
    fun `asks for the background watch when the thread watch comes on, and when the PC is back in reach`() =
        runTest {
            val viewModel = watchedViewModel()
            link.state.value = PcLinkState.Connected(off)
            assertEquals(emptyList<Boolean>(), asked)
            link.state.value = PcLinkState.Connected(on)
            assertEquals(listOf(true), asked)
            // Still on: not asked again.
            link.state.value = PcLinkState.Connected(on.copy(projects = emptyList()))
            assertEquals(listOf(true), asked)
            // Out of reach (the background watch may have given up), then
            // back: asked again. Meanwhile the line keeps what it knew.
            link.state.value = PcLinkState.Unreachable("no route to host", SINCE)
            assertEquals(onCard, viewModel.threads())
            link.state.value = PcLinkState.Connected(on)
            assertEquals(listOf(true, true), asked)
        }
}

// The same state holder's Hermit Purple row: what it says of the PC.
@OptIn(ExperimentalCoroutinesApi::class)
class HermitPurpleCardViewModelTest {
    private val link = FakePcLink()

    @Before
    fun useTestMainDispatcher() = Dispatchers.setMain(UnconfinedTestDispatcher())

    @After
    fun restoreMainDispatcher() = Dispatchers.resetMain()

    private fun TestScope.cardFor(state: FullState): HermitPurpleCard {
        val viewModel = ProjectsViewModel(link) { true }
        backgroundScope.launch(UnconfinedTestDispatcher(testScheduler)) { viewModel.uiState.collect {} }
        link.state.value = PcLinkState.Connected(state)
        return (viewModel.uiState.value as ProjectsUiState.Projects).hermitPurple
    }

    private val example = ContractExamples.message("full-state-pc-status.json") as FullState

    @Test
    fun `says the video, the LG off and Discord's voice channel, with Discord's mic`() =
        runTest {
            assertEquals(
                HermitPurpleCard(
                    VideoLine("Frieren Episode 3 Reaction · Chrome", playing = true),
                    "LG off · Live in General (serfer)",
                    DiscordMic.Live,
                ),
                cardFor(example),
            )
        }

    @Test
    fun `says nothing with nothing to say, and a paused video on its own line`() =
        runTest {
            assertEquals(HermitPurpleCard(), cardFor(ContractExamples.message("full-state.json") as FullState))
            val paused =
                example.copy(
                    lg = LgState.On,
                    nowPlaying = NowPlaying("Show - 01.mkv", "VLC", playing = false),
                    discord = DiscordInfo(muted = true, deafened = true),
                )
            assertEquals(
                HermitPurpleCard(VideoLine("Show - 01.mkv · VLC", playing = false), discordMic = DiscordMic.Deafened),
                cardFor(paused),
            )
        }

    @Test
    fun `shows the virtual mic from the Voice switch, and its warning as disconnected`() =
        runTest {
            val voice =
                Shortcut("voice", "Voice", ShortcutKind.Switch, ShortcutState.On, onPicturePage = true, canWarn = true)
            assertEquals(
                VirtualMic(VirtualMicState.On),
                cardFor(example.copy(shortcuts = listOf(voice))).virtualMic,
            )
            assertEquals(
                VirtualMic(VirtualMicState.Disconnected),
                cardFor(
                    example.copy(shortcuts = listOf(voice.copy(warning = "AudioRelay is disconnected"))),
                ).virtualMic,
            )
            assertEquals(
                VirtualMic(VirtualMicState.Off),
                cardFor(example.copy(shortcuts = listOf(voice.copy(state = ShortcutState.Off)))).virtualMic,
            )
        }
}

// When the PC went out of reach in these tests (any time will do).
private const val SINCE = 1_796_000_000_000L
