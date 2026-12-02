package io.github.stevenwright1243.iris.ui.addproject

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import io.github.stevenwright1243.iris.data.Candidate
import io.github.stevenwright1243.iris.data.CommandAnswer
import io.github.stevenwright1243.iris.data.PcLink
import io.github.stevenwright1243.iris.data.ScanAnswer
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

// Holds the Add project screen's state: what the PC app found in its project
// folders, the form being filled in (from a found folder, or typed), and
// adding it. Kept in a ViewModel so it all survives a rotation.
class AddProjectViewModel(
    private val pcLink: PcLink,
) : ViewModel() {
    private val _found = MutableStateFlow<Found>(Found.Looking)

    /** What the PC app found to add. */
    val found: StateFlow<Found> = _found.asStateFlow()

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

    /** Fills the form from a found folder: its name, and its first command. */
    fun pick(candidate: Candidate) {
        _form.value =
            Form(
                name = candidate.name,
                folder = candidate.folder,
                command = candidate.commands.firstOrNull().orEmpty(),
                choices = candidate.commands,
            )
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
