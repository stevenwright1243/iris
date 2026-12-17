package io.github.stevenwright1243.iris.picture

import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/** A window's place on the screen, in pixels (left and top in, right and bottom out). */
data class ScreenBox(
    val left: Int,
    val top: Int,
    val right: Int,
    val bottom: Int,
) {
    val width get() = right - left
    val height get() = bottom - top
}

/**
 * One window on the screen as [CoverWatchService] sees it: an app's or the
 * keyboard's. [layer] orders them, higher in front; [mine] says it's Iris's.
 */
data class SeenWindow(
    val box: ScreenBox,
    val layer: Int,
    val mine: Boolean,
)

/**
 * The windows on the screen, from Iris's accessibility service
 * ([CoverWatchService]), for the picture page: in split screen, the app
 * below slides up over Iris for its keyboard, and One UI tells Iris nothing
 * (the user's video, 2026-12-09). All on the main thread.
 */
object ScreenWindows {
    private val onNow = MutableStateFlow(false)
    private val seenNow = MutableStateFlow<List<SeenWindow>?>(null)

    /** Whether the service is switched on in Android's settings and running. */
    val on: StateFlow<Boolean> = onNow.asStateFlow()

    /** The windows last seen, while someone [watch]es and the service is on; null otherwise. */
    val seen: StateFlow<List<SeenWindow>?> = seenNow.asStateFlow()

    private var watchers = 0
    private var look: (() -> Unit)? = null
    private var readTitle: (() -> String?)? = null

    /** A fresh look only when a thread finishes. Never keep the title after that look. */
    fun viewedT3Thread(): String? = readTitle?.invoke()

    /** Whether anyone wants the windows: the service looks only then. */
    internal val wanted get() = watchers > 0

    /** Starts watching the windows (a look at once) until the answer is closed. */
    fun watch(): AutoCloseable {
        watchers++
        look?.invoke()
        var open = true
        return AutoCloseable {
            if (open) {
                open = false
                watchers--
                if (watchers == 0) seenNow.value = null
            }
        }
    }

    internal fun serviceStarted(
        threadTitle: () -> String?,
        lookNow: () -> Unit,
    ) {
        readTitle = threadTitle
        look = lookNow
        onNow.value = true
        if (wanted) lookNow()
    }

    internal fun serviceStopped() {
        readTitle = null
        look = null
        onNow.value = false
        seenNow.value = null
    }

    internal fun saw(windows: List<SeenWindow>) {
        if (wanted) seenNow.value = windows
    }
}

/**
 * How much of [window] (Iris's, on the screen) is in sight, in pixels down
 * from its top: all of it, unless a window in front of Iris's (another
 * app's, or the keyboard) lies over its foot, across at least half its
 * width and down past its bottom; then down to the highest such window's
 * top. Windows only beside it, or over its top (the status bar isn't
 * counted anyway), leave it whole. With no window of Iris's seen, all of it.
 */
fun shownHeight(
    window: ScreenBox,
    seen: List<SeenWindow>,
): Int {
    val myLayer = seen.filter { it.mine }.maxOfOrNull { it.layer } ?: return window.height
    val coverTop =
        seen
            .filter { !it.mine && it.layer > myLayer && it.box.coversFootOf(window) }
            .minOfOrNull { it.box.top } ?: return window.height
    return (coverTop - window.top).coerceIn(0, window.height)
}

private fun ScreenBox.coversFootOf(window: ScreenBox): Boolean {
    val across = minOf(right, window.right) - maxOf(left, window.left)
    return across * 2 >= window.width && top < window.bottom && bottom >= window.bottom
}
