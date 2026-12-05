package io.github.stevenwright1243.iris.ui.addproject

import io.github.stevenwright1243.iris.data.CommandAnswer
import io.github.stevenwright1243.iris.data.ContractExamples
import io.github.stevenwright1243.iris.data.FoldStore
import io.github.stevenwright1243.iris.data.FolderListing
import io.github.stevenwright1243.iris.data.FullState
import io.github.stevenwright1243.iris.data.ListingAnswer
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

// The Add project screen's state holder: folding the found list, hiding and
// showing found folders, and picking a folder in the folder browser. The PC
// app is a fake that answers when told; the found folders are the contract's
// candidates example (notes hidden).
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

    // The folder browser, on the PC of the contract's folder listings, and
    // studio in its project folder (with two launchers).
    private val drives = ContractExamples.message("folder-listing-drives.json") as FolderListing
    private val projects = ContractExamples.message("folder-listing.json") as FolderListing
    private val studio =
        FolderListing(
            folder = "C:\\Iris-test\\projects\\studio",
            parent = "C:\\Iris-test\\projects",
            commands = listOf("start-studio.bat", "powershell -NoProfile -File serve.ps1"),
        )

    private fun browsable() =
        viewModel().also {
            for (listing in listOf(drives, projects, studio)) {
                link.listings[listing.folder] = ListingAnswer.Listed(listing)
            }
        }

    private fun AddProjectViewModel.shown() =
        browser.state.value
            ?.listing
            ?.folder

    @Test
    fun `browses from the drives into a folder, and fills the form from it`() {
        val viewModel = browsable()
        viewModel.browse()
        assertEquals("", viewModel.shown())
        assertEquals(
            false,
            viewModel.browser.state.value
                ?.canUse,
        )
        viewModel.browser.go(projects.folder)
        viewModel.browser.go(studio.folder)
        assertEquals(
            true,
            viewModel.browser.state.value
                ?.canUse,
        )

        viewModel.useFolder(studio)
        assertEquals(null, viewModel.browser.state.value)
        assertEquals(
            Form(
                name = "studio",
                folder = studio.folder,
                command = "start-studio.bat",
                choices = studio.commands,
            ),
            viewModel.form.value,
        )
    }

    @Test
    fun `opens at the folder typed, and keeps the command typed when the folder has none`() {
        val viewModel = browsable()
        viewModel.edit(Form(folder = projects.folder, command = "npm run dev"))
        viewModel.browse()
        assertEquals(projects.folder, viewModel.shown())
        viewModel.useFolder(projects)
        assertEquals("npm run dev", viewModel.form.value.command)
        assertEquals("projects", viewModel.form.value.name)
    }

    @Test
    fun `opens at the drives, saying why, when the folder typed isn't there`() {
        val viewModel = browsable()
        viewModel.edit(Form(folder = "C:\\Iris-test\\gone"))
        viewModel.browse()
        assertEquals("", viewModel.shown())
        assertEquals(
            NO_SUCH_FOLDER,
            viewModel.browser.state.value
                ?.message,
        )
    }

    @Test
    fun `stays where it is, saying why, when a folder can't be opened`() {
        val viewModel = browsable()
        viewModel.browse()
        viewModel.browser.go("C:\\System Volume Information")
        assertEquals("", viewModel.shown())
        assertEquals(
            NO_SUCH_FOLDER,
            viewModel.browser.state.value
                ?.message,
        )
        viewModel.browser.go(projects.folder)
        assertEquals(
            null,
            viewModel.browser.state.value
                ?.message,
        )
    }
}

private const val NO_SUCH_FOLDER = "That folder doesn't exist on the PC."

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

    /** The folders the PC has, by path; any other can't be listed. */
    val listings = mutableMapOf<String, ListingAnswer>()

    override suspend fun listFolder(folder: String): ListingAnswer =
        listings[folder] ?: ListingAnswer.NotDone(NO_SUCH_FOLDER)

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

    override suspend fun setThreadWatch(on: Boolean): CommandAnswer = error("not used here")

    override suspend fun settleThread(threadId: String): CommandAnswer = error("not used here")
}
