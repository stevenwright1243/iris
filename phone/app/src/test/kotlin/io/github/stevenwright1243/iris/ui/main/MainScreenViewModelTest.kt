package io.github.stevenwright1243.iris.ui.main

import io.github.stevenwright1243.iris.data.DataRepository
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Before
import org.junit.Test

// `viewModelScope` runs on Android's main thread, which a plain JVM test
// doesn't have, so each test swaps in a test dispatcher for it.
@OptIn(ExperimentalCoroutinesApi::class)
class MainScreenViewModelTest {
    private val repository = FakeDataRepository()

    @Before
    fun useTestMainDispatcher() = Dispatchers.setMain(UnconfinedTestDispatcher())

    @After
    fun restoreMainDispatcher() = Dispatchers.resetMain()

    @Test
    fun `is loading until the repository has data`() {
        val viewModel = MainScreenViewModel(repository)
        assertEquals(MainScreenUiState.Loading, viewModel.uiState.value)
    }

    @Test
    fun `shows the repository's data, and its changes`() =
        runTest {
            val viewModel = MainScreenViewModel(repository)
            // `stateIn(WhileSubscribed)` reads the repository only while
            // something collects the state, as the screen does.
            backgroundScope.launch(UnconfinedTestDispatcher(testScheduler)) { viewModel.uiState.collect {} }

            repository.data.emit(listOf("mobile novels"))
            assertEquals(MainScreenUiState.Success(listOf("mobile novels")), viewModel.uiState.value)

            repository.data.emit(listOf("mobile novels", "hermit purple"))
            assertEquals(MainScreenUiState.Success(listOf("mobile novels", "hermit purple")), viewModel.uiState.value)
        }
}

private class FakeDataRepository : DataRepository {
    override val data = MutableSharedFlow<List<String>>()
}
