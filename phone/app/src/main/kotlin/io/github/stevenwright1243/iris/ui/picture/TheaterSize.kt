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

/** The page's gap between its parts, so also between the space above the picture and the picture. */
val PAGE_GAP = 8.dp

/**
 * The picture's place in theater, in a [window] too short for the picture's
 * own place (split screen; the user's ask, 2026-12-03): it fills the
 * window's width until it would be too tall, then the window's height,
 * centred both ways. [shape] is the picture's width over its height.
 *
 * With room, or not in theater, it stays at Hermit Purple's place (the
 * user's choice), a third of the window's width (and the page's gap) down,
 * and the answer is null. Room means at least as much space under the
 * picture as above it: the picture never sits on the window's foot, only
 * on its top when there's no space left at all (the user's video,
 * 2026-12-09). So as the window shortens, the picture stays put until the
 * space under it matches the space above, then stays centred.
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
    // The tallest it may be: the window's width allows, the window's height
    // allows, and the part in sight allows with a fifth of it hidden.
    val height = minOf(window.width / shape, window.height, inSight / MIN_SHOWN)
    val centred = (inSight - height) / 2
    // Centred lower than its own place: the own place has room under it.
    if (!inTheater || centred >= window.width / 3 + PAGE_GAP) return null
    return TheaterPlace(DpSize(height * shape, height), centred.coerceAtLeast(0.dp))
}

/**
 * Theater's media strip, as heights from the window's top: from the
 * [picture]'s foot down to two thirds of the window (the user's line,
 * 2026-12-10). A tap in it shows the media buttons, at its foot. Null where
 * there's too little of it for their row (a short window).
 */
fun mediaStrip(
    windowHeight: Dp,
    picture: TheaterPlace,
): ClosedRange<Dp>? {
    val top = picture.top + picture.size.height
    val foot = windowHeight * 2 / 3
    return if (foot - top >= KEY_HEIGHT + PAGE_GAP * 2) top..foot else null
}

/** What a tap does in theater. */
enum class TheaterTap { ShowMedia, HideMedia, Leave, Nothing }

/**
 * What a tap at height [y] does in theater (the user's rules, 2026-12-10):
 * in the media [strip] it shows the media buttons; anywhere else it leaves
 * theater, except that while they show it only hides them, so leaving takes
 * a second tap. A tap that misses a button, in the strip, does nothing.
 */
fun theaterTap(
    y: Dp,
    strip: ClosedRange<Dp>?,
    mediaShown: Boolean,
): TheaterTap {
    val inStrip = strip != null && y in strip
    return when {
        inStrip && mediaShown -> TheaterTap.Nothing
        inStrip -> TheaterTap.ShowMedia
        mediaShown -> TheaterTap.HideMedia
        else -> TheaterTap.Leave
    }
}
