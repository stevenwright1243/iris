package io.github.stevenwright1243.iris.ui.settings

import io.github.stevenwright1243.iris.data.CommandAnswer
import io.github.stevenwright1243.iris.data.ContractExamples
import io.github.stevenwright1243.iris.data.FullState
import io.github.stevenwright1243.iris.data.ListingAnswer
import io.github.stevenwright1243.iris.data.PcAddressStore
import io.github.stevenwright1243.iris.data.PcError
import io.github.stevenwright1243.iris.data.PcLink
import io.github.stevenwright1243.iris.data.PcLinkState
import io.github.stevenwright1243.iris.data.ScanAnswer
import io.github.stevenwright1243.iris.data.ThreadNoticeStore
import io.github.stevenwright1243.iris.data.WarningSettingStore
import kotlinx.coroutines.CompletableDeferred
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

// Seam 3: the Settings screen's state holder, driven by a fake PC link that
// plays back the contract's examples. These tests cover the thread watch's
// switch. `viewModelScope` runs on Android's main thread, which a plain JVM
// test doesn't have, so each test swaps in a test dispatcher for it.
@OptIn(ExperimentalCoroutinesApi::class)
class SettingsViewModelTest {
    private val link = FakePcLink()
    private val threadNotices = FakeThreadNoticeStore()

    @Before
    fun useTestMainDispatcher() = Dispatchers.setMain(UnconfinedTestDispatcher())

    @After
    fun restoreMainDispatcher() = Dispatchers.resetMain()

    // Each time the background watch was asked for, and whether for threads.
    private val asked = mutableListOf<Boolean>()

    // A view model whose thread watch row is being watched, as the screen
    // watches it (it reads the PC link only while something does).
    private fun TestScope.watchedViewModel(): SettingsViewModel {
        val viewModel =
            SettingsViewModel(
                FakePcAddressStore(),
                link,
                FakeWarningSettingStore(),
                { forThreads -> asked += forThreads },
                threadNotices,
            )
        backgroundScope.launch(UnconfinedTestDispatcher(testScheduler)) { viewModel.threadWatch.collect {} }
        return viewModel
    }

    // The thread watch off, and on with two threads working and one waiting.
    private val off = ContractExamples.message("full-state.json") as FullState
    private val on = ContractExamples.message("full-state-threads.json") as FullState

    @Test
    fun `has no switch to show until the PC app is connected`() =
        runTest {
            val viewModel = watchedViewModel()
            assertEquals(null, viewModel.threadWatch.value)
            link.state.value = PcLinkState.Connected(off)
            assertEquals(ThreadWatchRow(on = false, canTap = true), viewModel.threadWatch.value)
            link.state.value = PcLinkState.Unreachable("no route to host", 1_796_000_000_000L)
            assertEquals(null, viewModel.threadWatch.value)
        }

    @Test
    fun `shows the switch on, with how the threads stand`() =
        runTest {
            val viewModel = watchedViewModel()
            link.state.value = PcLinkState.Connected(on)
            assertEquals(
                ThreadWatchRow(on = true, summary = "2 working · 1 waiting on you", canTap = true),
                viewModel.threadWatch.value,
            )
        }

    @Test
    fun `shows why the PC app can't read T3 Code's threads`() =
        runTest {
            val viewModel = watchedViewModel()
            link.state.value =
                PcLinkState.Connected(ContractExamples.message("full-state-threads-problem.json") as FullState)
            assertEquals(
                ThreadWatchRow(
                    on = true,
                    summary = "No threads working",
                    problem = "T3 Code isn't running on the PC (Iris looks for it in C:\\Iris-test\\t3).",
                    canTap = true,
                ),
                viewModel.threadWatch.value,
            )
        }

    @Test
    fun `turns the watch on, showing it on at once and taking no second tap until the PC app shows it`() =
        runTest {
            val viewModel = watchedViewModel()
            link.state.value = PcLinkState.Connected(off)
            viewModel.setThreadWatch(true)
            assertEquals(ThreadWatchRow(on = true, canTap = false), viewModel.threadWatch.value)
            viewModel.setThreadWatch(false)
            assertEquals(listOf(true), link.threadWatchAsked)
            assertEquals(emptyList<Boolean>(), asked)
            // The PC app answers before its push shows the watch on: the
            // background watch is asked for, for threads, straight away.
            link.answer(CommandAnswer.Done(on))
            assertEquals(listOf(true), asked)
            assertEquals(false, viewModel.threadWatch.value?.canTap)
            link.state.value = PcLinkState.Connected(on)
            assertEquals(true, viewModel.threadWatch.value?.canTap)
            // Off again: sent, and no background watch asked for.
            viewModel.setThreadWatch(false)
            link.answer(CommandAnswer.Done(off))
            assertEquals(listOf(true, false), link.threadWatchAsked)
            assertEquals(listOf(true), asked)
        }

