package io.github.stevenwright1243.iris.ui.settings

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import io.github.stevenwright1243.iris.data.PcAddressStore
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch

// Holds the Settings screen's state: the saved PC address, and saving a new
// one.
class SettingsViewModel(
    private val store: PcAddressStore,
) : ViewModel() {
    /** The saved address; null until it's been read (or if none is saved). */
    val savedAddress: StateFlow<String?> =
        store.address.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), null)

    fun save(address: String) {
        viewModelScope.launch { store.save(address) }
    }
}
