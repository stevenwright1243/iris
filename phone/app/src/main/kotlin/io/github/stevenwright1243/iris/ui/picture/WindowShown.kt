package io.github.stevenwright1243.iris.ui.picture

import androidx.compose.foundation.background
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.unit.sp
import io.github.stevenwright1243.iris.picture.ScreenBox
import io.github.stevenwright1243.iris.picture.ScreenWindows
import io.github.stevenwright1243.iris.picture.shownHeight
import kotlin.math.roundToInt

// Never less than this: a picture shrunk to nothing helps nobody.
private const val LEAST_SHOWN = 0.25f

/**
 * How much of the page's window is in sight, from 0.25 to 1: less than all
 * of it when another app's window lies over its foot, as the app below does
 * in split screen when it slides up for its keyboard (One UI moves it over
 * this window and tells this one nothing; the user's videos, 2026-12-08 and
 * 2026-12-09).
 *
 * Read from Iris's accessibility service ([ScreenWindows]), which sees where
 * every app's window is. With the service off, or while not [enabled], 1.
 */
@Composable
fun rememberWindowShown(enabled: Boolean): Float {
    val view = LocalView.current
    DisposableEffect(enabled) {
        val watch = if (enabled) ScreenWindows.watch() else null
        onDispose { watch?.close() }
    }
    val seen by ScreenWindows.seen.collectAsState()
    val windows = seen
    if (!enabled || windows == null || view.height <= 0) return 1f
    // The page's own place on the screen, looked at afresh with each change
    // the service reports.
    val at = IntArray(2)
    view.getLocationOnScreen(at)
    val box = ScreenBox(at[0], at[1], at[0] + view.width, at[1] + view.height)
    return (shownHeight(box, windows).toFloat() / view.height).coerceIn(LEAST_SHOWN, 1f)
}

/**
 * For now, while the keyboard's cover is being found on the phone (the
 * user's video, phone app 0.70.1): one small line of what the service sees,
 * in screen pixels: the looks so far, Iris's window from the page's own
 * place, each window seen (layer, top to bottom), and the share of Iris in
 * sight. To go once it works.
 */
@Composable
fun WindowsSeenLine(
    shown: Float,
    modifier: Modifier = Modifier,
) {
    val view = LocalView.current
    val seen by ScreenWindows.seen.collectAsState()
    val looks by ScreenWindows.looks.collectAsState()
    val at = IntArray(2)
    view.getLocationOnScreen(at)
    val windows =
        seen?.joinToString(" ") { (if (it.mine) "I" else "w") + "${it.layer}:${it.box.top}-${it.box.bottom}" }
            ?: "none"
    Text(
        "looks $looks · page ${at[1]}-${at[1] + view.height} · $windows · ${(shown * 100).roundToInt()}%",
        color = Color.White,
        fontSize = 10.sp,
        modifier = modifier.background(Color.Black.copy(alpha = 0.5f)),
    )
}
