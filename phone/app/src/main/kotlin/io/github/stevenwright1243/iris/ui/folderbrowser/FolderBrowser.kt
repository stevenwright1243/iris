package io.github.stevenwright1243.iris.ui.folderbrowser

import io.github.stevenwright1243.iris.data.FolderListing
import io.github.stevenwright1243.iris.data.ListingAnswer
import io.github.stevenwright1243.iris.data.PcLink
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

/**
 * The folder browser's state: tapping through the PC's drives and folders to
 * pick one, instead of typing its path. Not a ViewModel of its own: a screen's
 * ViewModel holds one (in its [scope]), so it survives a rotation with the
 * rest of that screen, and acts on the folder picked.
 */
class FolderBrowser(
    private val pcLink: PcLink,
    private val scope: CoroutineScope,
) {
    private val _state = MutableStateFlow<Browsing?>(null)

    /** Where the browser is; null while it's closed. */
    val state: StateFlow<Browsing?> = _state.asStateFlow()

    // The listing being fetched, dropped if another is asked for first.
    private var fetching: Job? = null

    /**
     * Opens the browser at [start] (blank: the drives). If that can't be
     * listed (a folder typed wrong, say), it opens at the drives instead,
     * saying why.
     */
    fun open(start: String) {
        _state.value = Browsing()
        list(start.trim(), startingAt = true)
    }

    /** Goes into [folder]. If it can't be listed, the browser stays where it is, saying why. */
    fun go(folder: String) = list(folder, startingAt = false)

    /** Asks again for the folder last asked for. */
    fun retry() {
        _state.value?.let { list(it.asked, startingAt = false) }
    }

    fun close() {
        fetching?.cancel()
        _state.value = null
    }

    private fun list(
        folder: String,
        startingAt: Boolean,
    ) {
        fetching?.cancel()
        _state.update { it?.copy(asked = folder, loading = true) }
        fetching =
            scope.launch {
                when (val answer = pcLink.listFolder(folder)) {
                    is ListingAnswer.Listed -> {
                        _state.update { it?.copy(listing = answer.listing, loading = false, message = null) }
                    }

                    is ListingAnswer.NotDone -> {
                        if (startingAt && folder.isNotEmpty()) {
                            listDrivesAfter(answer.message)
                        } else {
                            _state.update { it?.copy(loading = false, message = answer.message) }
                        }
                    }
                }
            }
    }

    // The drives, after the starting folder couldn't be listed: its reason
    // stays shown with them.
    private suspend fun listDrivesAfter(reason: String) {
        _state.update { it?.copy(asked = "", loading = true) }
        val answer = pcLink.listFolder("")
        _state.update {
            when (answer) {
                is ListingAnswer.Listed -> it?.copy(listing = answer.listing, loading = false, message = reason)
                is ListingAnswer.NotDone -> it?.copy(loading = false, message = answer.message)
            }
        }
    }
}

/** The open folder browser. */
data class Browsing(
    /** The folder shown; null until the first listing comes. */
    val listing: FolderListing? = null,
    /** The folder last asked for (`""`: the drives), for Try again. */
    val asked: String = "",
    /** Waiting for a listing. */
    val loading: Boolean = true,
    /** Why the last folder asked for couldn't be listed; null when it could. */
    val message: String? = null,
) {
    /** Whether the folder shown can be picked: there is one, and it isn't the drives. */
    val canUse get() = !loading && !listing?.folder.isNullOrEmpty()
}
