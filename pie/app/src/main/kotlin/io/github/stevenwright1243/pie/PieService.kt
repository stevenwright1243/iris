package io.github.stevenwright1243.pie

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
import io.github.stevenwright1243.pie.dictation.DictationOverlay

// When to look again after a change, in milliseconds: a keyboard's slide
// takes about a third of a second.
private val LOOK_AGAIN_MS = listOf(150L, 400L, 900L)

// A keyboard's window shorter than this, in dp, is only a strip left behind
// (a toolbar for a real keyboard), not one to type on.
private const val LEAST_KEYBOARD_DP = 100

/**
 * Pie's one accessibility service, for dictation ([DictationOverlay]; Android
 * 13 and later, which minSdk makes every phone that runs Pie): it floats the
 * mic button by the keyboard and types into the field in use.
 *
 * Switched on by the user in Android's accessibility settings (Pie's screen
 * has the way there); it looks only while dictation is on, on each change
 * Android reports in the windows, and then only at where the keyboard is.
 */
@RequiresApi(Build.VERSION_CODES.TIRAMISU)
class PieService : AccessibilityService() {
    private val bounds = Rect()
    private val main = Handler(Looper.getMainLooper())

    private var dictation: DictationOverlay? = null

    // Android's last report can come early in the app below's slide, with
    // none at its end: so after each change, another look or three as the
    // slide settles, past Android's cached windows.
    private val lookAgain = Runnable { look(fresh = true) }

    override fun onServiceConnected() {
        dictation?.close()
        dictation = DictationOverlay(this) { look(fresh = true) }
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent) {
        if (event.eventType != AccessibilityEvent.TYPE_WINDOWS_CHANGED) return
        look(fresh = false)
        main.removeCallbacks(lookAgain)
        for (delay in LOOK_AGAIN_MS) main.postDelayed(lookAgain, delay)
    }

    // Android's way for the service to type into the field in use, and to
    // hear when that changes.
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
        dictation?.close()
        dictation = null
    }

    private fun look(fresh: Boolean) {
        val overlay = dictation?.takeIf { it.wanted } ?: return
        // The windows are kept in a cache, renewed only on Android's reports.
        if (fresh) clearCache()
        overlay.keyboardAt(keyboardTop(windows))
    }

    // The top of the keyboard among [windows], in pixels down the screen;
    // null if there's none.
    private fun keyboardTop(windows: List<AccessibilityWindowInfo>): Int? {
        val keyboard = windows.find { it.type == AccessibilityWindowInfo.TYPE_INPUT_METHOD } ?: return null
        keyboard.getBoundsInScreen(bounds)
        val tall = bounds.height() >= LEAST_KEYBOARD_DP * resources.displayMetrics.density
        return if (tall) bounds.top else null
    }
}
