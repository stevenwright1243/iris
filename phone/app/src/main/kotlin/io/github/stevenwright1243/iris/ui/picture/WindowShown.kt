package io.github.stevenwright1243.iris.ui.picture

import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.view.WindowManager
import android.window.TrustedPresentationThresholds
import androidx.annotation.RequiresApi
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalView
import java.util.concurrent.Executor
import java.util.function.Consumer

// The fractions of the window asked about: 25% to 95% in steps of 2.5%,
// so the answer is never more than 2.5% of the window under the truth. The
// top step met counts as all of it: Android may never call a window fully
// drawn (its rounded corners, say), and a few percent hidden needs no change.
private val STEPS = (10..38).map { it / 40f }

// How long a fraction must hold before Android says so (it waits out the
// keyboard's slide), and how dim the window may be and still count.
private const val STEADY_MS = 100
private const val MIN_ALPHA = 0.05f

/**
 * How much of the page's window is in sight, from 0.25 to 1: less than all
 * of it when another app's window lies over it, as the app below does in
 * split screen when it slides up for its keyboard (One UI moves it over this
 * window and tells this one nothing; the user's video, 2026-12-08).
 *
 * Android 15 and later can say whether at least a given fraction of a
 * window is drawn and not covered by another app (its trusted presentation
 * listener, made to check that a window is really seen), but only yes or
 * no for each fraction; so one listener is asked per step, and the highest
 * step answered yes is the answer. Earlier Androids, or while not [enabled],
 * the answer is 1.
 */
@Composable
fun rememberWindowShown(enabled: Boolean): Float {
    val view = LocalView.current
    var shown by remember { mutableFloatStateOf(1f) }
    DisposableEffect(view, enabled) {
        val token = view.windowToken
        val windows = view.context.getSystemService(WindowManager::class.java)
        if (!enabled || token == null || windows == null ||
            Build.VERSION.SDK_INT < Build.VERSION_CODES.VANILLA_ICE_CREAM
        ) {
            shown = 1f
            return@DisposableEffect onDispose {}
        }
        val listeners = ShownListeners(windows, token, view.context.mainExecutor) { shown = it }
        onDispose { listeners.close() }
    }
    return shown
}

// One listener per step. Android answers each only when its answer changes,
// starting from "no": a step that's met says yes within [STEADY_MS], and one
// that isn't never says anything. So each step counts as met until it has
// had time to say so, then as not met until it says yes; the first answers
// come before then, so the picture doesn't jump at the start.
@RequiresApi(Build.VERSION_CODES.VANILLA_ICE_CREAM)
private class ShownListeners(
    private val windows: WindowManager,
    token: IBinder,
    executor: Executor,
    private val onShown: (Float) -> Unit,
) {
    private val met = BooleanArray(STEPS.size) { true }
    private val heard = BooleanArray(STEPS.size)
    private val main = Handler(Looper.getMainLooper())
    private val settle =
        Runnable {
            for (i in STEPS.indices) if (!heard[i]) met[i] = false
            report()
        }
    private val listeners =
        STEPS.mapIndexed { i, fraction ->
            val listener =
                Consumer<Boolean> { isMet ->
                    heard[i] = true
                    met[i] = isMet
                    report()
                }
            windows.registerTrustedPresentationListener(
                token,
                TrustedPresentationThresholds(MIN_ALPHA, fraction, STEADY_MS),
                executor,
                listener,
            )
            listener
        }

    init {
        // Several times the wait Android needs, to be safe.
        main.postDelayed(settle, STEADY_MS * 5L)
    }

    private fun report() {
        val highest = STEPS.indices.lastOrNull { met[it] }
        onShown(
            when (highest) {
                null -> STEPS.first()
                STEPS.lastIndex -> 1f
                else -> STEPS[highest]
            },
        )
    }

    fun close() {
        main.removeCallbacks(settle)
        listeners.forEach(windows::unregisterTrustedPresentationListener)
    }
}
