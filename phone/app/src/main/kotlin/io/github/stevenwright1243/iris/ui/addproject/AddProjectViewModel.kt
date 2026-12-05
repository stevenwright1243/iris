package io.github.stevenwright1243.iris.ui.addproject

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import io.github.stevenwright1243.iris.data.Candidate
import io.github.stevenwright1243.iris.data.CommandAnswer
import io.github.stevenwright1243.iris.data.FoldStore
import io.github.stevenwright1243.iris.data.FolderListing
import io.github.stevenwright1243.iris.data.PcLink
import io.github.stevenwright1243.iris.data.ScanAnswer
import io.github.stevenwright1243.iris.data.addProject
import io.github.stevenwright1243.iris.data.setFolderHidden
import io.github.stevenwright1243.iris.ui.folderbrowser.FolderBrowser
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

// Holds the Add project screen's state: what the PC app found in its project
// folders (folded away or not, some hidden), the form being filled in (from
// a found folder, picked in the folder browser, or typed), and adding it.
// Kept in a ViewModel so it all survives a rotation.
class AddProjectViewModel(
    private val pcLink: PcLink,
    private val foldStore: FoldStore,
) : ViewModel() {
    private val _found = MutableStateFlow<Found>(Found.Looking)

    /** What the PC app found to add. */
    val found: StateFlow<Found> = _found.asStateFlow()

    /**
     * Whether the found list is folded away, as the user last left it.
     * (`stateIn`: the store's flow, kept as a current value while the
     * screen's open; false until it's read.)
     */
    val folded: StateFlow<Boolean> =
        foldStore.folded.stateIn(viewModelScope, SharingStarted.Eagerly, false)

    private val _hiddenOpen = MutableStateFlow(false)

    /** Whether the hidden folders are shown (under Hidden), to show one again. */
    val hiddenOpen: StateFlow<Boolean> = _hiddenOpen.asStateFlow()

    private val _form = MutableStateFlow(Form())

    /** The project being added, as filled in so far. */
    val form: StateFlow<Form> = _form.asStateFlow()

    private val _message = MutableStateFlow<String?>(null)

    /** A message to show once (why adding didn't work); null when there's none. */
    val message: StateFlow<String?> = _message.asStateFlow()

    private val _added = MutableStateFlow(false)

    /** Whether the project has been added (the screen then closes). */
    val added: StateFlow<Boolean> = _added.asStateFlow()

    init {
        scan()
    }

    /** Asks the PC app again what it could add. */
    fun scan() {
        _found.value = Found.Looking
        viewModelScope.launch {
            _found.value =
                when (val answer = pcLink.scan()) {
                    is ScanAnswer.Found -> Found.Candidates(answer.candidates)
                    is ScanAnswer.NotDone -> Found.NotDone(answer.message)
                }
        }
    }

    /**
     * Fills the form from a found folder: its name, and its first command.
     * The found list then folds away, bringing the form into view.
     */
    fun pick(candidate: Candidate) {
        _form.value =
            Form(
                name = candidate.name,
                folder = candidate.folder,
                command = candidate.commands.firstOrNull().orEmpty(),
                choices = candidate.commands,
            )
        fold(true)
    }

    /** Folds the found list away, or opens it; remembered for next time. */
    fun fold(folded: Boolean) {
        viewModelScope.launch { foldStore.save(folded) }
    }

    /** Shows or closes the hidden folders. */
    fun openHidden(open: Boolean) {
        _hiddenOpen.value = open
    }

    /**
     * Hides a found folder (kept by the PC app, so it stays hidden), or
     * shows it again. It moves once the PC app has saved it.
     */
    fun setHidden(
        candidate: Candidate,
        hidden: Boolean,
    ) {
        viewModelScope.launch {
            when (val answer = pcLink.setFolderHidden(candidate.folder, hidden)) {
                is CommandAnswer.Done -> {
                    _found.update { found ->
                        if (found !is Found.Candidates) return@update found
                        Found.Candidates(
                            found.candidates.map {
                                if (it.folder == candidate.folder) it.copy(hidden = hidden) else it
                            },
                        )
                    }
                }

                is CommandAnswer.NotDone -> {
                    _message.value = answer.message
                }
            }
        }
    }

    /** The folder browser, to pick the project's folder by tapping through the PC's. */
    val browser = FolderBrowser(pcLink, viewModelScope)

    /** Opens the folder browser at the folder in the form, or at the drives if there's none. */
    fun browse() = browser.open(_form.value.folder)

    /**
     * Fills the form from the folder picked in the browser: its path, its
     * name, and the commands found in it (the first chosen, unless there are
     * none, when what's typed stays). The browser then closes.
     */
    fun useFolder(listing: FolderListing) {
        _form.update {
            it.copy(
                name = listing.folder.trimEnd('\\').substringAfterLast('\\'),
                folder = listing.folder,
                command = listing.commands.firstOrNull() ?: it.command,
                choices = listing.commands,
            )
        }
        browser.close()
    }

    /** The form as the user has changed it. */
    fun edit(form: Form) {
        _form.value = form
    }

    /** Adds the project in the form. A second tap while it's being added does nothing. */
    fun add() {
        val form = _form.value
        if (form.adding || !form.canAdd) return
        _form.update { it.copy(adding = true) }
        viewModelScope.launch {
            when (val answer = pcLink.addProject(form.name.trim(), form.folder.trim(), form.command.trim())) {
                is CommandAnswer.Done -> {
                    _added.value = true
                }

                is CommandAnswer.NotDone -> {
                    _message.value = answer.message
                    _form.update { it.copy(adding = false) }
                }
            }
        }
    }

    /** The screen has shown [message]. */
    fun messageShown() {
        _message.value = null
    }
}

/** What the PC app found to add. */
sealed interface Found {
    data object Looking : Found

    data class Candidates(
        val candidates: List<Candidate>,
    ) : Found

    /** It couldn't look: why, in the PC app's words or the network's. */
    data class NotDone(
        val message: String,
    ) : Found
}

/** The project being added. A blank name means the folder's name. */
data class Form(
    val name: String = "",
    val folder: String = "",
    val command: String = "",
    /** The commands to choose from, when the folder was picked from those found. */
    val choices: List<String> = emptyList(),
    /** Sent to the PC app, and not answered yet. */
    val adding: Boolean = false,
) {
    /** Whether there's enough to send: a folder and a command. */
    val canAdd get() = folder.isNotBlank() && command.isNotBlank()
}
