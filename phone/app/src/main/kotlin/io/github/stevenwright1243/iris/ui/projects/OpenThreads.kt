package io.github.stevenwright1243.iris.ui.projects

import android.content.Intent
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

// A tap on a T3 Code thread's notification opens Iris on the projects screen
// with T3 Code's dropdown already open (the user's ask, 2026-12-12), rather
// than the thread's own page: the notification's intent carries this extra,
// MainActivity hands it here, the navigation goes back to the projects
// screen, and T3 Code's row opens its dropdown and says it's done.
object OpenThreads {
    /** The extra a notification's intent carries to ask for it. */
    const val EXTRA = "io.github.stevenwright1243.iris.OPEN_THREADS"

    private val askedNow = MutableStateFlow(false)

    /** Whether the dropdown has been asked for and not yet opened. */
    val asked: StateFlow<Boolean> = askedNow.asStateFlow()

    /** Asks for the dropdown if [intent] carries the extra. */
    fun take(intent: Intent?) {
        if (intent?.getBooleanExtra(EXTRA, false) == true) askedNow.value = true
    }

    /** The dropdown is open: the ask is answered. */
    fun opened() {
        askedNow.value = false
    }
}
