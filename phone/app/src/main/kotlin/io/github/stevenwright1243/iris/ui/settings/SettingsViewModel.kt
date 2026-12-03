package io.github.stevenwright1243.iris.ui.settings

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import io.github.stevenwright1243.iris.data.CommandAnswer
import io.github.stevenwright1243.iris.data.FolderListing
import io.github.stevenwright1243.iris.data.PcAddressStore
import io.github.stevenwright1243.iris.data.PcLink
import io.github.stevenwright1243.iris.data.PcLinkState
import io.github.stevenwright1243.iris.data.ThreadNoticeStore
import io.github.stevenwright1243.iris.data.WarningSettingStore
import io.github.stevenwright1243.iris.ui.folderbrowser.FolderBrowser
import io.github.stevenwright1243.iris.watch.WarningWatch
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch

// Holds the Settings screen's state: the saved PC address, and saving a new
// one; whether warnings come as notifications, and whether thread news
// comes silently; and the PC app's project folders, adding and removing
// them.
class SettingsViewModel(
    private val store: PcAddressStore,
    private val pcLink: PcLink,
    private val warningSetting: WarningSettingStore,
    private val warningWatch: WarningWatch,
    private val threadNotices: ThreadNoticeStore,
) : ViewModel() {
    /** Whether thread news comes silently: no sound, vibration or pop-up. */
    val threadsSilent: StateFlow<Boolean> =
        threadNotices.silent.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), false)

    /** Makes thread news silent, or not; the next notification follows it. */
    fun setThreadsSilent(silent: Boolean) {
        viewModelScope.launch { threadNotices.saveSilent(silent) }
    }

    /** Whether a shortcut's warning comes as a notification (the background watch). */
    val warnInNotification: StateFlow<Boolean> =
        warningSetting.enabled.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), false)

    /** Turns warnings as notifications on or off; on starts the watch if there's something to watch. */
    fun setWarnInNotification(enabled: Boolean) {
        viewModelScope.launch {
            warningSetting.save(enabled)
            if (enabled) warningWatch.keepWatching(forThreads = false)
        }
    }

    /** Says why warnings can't be turned on ([text]: Android refused notifications). */
    fun notificationsRefused(text: String) {
        _message.value = text
    }

    /** The saved address; null until it's been read (or if none is saved). */
    val savedAddress: StateFlow<String?> =
        store.address.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), null)

    /**
     * The PC app's project folders; null while it isn't connected. (`as?`
     * gives null when the state isn't Connected, and `?.` then stops there.)
     */
    val projectFolders: StateFlow<List<String>?> =
        pcLink.state
            .map { (it as? PcLinkState.Connected)?.state?.projectFolders }
            .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), null)

    private val _message = MutableStateFlow<String?>(null)

    /** A message to show once (why a change didn't work); null when there's none. */
    val message: StateFlow<String?> = _message.asStateFlow()

    fun save(address: String) {
        viewModelScope.launch { store.save(address) }
    }

    /** Asks the PC app to look in another folder for projects. */
    fun addProjectFolder(folder: String) = change { pcLink.addProjectFolder(folder.trim()) }

    /** The folder browser, to pick a project folder by tapping through the PC's. */
    val browser = FolderBrowser(pcLink, viewModelScope)

    /** Opens the folder browser at the drives. */
    fun browse() = browser.open("")

    /** Adds the folder picked in the browser as a project folder, and closes the browser. */
    fun useFolder(listing: FolderListing) {
        addProjectFolder(listing.folder)
        browser.close()
    }

    /** Asks the PC app to stop looking in a project folder. */
    fun removeProjectFolder(folder: String) = change { pcLink.removeProjectFolder(folder) }

    // Sends a change; the new folders show through the PC link's state, so
    // only a refusal needs saying. (`suspend () -> ...`: a function that may
    // wait on the network.)
    private fun change(send: suspend () -> CommandAnswer) {
        viewModelScope.launch {
            val answer = send()
            if (answer is CommandAnswer.NotDone) _message.value = answer.message
        }
    }

    /** The screen has shown [message]. */
    fun messageShown() {
        _message.value = null
    }
}
