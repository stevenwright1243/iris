package io.github.stevenwright1243.iris.ui.picture

import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.DpSize
import androidx.compose.ui.unit.dp

/**
 * How much of the picture must stay in sight when the window's foot is
 * covered (the user's rule, 2026-12-08): at least 80% of its height. The
 * picture shrinks only as far as that needs, so it stays as big as it can.
 */
const val MIN_SHOWN = 0.8f

/** Where the picture goes in theater: its [size], and its [top] from the window's top. */
data class TheaterPlace(
    val size: DpSize,
    val top: Dp,
)

/**
 * The picture's place in theater, in a [window] too short for the picture's
 * own place (split screen; the user's ask, 2026-12-03): it fills the
 * window's width until it would be too tall, then the window's height,
 * centred both ways. With room (the window at least as tall as the space
 * above the picture, a third of its width, plus the picture itself), or not
 * in theater, it stays at Hermit Purple's place (the user's choice), and the
 * answer is null. [shape] is the picture's width over its height.
 *
 * [shown] is the height of the window still in sight, from its top: less
 * than the window's when another app covers its foot (the app below in split
 * screen sliding up over it for its keyboard; the user's video, 2026-12-08).
 * The picture is then placed in that part: centred in it while it fits, and
 * when it doesn't, at the window's top and shrunk until at least [MIN_SHOWN]
 * of its height is in sight, the rest under the other app.
 */
fun theaterPlace(
    window: DpSize,
    shape: Float,
    inTheater: Boolean,
    shown: Dp = window.height,
): TheaterPlace? {
    val inSight = shown.coerceIn(0.dp, window.height)
    val atOwnPlace = window.width / 3 + window.width / shape <= inSight
    if (!inTheater || atOwnPlace) return null
    // The tallest it may be: the window's width allows, the window's height
    // allows, and the part in sight allows with a fifth of it hidden.
    val height = minOf(window.width / shape, window.height, inSight / MIN_SHOWN)
    val top = ((inSight - height) / 2).coerceAtLeast(0.dp)
    return TheaterPlace(DpSize(height * shape, height), top)
}
