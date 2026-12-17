package io.github.stevenwright1243.iris.picture

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.InputMethod
import android.content.Intent
import android.graphics.Rect
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityWindowInfo
import android.view.inputmethod.EditorInfo
import androidx.annotation.RequiresApi
import io.github.stevenwright1243.iris.dictation.DictationOverlay

// When to look again after a change, in milliseconds: a keyboard's slide
// takes about a third of a second.
private val LOOK_AGAIN_MS = listOf(150L, 400L, 900L)

// A keyboard's window shorter than this, in dp, is only a strip left behind
// (a toolbar for a real keyboard), not one to type on.
private const val LEAST_KEYBOARD_DP = 100

/**
 * Iris's one accessibility service. (It keeps its first
 * name: Android would take another for a new service, and the user would
 * have to switch it on again.)
 *
 * The picture page in split screen (the user's choice, 2026-12-09, over
 * guessing from Iris losing focus): it looks at where the apps' windows and
 * the keyboard are, and nothing in them but each app window's package, to
 * tell Iris's own window apart. Android 15's covered-window listener, tried
 * first (phone app 0.64.0), never saw the app below: SurfaceFlinger counts
 * a window with rounded corners as see-through (`LayerSnapshot`'s
 * `isOpaque`), and One UI rounds every split screen window's corners.
 *
 * And dictation ([DictationOverlay]; Android 13 and later), which floats
 * its button by the keyboard and types into the field in use.
 *
 * Switched on by the user in Android's accessibility settings (Iris's
 * Settings has the way there); it looks only while the picture page wants
 * it ([ScreenWindows.watch]) or dictation is on, on each change Android
 * reports in the windows. Separately, when a thread finishes, the thread
 * watch can ask once for the title in T3 Mobile's header.
 */
class CoverWatchService : AccessibilityService() {
    private val bounds = Rect()
    private val main = Handler(Looper.getMainLooper())

    // Null before Android 13.
    private var dictation: DictationOverlay? = null

    // Android's last report can come early in the app below's slide, with
    // none at its end (the user's video, phone app 0.70.1: Discord seen
    // 10 dp over Iris, not 160): so after each change, another look or
    // three as the slide settles, past Android's cached windows.
    private val lookAgain = Runnable { look(fresh = true) }

    override fun onServiceConnected() {
        ScreenWindows.serviceStarted(::viewedT3Thread) { look(fresh = true) }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            dictation?.close()
            dictation = DictationOverlay(this) { look(fresh = true) }
        }
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent) {
        if (event.eventType != AccessibilityEvent.TYPE_WINDOWS_CHANGED) return
        look(fresh = false)
        main.removeCallbacks(lookAgain)
        for (delay in LOOK_AGAIN_MS) main.postDelayed(lookAgain, delay)
    }

    // Android's way for the service to type into the field in use, and to
    // hear when that changes.
    @RequiresApi(Build.VERSION_CODES.TIRAMISU)
    override fun onCreateInputMethod(): InputMethod =
        object : InputMethod(this) {
            override fun onStartInput(
                attribute: EditorInfo,
                restarting: Boolean,
            ) {
                super.onStartInput(attribute, restarting)
                dictation?.fieldChanged()
            }

            override fun onFinishInput() {
                super.onFinishInput()
                dictation?.fieldChanged()
            }
        }

    override fun onInterrupt() {}

    override fun onUnbind(intent: Intent?): Boolean {
        stop()
        return super.onUnbind(intent)
    }

    override fun onDestroy() {
        stop()
        super.onDestroy()
    }

    private fun stop() {
        main.removeCallbacks(lookAgain)
        ScreenWindows.serviceStopped()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) dictation?.close()
        dictation = null
    }

    private fun look(fresh: Boolean) {
        val sdk33 = Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
        val forDictation = if (sdk33) dictation?.takeIf { it.wanted } else null
        if (!ScreenWindows.wanted && forDictation == null) return
        // The windows are kept in a cache, renewed only on Android's reports.
        if (fresh && sdk33) clearCache()
        val now = windows
        if (ScreenWindows.wanted) ScreenWindows.saw(seenIn(now))
        if (sdk33) forDictation?.keyboardAt(keyboardTop(now))
    }

    // The top of the keyboard among [windows], in pixels down the screen;
    // null if there's none.
    private fun keyboardTop(windows: List<AccessibilityWindowInfo>): Int? {
        val keyboard = windows.find { it.type == AccessibilityWindowInfo.TYPE_INPUT_METHOD } ?: return null
        keyboard.getBoundsInScreen(bounds)
        val tall = bounds.height() >= LEAST_KEYBOARD_DP * resources.displayMetrics.density
        return if (tall) bounds.top else null
    }

    private fun seenIn(windows: List<AccessibilityWindowInfo>) =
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
}
