package io.github.stevenwright1243.iris.ui.main

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import io.github.stevenwright1243.iris.data.DataRepository
import io.github.stevenwright1243.iris.ui.main.MainScreenUiState.Success
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.catch
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.stateIn

// Holds the main screen's state, surviving screen rotations (a ViewModel
// outlives the screen's composables). The screen reads `uiState`.
class MainScreenViewModel(
    dataRepository: DataRepository,
) : ViewModel() {
    // The repository's data as screen states: each list becomes `Success`, a
    // failure becomes `Error`. `stateIn` turns the stream into a state that
    // starts as `Loading`, and reads the repository only while the screen
    // collects it (plus 5 s, so a rotation doesn't restart it).
    val uiState: StateFlow<MainScreenUiState> =
        dataRepository.data
            .map<List<String>, MainScreenUiState>(::Success)
            .catch { emit(MainScreenUiState.Error(it)) }
            .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), MainScreenUiState.Loading)
}

// What the main screen can show. `sealed` means these three are the only
// kinds, so a `when` over them must handle each (MainScreen.kt does).
sealed interface MainScreenUiState {
    object Loading : MainScreenUiState

    data class Error(
        val throwable: Throwable,
    ) : MainScreenUiState

    data class Success(
        val data: List<String>,
    ) : MainScreenUiState
}