    @Test
    fun `says why when the PC app won't turn it on, and shows it off again`() =
        runTest {
            val viewModel = watchedViewModel()
            link.state.value = PcLinkState.Connected(off)
            viewModel.setThreadWatch(true)
            val error = ContractExamples.message("settings-busy.json") as PcError
            link.answer(CommandAnswer.NotDone(error.message))
            assertEquals(error.message, viewModel.message.value)
            assertEquals(ThreadWatchRow(on = false, canTap = true), viewModel.threadWatch.value)
            assertEquals(emptyList<Boolean>(), asked)
        }

    @Test
    fun `stops waiting on a tap when the PC goes out of reach`() =
        runTest {
            val viewModel = watchedViewModel()
            link.state.value = PcLinkState.Connected(off)
            viewModel.setThreadWatch(true)
            link.state.value = PcLinkState.Unreachable("no route to host", 1_796_000_000_000L)
            link.state.value = PcLinkState.Connected(off)
            assertEquals(ThreadWatchRow(on = false, canTap = true), viewModel.threadWatch.value)
        }

    @Test
    fun `keeps whether thread news comes silently`() =
        runTest {
            val viewModel = watchedViewModel()
            viewModel.setThreadsSilent(true)
            assertEquals(true, threadNotices.silent.value)
        }
}

private class FakePcAddressStore : PcAddressStore {
    override val address = MutableStateFlow<String?>("hyte.example.ts.net")

    override suspend fun save(address: String) {
        this.address.value = address
    }
}

private class FakeWarningSettingStore : WarningSettingStore {
    override val enabled = MutableStateFlow(false)

    override suspend fun save(enabled: Boolean) {
        this.enabled.value = enabled
    }
}

private class FakeThreadNoticeStore : ThreadNoticeStore {
    override val silent = MutableStateFlow(false)

    override suspend fun saveSilent(silent: Boolean) {
        this.silent.value = silent
    }

    override val told = MutableStateFlow(emptySet<String>())

    override suspend fun saveTold(told: Set<String>) {
        this.told.value = told
    }
}

private class FakePcLink : PcLink {
    override val state = MutableStateFlow<PcLinkState>(PcLinkState.Connecting)

    /** What the thread watch was asked to be turned to, in order. */
    val threadWatchAsked = mutableListOf<Boolean>()
    private var answer = CompletableDeferred<CommandAnswer>()

    /** Answers the command waiting for one. */
    fun answer(answer: CommandAnswer) {
        this.answer.complete(answer)
        this.answer = CompletableDeferred()
    }

    override suspend fun setThreadWatch(on: Boolean): CommandAnswer {
        threadWatchAsked += on
        return answer.await()
    }

    override suspend fun settleThread(threadId: String): CommandAnswer = error("not used here")

    // Not used by these tests; `error(...)` fails a test that calls them.
    override suspend fun start(projectId: String): CommandAnswer = error("not used here")

    override suspend fun stop(projectId: String): CommandAnswer = error("not used here")

    override suspend fun scan(): ScanAnswer = error("not used here")

    override suspend fun listFolder(folder: String): ListingAnswer = error("not used here")

    override suspend fun addProject(
        name: String,
        folder: String,
        command: String,
    ): CommandAnswer = error("not used here")

    override suspend fun addProjectFolder(folder: String): CommandAnswer = error("not used here")

    override suspend fun removeProjectFolder(folder: String): CommandAnswer = error("not used here")

    override suspend fun setFolderHidden(
        folder: String,
        hidden: Boolean,
    ): CommandAnswer = error("not used here")

    override suspend fun editProject(
        projectId: String,
        name: String,
        command: String,
        webAddress: String,
    ): CommandAnswer = error("not used here")

    override suspend fun reorderProjects(projectIds: List<String>): CommandAnswer = error("not used here")

    override suspend fun removeProject(projectId: String): CommandAnswer = error("not used here")

    override suspend fun shortcut(
        shortcutId: String,
        doing: String,
    ): CommandAnswer = error("not used here")

    override suspend fun shortcutIcon(
        shortcutId: String,
        tag: String,
    ): ByteArray = error("not used here")
}
