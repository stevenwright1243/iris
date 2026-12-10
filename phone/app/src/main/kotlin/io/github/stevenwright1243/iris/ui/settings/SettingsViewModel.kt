package io.github.stevenwright1243.iris.ui.settings

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import io.github.stevenwright1243.iris.data.CommandAnswer
import io.github.stevenwright1243.iris.data.DictationStyle
import io.github.stevenwright1243.iris.data.FolderListing
import io.github.stevenwright1243.iris.data.PcAddressStore
import io.github.stevenwright1243.iris.data.PcLink
import io.github.stevenwright1243.iris.data.PcLinkState
import io.github.stevenwright1243.iris.data.ThreadNoticeStore
import io.github.stevenwright1243.iris.data.WarningSettingStore
import io.github.stevenwright1243.iris.data.addProjectFolder
import io.github.stevenwright1243.iris.data.removeProjectFolder
import io.github.stevenwright1243.iris.data.setDictationStyle
import io.github.stevenwright1243.iris.data.setDictationWords
import io.github.stevenwright1243.iris.data.setThreadWatch
import io.github.stevenwright1243.iris.ui.folderbrowser.FolderBrowser
import io.github.stevenwright1243.iris.watch.WarningWatch
import io.github.stevenwright1243.iris.watch.threadSummary
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.onEach
import kotlinx.coroutines.flow.shareIn
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch

// Holds the Settings screen's state: the saved PC address, and saving a new
// one; whether warnings come as notifications; the PC app's thread watch
// (its switch), and whether its news comes silently; and the PC app's
// project folders, adding and removing them.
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

    /** Says why dictation can't be turned on ([text]: Android refused the mic). */
    fun micRefused(text: String) {
        _message.value = text
    }

    /** Says why warnings can't be turned on ([text]: Android refused notifications). */
    fun notificationsRefused(text: String) {
        _message.value = text
    }

    /** The saved address; null until it's been read (or if none is saved). */
    val savedAddress: StateFlow<String?> =
        store.address.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), null)

    // What the thread watch's switch was last turned to, until the PC app's
    // new state shows it; null when no tap is waiting.
    private val pendingThreads = MutableStateFlow<Boolean?>(null)

    // Whether the thread watch is on in the full state last shown; null
    // while the PC app isn't connected.
    private var threadsOn: Boolean? = null

    // The PC link's state, read once for everything here that shows it
    // (each reader of `pcLink.state` would otherwise open a connection of
    // its own), and only while the screen shows, plus 5 s so a rotation
    // doesn't reconnect. `replay = 1`: a new reader gets the latest state
    // at once. `onEach` notes each state as it passes, first.
    private val link: SharedFlow<PcLinkState> =
        pcLink.state
            .onEach(::noteThreads)
            .shareIn(viewModelScope, SharingStarted.WhileSubscribed(5000), replay = 1)

    /**
     * The PC app's project folders; null while it isn't connected. (`as?`
     * gives null when the state isn't Connected, and `?.` then stops there.)
     */
    val projectFolders: StateFlow<List<String>?> =
        link
            .map { (it as? PcLinkState.Connected)?.state?.projectFolders }
            .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), null)

    /** The words for dictation to get right; null while the PC app isn't connected. */
    val dictationWords: StateFlow<List<String>?> =
        link
            .map { (it as? PcLinkState.Connected)?.state?.dictationWords }
            .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), null)

    /** How dictations are written; null while the PC app isn't connected. */
    val dictationStyle: StateFlow<DictationStyle?> =
        link
            .map { (it as? PcLinkState.Connected)?.state?.dictationStyle }
            .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), null)

    /** Has dictations written in [style]. */
    fun setDictationStyle(style: DictationStyle) = change { pcLink.setDictationStyle(style) }

    /** Keeps the words for dictation to get right: one a line in [lines]. */
    fun setDictationWords(lines: String) =
        change { pcLink.setDictationWords(lines.lines().map { it.trim() }.filter { it.isNotEmpty() }) }

    /**
     * The thread watch's switch: on as the PC app says, or as just asked
     * while a tap waits, with how T3 Code's threads stand once the PC app
     * says it's on. Null while the PC app isn't connected. (`combine`: a new
     * value whenever the PC link's state or the waiting tap changes.)
     */
    val threadWatch: StateFlow<ThreadWatchRow?> =
        combine(link, pendingThreads) { state, asked ->
            (state as? PcLinkState.Connected)?.state?.threadWatch?.let { watch ->
                ThreadWatchRow(
                    // `?:` gives the right-hand side when no tap is waiting.
                    on = asked ?: watch.on,
                    summary = if (watch.on) threadSummary(watch) else null,
                    problem = watch.problem,
                    canTap = asked == null,
                )
            }
        }.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), null)

    /**
     * Turns the PC app's thread watch on or off. The switch shows as asked
     * at once; a second tap before the PC app's new state shows does
     * nothing. Turned on, the background watch is asked for straight away,
     * so the news comes even if Iris is left from this screen.
     */
    fun setThreadWatch(on: Boolean) {
        if (pendingThreads.value != null) return
        pendingThreads.value = on
        viewModelScope.launch {
            when (val answer = pcLink.setThreadWatch(on)) {
                is CommandAnswer.NotDone -> {
                    pendingThreads.value = null
                    _message.value = answer.message
                }

                is CommandAnswer.Done -> {
                    if (answer.state.threadWatch.on) warningWatch.keepWatching(forThreads = true)
                    // Shown already: done. Otherwise the marker stays until
                    // the PC app's push shows it (`noteThreads`).
                    if (threadsOn == on) pendingThreads.value = null
                }
            }
        }
    }

    // Notes whether the thread watch is on as now shown, and drops the
    // marker of a tap whose result shows (or can't be waited on any longer:
    // the PC app is out of reach).
    private fun noteThreads(state: PcLinkState) {
        threadsOn = (state as? PcLinkState.Connected)?.state?.threadWatch?.on
        if (threadsOn == null || pendingThreads.value == threadsOn) pendingThreads.value = null
    }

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

/** The thread watch's switch in Settings, and how the threads stand. */
data class ThreadWatchRow(
    /** Whether the switch shows on. */
    val on: Boolean = false,
    /** How the threads stand, in a few words ("2 working"), while the watch is on; null while off. */
    val summary: String? = null,
    /** Why the PC app can't read T3 Code's threads, in its words; null when it can. */
    val problem: String? = null,
    /** Whether a tap does anything now. */
    val canTap: Boolean = false,
)
