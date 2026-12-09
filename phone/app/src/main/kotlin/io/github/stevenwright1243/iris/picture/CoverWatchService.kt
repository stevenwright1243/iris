package io.github.stevenwright1243.iris.picture

import android.accessibilityservice.AccessibilityService
import android.content.Intent
import android.graphics.Rect
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityWindowInfo

// When to look again after a change, in milliseconds: a keyboard's slide
// takes about a third of a second.
private val LOOK_AGAIN_MS = listOf(150L, 400L, 900L)

/**
 * Iris's accessibility service (the user's choice, 2026-12-09, over guessing
 * from Iris losing focus): it looks at where the apps' windows and the
 * keyboard are, and nothing in them but each app window's package, to tell
 * Iris's own window apart. Android 15's covered-window listener, tried
 * first (phone app 0.64.0), never saw the app below: SurfaceFlinger counts
 * a window with rounded corners as see-through (`LayerSnapshot`'s
 * `isOpaque`), and One UI rounds every split screen window's corners.
 *
 * Switched on by the user in Android's accessibility settings (Iris's
 * Settings has the way there); it looks only while the picture page wants
 * it ([ScreenWindows.watch]), on each change Android reports in the windows.
 */
class CoverWatchService : AccessibilityService() {
    private val bounds = Rect()
    private val main = Handler(Looper.getMainLooper())

    // Android's last report can come early in the app below's slide, with
    // none at its end (the user's video, phone app 0.70.1: Discord seen
    // 10 dp over Iris, not 160): so after each change, another look or
    // three as the slide settles, past Android's cached windows.
    private val lookAgain = Runnable { look(fresh = true) }

    override fun onServiceConnected() {
        ScreenWindows.serviceStarted { look(fresh = true) }
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent) {
        if (event.eventType != AccessibilityEvent.TYPE_WINDOWS_CHANGED) return
        look(fresh = false)
        main.removeCallbacks(lookAgain)
        for (delay in LOOK_AGAIN_MS) main.postDelayed(lookAgain, delay)
    }

    override fun onInterrupt() {}

    override fun onUnbind(intent: Intent?): Boolean {
        main.removeCallbacks(lookAgain)
        ScreenWindows.serviceStopped()
        return super.onUnbind(intent)
    }

    override fun onDestroy() {
        main.removeCallbacks(lookAgain)
        ScreenWindows.serviceStopped()
        super.onDestroy()
    }

    private fun look(fresh: Boolean) {
        if (!ScreenWindows.wanted) return
        // The windows are kept in a cache, renewed only on Android's reports.
        if (fresh && Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) clearCache()
        val seen =
            windows.mapNotNull { window ->
                val app =
                    when (window.type) {
                        AccessibilityWindowInfo.TYPE_APPLICATION -> true

                        AccessibilityWindowInfo.TYPE_INPUT_METHOD -> false

                        // The status bar, the split screen divider and the like
                        // never count as covering Iris.
                        else -> return@mapNotNull null
                    }
                window.getBoundsInScreen(bounds)
                SeenWindow(
                    ScreenBox(bounds.left, bounds.top, bounds.right, bounds.bottom),
                    window.layer,
                    mine = app && window.root?.packageName == packageName,
                )
            }
        ScreenWindows.saw(seen)
    }
}
