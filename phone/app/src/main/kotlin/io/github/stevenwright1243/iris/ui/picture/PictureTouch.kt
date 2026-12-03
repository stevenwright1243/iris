package io.github.stevenwright1243.iris.ui.picture

import android.os.SystemClock
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.pointer.changedToDownIgnoreConsumed
import androidx.compose.ui.input.pointer.changedToUpIgnoreConsumed
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import io.github.stevenwright1243.iris.data.DragStage
import io.github.stevenwright1243.iris.data.MouseButton
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlin.math.roundToInt

// The ring shown under a finger held long enough to right-click.
private val RING_SIZE = 48.dp

/**
 * What fingers on the picture do. Points and distances are fractions (0 to
 * 1) of the picture.
 */
interface PictureTouchActions {
    /** A tap (left) or a long press lifting (right) at [x], [y]. */
    fun click(
        x: Double,
        y: Double,
        button: MouseButton,
    )

    /** One finger sliding the picture by [byX], [byY]: moves the view. */
    fun pan(
        byX: Double,
        byY: Double,
    )

    /** Two fingers spreading by [factor] around [atX], [atY], having slid by [byX], [byY]: zooms the view. */
    fun pinch(
        factor: Double,
        atX: Double,
        atY: Double,
        byX: Double,
        byY: Double,
    )

    /** One finger dragging on the LG in drag mode, at [x], [y]. */
    fun drag(
        stage: DragStage,
        x: Double,
        y: Double,
    )
}

/**
 * Lies over the picture and turns fingers on it into [actions]: a tap
 * clicks there, and a finger held still for half a second (a ring shows
 * under it, with a buzz) right-clicks there on lifting; one finger sliding
 * moves the view (or, in [dragMode], drags on the LG), and two pinch it. It
 * takes every finger on the picture, so the page doesn't scroll from there.
 */
@Composable
fun PictureTouch(
    actions: PictureTouchActions,
    dragMode: Boolean,
    modifier: Modifier = Modifier,
) {
    val density = LocalDensity.current.density
    val haptics = LocalHapticFeedback.current
    val scope = rememberCoroutineScope()
    // `rememberUpdatedState`: the watcher below lives as long as the layer,
    // so it reads the newest values through these rather than keeping the
    // first.
    val act by rememberUpdatedState(actions)
    val dragModeNow by rememberUpdatedState(dragMode)
    // Where the ring is, in the picture's pixels, while a finger is held.
    var ring by remember { mutableStateOf<Point?>(null) }
    Box(
        modifier.pointerInput(Unit) {
            // Pixels to fractions of the picture, by its size now.
            fun fractions(at: Point) = (at.x / size.width).toDouble() to (at.y / size.height).toDouble()
            val gestures =
                PictureGestures(density) { gesture ->
                    when (gesture) {
                        is Gesture.Tap -> {
                            fractions(gesture.at).let { (x, y) -> act.click(x, y, MouseButton.Left) }
                        }

                        is Gesture.LongPress -> {
                            ring = gesture.at
                            haptics.performHapticFeedback(HapticFeedbackType.LongPress)
                        }

                        Gesture.LongPressCancelled -> {
                            ring = null
                        }

                        is Gesture.RightClick -> {
                            ring = null
                            fractions(gesture.at).let { (x, y) -> act.click(x, y, MouseButton.Right) }
                        }

                        is Gesture.Pan -> {
                            fractions(gesture.by).let { (x, y) -> act.pan(x, y) }
                        }

                        is Gesture.Pinch -> {
                            val (atX, atY) = fractions(gesture.at)
                            val (byX, byY) = fractions(gesture.by)
                            act.pinch(gesture.scale.toDouble(), atX, atY, byX, byY)
                        }

                        is Gesture.Drag -> {
                            fractions(gesture.at).let { (x, y) ->
                                act.drag(gesture.stage, x.coerceIn(0.0, 1.0), y.coerceIn(0.0, 1.0))
                            }
                        }
                    }
                }
            // Each finger's events in turn. A finger the system takes over
            // (its own gesture, say) arrives as lifting but already used
            // ("consumed"), which is how a cancel is told from a lift.
            awaitPointerEventScope {
                while (true) {
                    val event = awaitPointerEvent()
                    for (change in event.changes) {
                        val at = Point(change.position.x, change.position.y)
                        val id = change.id.value
                        val time = change.uptimeMillis
                        when {
                            change.changedToDownIgnoreConsumed() -> {
                                gestures.dragMode = dragModeNow
                                gestures.down(id, at, time)
                                // Wakes the watcher when a held finger
                                // becomes a long press, so its ring shows
                                // while the finger is still down.
                                scope.launch {
                                    delay(LONG_PRESS_MS)
                                    gestures.tick(SystemClock.uptimeMillis())
                                }
                            }

                            change.changedToUpIgnoreConsumed() -> {
                                if (change.isConsumed) gestures.cancel(id, at, time) else gestures.up(id, at, time)
                            }

                            change.pressed -> {
                                gestures.move(id, at, time)
                            }
                        }
                        change.consume()
                    }
                }
            }
        },
    ) {
        ring?.let { at ->
            val half = with(LocalDensity.current) { RING_SIZE.toPx() / 2 }
            Box(
                Modifier
                    .offset { IntOffset((at.x - half).roundToInt(), (at.y - half).roundToInt()) }
                    .size(RING_SIZE)
                    // Shaded inside, so the white ring shows on a white page too.
                    .background(Color.Black.copy(alpha = 0.3f), CircleShape)
                    .border(3.dp, Color.White, CircleShape),
            )
        }
    }
}
