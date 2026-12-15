package io.github.stevenwright1243.iris.ui.picture

import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.waitForUpOrCancellation
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.FilledTonalIconButton
import androidx.compose.material3.FilledTonalIconToggleButton
import androidx.compose.material3.Icon
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import io.github.stevenwright1243.iris.R
import io.github.stevenwright1243.iris.data.Direction
import io.github.stevenwright1243.iris.data.View
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlin.math.roundToInt

// Hermit Purple's zoom pad, as two 3x3 grids side by side. The right one is
// a D-pad moving the view by half of what's shown, with the zoom level in
// the middle (a tap shows the whole LG); the left one zooms in and out and
// holds the PC-side buttons. Buttons that would change nothing are greyed
// out; switches that are on are lit, with their names saying so too.

internal val PAD_SHAPE = RoundedCornerShape(12.dp)
private val GAP = 6.dp

/** One row of the left grid: three cells, each a button or nothing. */
typealias PadRow = List<(@Composable RowScope.() -> Unit)?>

/**
 * The zoom pad. [view] is what's shown and [onView] takes a new one; [left]
 * is the left grid's three rows (the zoom buttons go in its middle column).
 */
@Composable
fun ZoomPad(
    view: View,
    onView: (View) -> Unit,
    modifier: Modifier = Modifier,
    left: List<PadRow> = List(3) { List(3) { null } },
    // Where the pad keeps the view (the quadrant picked; the user's ask,
    // 2026-12-03, so an arrow never overshoots into another app).
    bounds: View = View.WHOLE,
    // The middle button: the bounds unless given otherwise.
    onMiddle: () -> Unit = { onView(bounds) },
) {
    // Each button's view kept inside the bounds; greyed out when that
    // changes nothing.
    val zoomedIn = view.zoomIn().within(bounds)
    val zoomedOut = view.zoomOut().within(bounds)
    val zoomColumn =
        listOf<(@Composable RowScope.() -> Unit)?>(
            {
                PadButton(ZoomPadIcons.ZoomIn, stringResource(R.string.zoom_in), !zoomedIn.same(view)) {
                    onView(zoomedIn)
                }
            },
            left[1][1],
            {
                PadButton(ZoomPadIcons.ZoomOut, stringResource(R.string.zoom_out), !zoomedOut.same(view)) {
                    onView(zoomedOut)
                }
            },
        )
    Row(modifier, horizontalArrangement = Arrangement.spacedBy(16.dp)) {
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(GAP)) {
            for (row in 0..2) {
                PadGridRow(listOf(left[row][0], zoomColumn[row], left[row][2]))
            }
        }
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(GAP)) {
            val rows =
                listOf(
                    listOf(Direction.UpLeft, Direction.Up, Direction.UpRight),
                    listOf(Direction.Left, null, Direction.Right),
                    listOf(Direction.DownLeft, Direction.Down, Direction.DownRight),
                )
            for (directions in rows) {
                PadGridRow(
                    directions.map { direction ->
                        {
                            if (direction == null) {
                                ZoomLevel(view, !view.same(bounds), onMiddle)
                            } else {
                                val stepped = view.step(direction).within(bounds)
                                PadButton(
                                    ZoomPadIcons.arrow(direction),
                                    stringResource(moveLabels.getValue(direction)),
                                    !stepped.same(view),
                                ) { onView(stepped) }
                            }
                        }
                    },
                )
            }
        }
    }
}

private val moveLabels =
    mapOf(
        Direction.UpLeft to R.string.move_up_left,
        Direction.Up to R.string.move_up,
        Direction.UpRight to R.string.move_up_right,
        Direction.Left to R.string.move_left,
        Direction.Right to R.string.move_right,
        Direction.DownLeft to R.string.move_down_left,
        Direction.Down to R.string.move_down,
        Direction.DownRight to R.string.move_down_right,
    )

// Three square cells in a row; an empty cell keeps its place.
@Composable
private fun PadGridRow(cells: PadRow) {
    Row(horizontalArrangement = Arrangement.spacedBy(GAP)) {
        for (cell in cells) {
            if (cell != null) cell() else Box(Modifier.weight(1f).aspectRatio(1f))
        }
    }
}

