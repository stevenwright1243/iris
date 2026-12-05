package io.github.stevenwright1243.iris.ui.editproject

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import io.github.stevenwright1243.iris.data.CommandAnswer
import io.github.stevenwright1243.iris.data.PcLink
import io.github.stevenwright1243.iris.data.PcLinkState
import io.github.stevenwright1243.iris.data.ProjectState
import io.github.stevenwright1243.iris.data.editProject
import io.github.stevenwright1243.iris.data.isWebAddress
import io.github.stevenwright1243.iris.data.removeProject
import io.github.stevenwright1243.iris.data.reorderProjects
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.onEach
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch

// Holds the Edit project screen's state: the project as the PC app has it
// now (live, so moving it up or down shows straight away), the form for its
// name and command (filled in once, then the user's), and the commands that
// change it: save, move, remove.
class EditProjectViewModel(
    private val pcLink: PcLink,
    private val projectId: String,
) : ViewModel() {
    // The list's ids in order, from the latest full state: what a move
    // rearranges.
    private var orderedIds = emptyList<String>()

    private val _form = MutableStateFlow<EditForm?>(null)

    /**
     * The name and command being edited; null until the project is first
     * seen. Filled in once only: later changes from the PC don't overwrite
     * what the user is typing.
     */
    val form: StateFlow<EditForm?> = _form.asStateFlow()

    /** The project as the PC app has it now (`onEach`: the form is filled from the first). */
    val target: StateFlow<Target> =
        pcLink.state
            .map(::targetOf)
            .onEach { target ->
                if (target is Target.Here && _form.value == null) {
                    _form.value = EditForm(target.name, target.command, target.webAddress)
                }
            }.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), Target.Loading)

    private val _busy = MutableStateFlow(false)

    /** A change has been sent and not answered yet: the buttons wait. */
    val busy: StateFlow<Boolean> = _busy.asStateFlow()

    private val _message = MutableStateFlow<String?>(null)

    /** A message to show once (why a change didn't work); null when there's none. */
    val message: StateFlow<String?> = _message.asStateFlow()

    private val _done = MutableStateFlow(false)

    /** Saved or removed: the screen then closes. */
    val done: StateFlow<Boolean> = _done.asStateFlow()

    /** The form as the user has changed it. */
    fun edit(form: EditForm) {
        _form.value = form
    }

    /** Saves the name, command and web address, then closes. */
    fun save() {
        val form = _form.value ?: return
        if (!form.canSave) return
        send(closes = true) {
            pcLink.editProject(projectId, form.name.trim(), form.command.trim(), form.webAddress.trim())
        }
    }

    /** Moves the project one place up the list. */
    fun moveUp() = move(-1)

    /** Moves the project one place down the list. */
    fun moveDown() = move(1)

    private fun move(by: Int) {
        val from = orderedIds.indexOf(projectId)
        val to = from + by
        if (from < 0 || to !in orderedIds.indices) return
        // Swaps it with its neighbour.
        val reordered = orderedIds.toMutableList().apply { add(to, removeAt(from)) }
        send(closes = false) { pcLink.reorderProjects(reordered) }
    }

    /** Takes the project off the list (the screen asks first), then closes. */
    fun remove() = send(closes = true) { pcLink.removeProject(projectId) }

    // Sends a change, one at a time. A refusal is said; otherwise the screen
    // closes if `closes`, or the change shows through the PC link's state.
    private fun send(
        closes: Boolean,
        change: suspend () -> CommandAnswer,
    ) {
        if (_busy.value) return
        _busy.value = true
        viewModelScope.launch {
            // `finally`: the buttons come back however the send ends.
            try {
                when (val answer = change()) {
                    is CommandAnswer.Done -> if (closes) _done.value = true
                    is CommandAnswer.NotDone -> _message.value = answer.message
                }
            } finally {
                _busy.value = false
            }
        }
    }

    /** The screen has shown [message]. */
    fun messageShown() {
        _message.value = null
    }

    private fun targetOf(link: PcLinkState): Target {
        if (link !is PcLinkState.Connected) {
            return if (link is PcLinkState.Connecting) Target.Loading else Target.Offline
        }
        val projects = link.state.projects.sortedBy { it.order }
        orderedIds = projects.map { it.id }
        val index = orderedIds.indexOf(projectId)
        if (index < 0) return Target.Gone
        val project = projects[index]
        return Target.Here(
            name = project.name,
            folder = project.folder,
            command = project.command,
            webAddress = project.webAddress.orEmpty(),
            running = project.state in RUNNING,
            position = index,
            count = projects.size,
        )
    }

    private companion object {
        // The states in which removing leaves something running on the PC.
        val RUNNING = setOf(ProjectState.Running, ProjectState.Starting, ProjectState.Stopping)
    }
}

/** The project being edited, as the PC app has it. */
sealed interface Target {
    data object Loading : Target

    /** Not connected to the PC app just now. */
    data object Offline : Target

    /** Not on the PC app's list any more (removed, perhaps at the PC). */
    data object Gone : Target

    data class Here(
        val name: String,
        val folder: String,
        val command: String,
        /** The page it serves; empty if it has none. */
        val webAddress: String,
        /** Running (or starting or stopping) on the PC: removing it won't stop it. */
        val running: Boolean,
        /** Its place in the list, from 0. */
        val position: Int,
        val count: Int,
    ) : Target {
        val canMoveUp get() = position > 0
        val canMoveDown get() = position < count - 1
    }
}

/**
 * The name, command and web address being edited. A blank name means the
 * folder's name; a blank web address, none (no Open button).
 */
data class EditForm(
    val name: String,
    val command: String,
    val webAddress: String = "",
) {
    /** The web address can't be saved as typed: not blank, and not a web page's. */
    val badWebAddress get() = webAddress.isNotBlank() && !isWebAddress(webAddress.trim())

    val canSave get() = command.isNotBlank() && !badWebAddress
}
