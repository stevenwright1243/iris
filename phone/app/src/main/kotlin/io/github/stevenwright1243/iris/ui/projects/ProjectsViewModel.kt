package io.github.stevenwright1243.iris.ui.projects

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import io.github.stevenwright1243.iris.data.PcLink
import io.github.stevenwright1243.iris.data.PcLinkState
import io.github.stevenwright1243.iris.data.ProjectState
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.stateIn

// Holds the projects screen's state, surviving screen rotations (a ViewModel
// outlives the screen's composables). It turns the PC link's state into what
// the screen shows; the screen itself only draws it.
class ProjectsViewModel(
    pcLink: PcLink,
) : ViewModel() {
    // `stateIn` turns the stream into a state that starts as `Loading`, and
    // reads the PC link (so keeps the connection open) only while the screen
    // collects it, plus 5 s so a rotation doesn't reconnect.
    val uiState: StateFlow<ProjectsUiState> =
        pcLink.state
            .map(::uiStateOf)
            .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), ProjectsUiState.Loading)

    private fun uiStateOf(link: PcLinkState): ProjectsUiState =
        when (link) {
            PcLinkState.NoPcAddress -> {
                ProjectsUiState.NeedsPcAddress
            }

            PcLinkState.Connecting -> {
                ProjectsUiState.Loading
            }

            is PcLinkState.Connected -> {
                ProjectsUiState.Projects(
                    link.state.projects
                        .sortedBy { it.order }
                        .map { ProjectRow(it.id, it.name, it.state) },
                )
            }

            is PcLinkState.Refused -> {
                ProjectsUiState.Refused(link.message)
            }

            is PcLinkState.Unreachable -> {
                ProjectsUiState.Unreachable(link.reason)
            }
        }
}

/** One line of the list. */
data class ProjectRow(
    val id: String,
    val name: String,
    val state: ProjectState,
)

// What the projects screen can show. `sealed` means these are the only
// kinds, so a `when` over them must handle each (ProjectsScreen.kt does).
sealed interface ProjectsUiState {
    data object Loading : ProjectsUiState

    /** No PC address yet: the screen points to Settings. */
    data object NeedsPcAddress : ProjectsUiState

    data class Projects(
        val projects: List<ProjectRow>,
    ) : ProjectsUiState

    data class Refused(
        val message: String,
    ) : ProjectsUiState

    data class Unreachable(
        val reason: String,
    ) : ProjectsUiState
}
