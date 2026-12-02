package io.github.stevenwright1243.iris.ui.projects

import io.github.stevenwright1243.iris.data.ContractExamples
import io.github.stevenwright1243.iris.data.FullState
import io.github.stevenwright1243.iris.data.PcError
import io.github.stevenwright1243.iris.data.PcLink
import io.github.stevenwright1243.iris.data.PcLinkState
import io.github.stevenwright1243.iris.data.ProjectState
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.MutableStateFlow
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
    private fun TestScope.watchedViewModel(): ProjectsViewModel {
        val viewModel = ProjectsViewModel(link)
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
    fun `says why when the PC can't be reached`() =
        runTest {
            val viewModel = watchedViewModel()
            link.state.value = PcLinkState.Unreachable("timeout")
            assertEquals(ProjectsUiState.Unreachable("timeout"), viewModel.uiState.value)
        }
}

private class FakePcLink : PcLink {
    override val state = MutableStateFlow<PcLinkState>(PcLinkState.Connecting)
}