/** A square button of the pad, greyed out when not [enabled]. */
@Composable
fun RowScope.PadButton(
    icon: ImageVector,
    label: String,
    enabled: Boolean = true,
    onClick: () -> Unit,
) {
    FilledTonalIconButton(
        onClick = onClick,
        enabled = enabled,
        shape = PAD_SHAPE,
        modifier = Modifier.weight(1f).aspectRatio(1f),
    ) {
        Icon(icon, label, Modifier.size(28.dp))
    }
}

/**
 * A square switch of the pad, lit while [on], with a dot under its icon so
 * it doesn't show by colour alone (screen readers hear it as on or off);
 * greyed out when not [enabled].
 */
@Composable
fun RowScope.PadSwitch(
    icon: ImageVector,
    label: String,
    on: Boolean,
    enabled: Boolean = true,
    // The dot under the icon: while on, unless told otherwise (the mic's
    // shows only once the PC says it's coming through).
    dot: Boolean = on,
    onChange: (Boolean) -> Unit,
) {
    FilledTonalIconToggleButton(
        checked = on,
        onCheckedChange = onChange,
        enabled = enabled,
        shape = PAD_SHAPE,
        modifier = Modifier.weight(1f).aspectRatio(1f),
    ) {
        Box(contentAlignment = Alignment.Center) {
            Icon(icon, label, Modifier.size(28.dp))
            if (dot) {
                Box(
                    Modifier
                        .align(Alignment.BottomCenter)
                        .offset(y = 12.dp)
                        .size(6.dp)
                        .background(LocalContentColor.current, CircleShape),
                )
            }
        }
    }
}

/** A square switch of the pad showing [words] rather than an icon, lit while [on]. */
@Composable
fun RowScope.PadTextSwitch(
    words: String,
    label: String,
    on: Boolean,
    onChange: (Boolean) -> Unit,
) {
    FilledTonalIconToggleButton(
        checked = on,
        onCheckedChange = onChange,
        shape = PAD_SHAPE,
        modifier = Modifier.weight(1f).aspectRatio(1f).semantics { contentDescription = label },
    ) {
        Text(words, style = MaterialTheme.typography.titleMedium)
    }
}

/**
 * A scroll button: turns the wheel as soon as it's pressed (more for quick
 * taps, [taps]), then a notch at a time while held. [onScroll] gets the
 * notches, positive up.
 */
@Composable
fun RowScope.ScrollButton(
    up: Boolean,
    taps: ScrollTaps,
    onScroll: (Int) -> Unit,
) {
    val scope = rememberCoroutineScope()
    val scroll by rememberUpdatedState(onScroll)
    FilledTonalIconButton(
        // The press, not the click, scrolls (below); the button only shows it.
        onClick = {},
        shape = PAD_SHAPE,
        modifier =
            Modifier.weight(1f).aspectRatio(1f).pointerInput(up) {
                // `Initial`: seen before the button's own click handling uses it.
                awaitEachGesture {
                    val down = awaitFirstDown(requireUnconsumed = false, pass = PointerEventPass.Initial)
                    scroll(taps.press(up, down.uptimeMillis))
                    val held =
                        scope.launch {
                            delay(FIRST_REPEAT_MS)
                            while (true) {
                                scroll(if (up) 1 else -1)
                                delay(REPEAT_MS)
                            }
                        }
                    // Lifted, or slid off the button: either stops it.
                    waitForUpOrCancellation(PointerEventPass.Initial)
                    held.cancel()
                }
            },
    ) {
        Icon(
            if (up) ZoomPadIcons.ScrollUp else ZoomPadIcons.ScrollDown,
            stringResource(if (up) R.string.scroll_up else R.string.scroll_down),
            Modifier.size(28.dp),
        )
    }
}

// The middle of the D-pad: the zoom level (1x, 1.4x, 2x... or between them
// after a pinch); a tap does [onWhole] (on the Picture page: centre on the
// window in focus, then a second tap shows the pad's bounds). Greyed out
// while the view is the bounds already.
@Composable
private fun RowScope.ZoomLevel(
    view: View,
    enabled: Boolean,
    onWhole: () -> Unit,
) {
    val level = (view.scale * 10).roundToInt() / 10.0
    val words = if (level % 1.0 == 0.0) "${level.toInt()}×" else "$level×"
    val label = stringResource(R.string.show_whole_lg)
    FilledTonalIconButton(
        onClick = onWhole,
        enabled = enabled,
        shape = PAD_SHAPE,
        modifier = Modifier.weight(1f).aspectRatio(1f).semantics { contentDescription = label },
    ) {
        Text(words, style = MaterialTheme.typography.titleMedium)
    }
}
