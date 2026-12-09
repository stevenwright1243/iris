package io.github.stevenwright1243.iris.picture

import android.accessibilityservice.AccessibilityService
import android.content.Intent
import android.graphics.Rect
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityWindowInfo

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

    override fun onServiceConnected() {
        ScreenWindows.serviceStarted(::look)
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent) {
        if (event.eventType == AccessibilityEvent.TYPE_WINDOWS_CHANGED) look()
    }

    override fun onInterrupt() {}

    override fun onUnbind(intent: Intent?): Boolean {
        ScreenWindows.serviceStopped()
        return super.onUnbind(intent)
    }

    override fun onDestroy() {
        ScreenWindows.serviceStopped()
        super.onDestroy()
    }

    private fun look() {
        if (!ScreenWindows.wanted) return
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
