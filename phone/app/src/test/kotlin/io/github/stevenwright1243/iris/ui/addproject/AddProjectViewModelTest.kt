package io.github.stevenwright1243.iris.ui.addproject

import io.github.stevenwright1243.iris.data.CommandAnswer
import io.github.stevenwright1243.iris.data.ContractExamples
import io.github.stevenwright1243.iris.data.FoldStore
import io.github.stevenwright1243.iris.data.FullState
import io.github.stevenwright1243.iris.data.PcLink
import io.github.stevenwright1243.iris.data.PcLinkState
import io.github.stevenwright1243.iris.data.ScanAnswer
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.setMain
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Before
import org.junit.Test
import io.github.stevenwright1243.iris.data.Candidates as CandidatesMessage

// The Add project screen's state holder: folding the found list, and hiding
// and showing found folders. The PC app is a fake that answers when told;
// the found folders are the contract's candidates example (notes hidden).
@OptIn(ExperimentalCoroutinesApi::class)
class AddProjectViewModelTest {
    // Unconfined: each coroutine runs at once, up to where it waits.
    @Before
    fun useTestMainDispatcher() = Dispatchers.setMain(UnconfinedTestDispatcher())

    @After
    fun restoreMainDispatcher() = Dispatchers.resetMain()

    private val link = FakePcLink()
    private val folds = FakeFoldStore()

    private val example = (ContractExamples.message("candidates.json") as CandidatesMessage).candidates

    // The PC app's answer to a command it did (the hiding command answers
    // with the full state, which this screen doesn't use).
    private val done = CommandAnswer.Done(ContractExamples.message("full-state.json") as FullState)

    // A view model whose scan has found the example's folders.
    private fun viewModel() =
        AddProjectViewModel(link, folds).also {
            link.scanned.complete(ScanAnswer.Found(example))
        }

    private fun AddProjectViewModel.hiddenNames() =
        (found.value as Found.Candidates).candidates.filter { it.hidden }.map { it.name }

    private fun named(name: String) = example.first { it.name == name }

    @Test
    fun `hides a folder once the PC app has saved it`() {
        val viewModel = viewModel()
        viewModel.setHidden(named("serplora"), hidden = true)
        assertEquals(listOf("notes"), viewModel.hiddenNames())
        link.answer(done)
        assertEquals(listOf("serplora" to true), link.hidings)
        assertEquals(listOf("notes", "serplora"), viewModel.hiddenNames())
    }

    @Test
    fun `shows a hidden folder again`() {
        val viewModel = viewModel()
        viewModel.setHidden(named("notes"), hidden = false)
        link.answer(done)
        assertEquals(emptyList<String>(), viewModel.hiddenNames())
    }

    @Test
    fun `says why when the PC app won't hide it, and leaves it shown`() {
        val viewModel = viewModel()
        viewModel.setHidden(named("serplora"), hidden = true)
        link.answer(CommandAnswer.NotDone("The settings are busy."))
        assertEquals("The settings are busy.", viewModel.message.value)
        assertEquals(listOf("notes"), viewModel.hiddenNames())
    }

    @Test
    fun `folds the list when a folder is picked, and remembers it`() {
        val viewModel = viewModel()
        assertEquals(false, viewModel.folded.value)
        viewModel.pick(named("studio"))
        assertEquals(true, folds.folded.value)
        assertEquals(true, viewModel.folded.value)
        assertEquals("start-studio.bat", viewModel.form.value.command)
        viewModel.fold(false)
        assertEquals(false, folds.folded.value)
    }

    @Test
    fun `opens folded when it was left folded`() {
        folds.folded.value = true
        assertEquals(true, viewModel().folded.value)
    }

    @Test
    fun `keeps the hidden folders closed until asked`() {
        val viewModel = viewModel()
        assertEquals(false, viewModel.hiddenOpen.value)
        viewModel.openHidden(true)
        assertEquals(true, viewModel.hiddenOpen.value)
    }
}

private class FakeFoldStore : FoldStore {
    override val folded = MutableStateFlow(false)

    override suspend fun save(folded: Boolean) {
        this.folded.value = folded
    }
}

private class FakePcLink : PcLink {
    override val state = MutableStateFlow<PcLinkState>(PcLinkState.Connecting)

    /** The scan's answer, once given. */
    val scanned = CompletableDeferred<ScanAnswer>()

    /** The folders asked to be hidden (true) or shown, in order. */
    val hidings = mutableListOf<Pair<String, Boolean>>()
    private var answer = CompletableDeferred<CommandAnswer>()

    /** Answers the command waiting for one. */
    fun answer(answer: CommandAnswer) {
        this.answer.complete(answer)
        this.answer = CompletableDeferred()
    }

    override suspend fun scan(): ScanAnswer = scanned.await()

    override suspend fun setFolderHidden(
        folder: String,
        hidden: Boolean,
    ): CommandAnswer {
        hidings += example(folder) to hidden
        return answer.await()
    }

    // The folder's name, as the tests name it.
    private fun example(folder: String) = folder.substringAfterLast('\\')

    // Not used by the Add project screen's hiding and folding.
    override suspend fun start(projectId: String): CommandAnswer = error("not used here")

    override suspend fun stop(projectId: String): CommandAnswer = error("not used here")

    override suspend fun addProject(
        name: String,
        folder: String,
        command: String,
    ): CommandAnswer = error("not used here")

    override suspend fun addProjectFolder(folder: String): CommandAnswer = error("not used here")

    override suspend fun removeProjectFolder(folder: String): CommandAnswer = error("not used here")

    override suspend fun editProject(
        projectId: String,
        name: String,
        command: String,
    ): CommandAnswer = error("not used here")

    override suspend fun reorderProjects(projectIds: List<String>): CommandAnswer = error("not used here")

    override suspend fun removeProject(projectId: String): CommandAnswer = error("not used here")
}
